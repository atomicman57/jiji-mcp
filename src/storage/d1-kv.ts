// KV-compatible storage backed only by D1 after migration. Values remain bytes.
// The OAuth provider talks to this through the `OAUTH_KV` binding name.
import type { Env, StorageEnv } from "../env.js";

type KvValue = string | ArrayBuffer | ArrayBufferView | ReadableStream;
type ReadType = "text" | "json" | "arrayBuffer" | "stream";
type ReadOptions = ReadType | { type?: ReadType };

interface PutOptions {
  expiration?: number;
  expirationTtl?: number;
  metadata?: unknown;
}

interface ListOptions {
  prefix?: string;
  limit?: number;
  cursor?: string;
}

interface Row {
  key: string;
  value: string;
  metadata: string;
  expires_at: number | null;
  deleted: number;
}

export interface ListKey {
  name: string;
  expiration?: number;
  metadata?: unknown;
}

export interface ListResult {
  keys: ListKey[];
  list_complete: boolean;
  cursor: string;
  cacheStatus: null;
}

export interface ValueWithMetadata {
  value: unknown;
  metadata: unknown;
  cacheStatus: null;
}

/** The subset of the KV API used by the OAuth provider and the Worker. */
export interface KvStore {
  getWithMetadata(key: string, options?: ReadOptions): Promise<ValueWithMetadata>;
  get(key: string, options?: ReadOptions): Promise<unknown>;
  put(key: string, value: KvValue, options?: PutOptions): Promise<void>;
  delete(key: string): Promise<void>;
  list(options?: ListOptions): Promise<ListResult>;
}

const MAX_VALUE_BYTES = 1_400_000;
const now = () => Math.floor(Date.now() / 1000);

const encode = (bytes: Uint8Array): string => {
  let value = "";
  for (let i = 0; i < bytes.length; i += 8192)
    value += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(value);
};
const decode = (value: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(value), (c) => c.charCodeAt(0));

async function bytesOf(value: KvValue): Promise<Uint8Array> {
  if (typeof value === "string") return new TextEncoder().encode(value);
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value))
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  if (value instanceof ReadableStream)
    return new Uint8Array(await new Response(value).arrayBuffer());
  throw new TypeError("Unsupported KV value");
}

function asType(bytes: Uint8Array<ArrayBuffer>, type: ReadType): unknown {
  if (type === "arrayBuffer") return bytes.buffer;
  if (type === "stream") return new Response(bytes).body;
  const text = new TextDecoder().decode(bytes);
  if (type === "json") return JSON.parse(text);
  // Runtime guard: callers outside TypeScript (the OAuth provider) may pass anything.
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
  if (type !== "text") throw new TypeError("Unsupported KV read type");
  return text;
}

const EMPTY: ValueWithMetadata = { value: null, metadata: null, cacheStatus: null };

/** Smallest string greater than every string starting with `prefix` (null if none). */
function prefixUpperBound(prefix: string): string | null {
  const points = Array.from(prefix);
  while (points.length) {
    const last = points.pop()?.codePointAt(0) ?? 0;
    if (last < 0x10ffff) return points.join("") + String.fromCodePoint(last + 1);
  }
  return null;
}

export class D1KV implements KvStore {
  constructor(
    private readonly db: D1Database,
    private readonly legacy: KvStore | null = null,
  ) {}

  async getWithMetadata(key: string, options: ReadOptions = {}): Promise<ValueWithMetadata> {
    const type = typeof options === "string" ? options : options.type || "text";
    const row = await this.db
      .prepare("SELECT value, metadata, expires_at, deleted FROM kv_entries WHERE key = ?")
      .bind(key)
      .first<Omit<Row, "key">>();
    if (row) {
      if (row.deleted || (row.expires_at !== null && row.expires_at <= now())) return { ...EMPTY };
      return {
        value: asType(decode(row.value), type),
        metadata: JSON.parse(row.metadata),
        cacheStatus: null,
      };
    }
    // Temporary migration only: writes/deletes always go to D1, and rows (even
    // expired rows) suppress fallback so revoked tokens cannot be resurrected.
    if (this.legacy) return this.legacy.getWithMetadata(key, options);
    return { ...EMPTY };
  }

  get(key: string, options?: ReadOptions): Promise<unknown>;
  get(key: string[], options?: ReadOptions): Promise<Map<string, unknown>>;
  async get(key: string | string[], options: ReadOptions = {}): Promise<unknown> {
    if (Array.isArray(key)) {
      const values = await Promise.all(key.map((k) => this.get(k, options)));
      return new Map(key.map((k, i) => [k, values[i]]));
    }
    return (await this.getWithMetadata(key, options)).value;
  }

  async put(key: string, value: KvValue, options: PutOptions = {}): Promise<void> {
    // Number() guards against string TTLs from untyped callers (as in v0.3).
    /* eslint-disable @typescript-eslint/no-unnecessary-type-conversion */
    const expiry =
      options.expirationTtl !== undefined
        ? now() + Number(options.expirationTtl)
        : options.expiration !== undefined
          ? Number(options.expiration)
          : null;
    /* eslint-enable @typescript-eslint/no-unnecessary-type-conversion */
    const bytes = await bytesOf(value);
    if (bytes.length > MAX_VALUE_BYTES)
      throw new RangeError("D1 KV value exceeds supported row size");
    await this.db
      .prepare(
        `INSERT INTO kv_entries(key,value,metadata,expires_at,deleted) VALUES(?,?,?,?,0)
      ON CONFLICT(key) DO UPDATE SET value=excluded.value, metadata=excluded.metadata, expires_at=excluded.expires_at, deleted=0`,
      )
      .bind(key, encode(bytes), JSON.stringify(options.metadata ?? null), expiry)
      .run();
  }

  async delete(key: string): Promise<void> {
    if (this.legacy) {
      // Tombstone so the legacy store cannot resurrect a deleted key.
      await this.db
        .prepare(
          `INSERT INTO kv_entries(key,value,metadata,expires_at,deleted) VALUES(?,'','null',NULL,1)
        ON CONFLICT(key) DO UPDATE SET value='',metadata='null',expires_at=NULL,deleted=1`,
        )
        .bind(key)
        .run();
    } else await this.db.prepare("DELETE FROM kv_entries WHERE key = ?").bind(key).run();
  }

  async list({ prefix = "", limit = 1000, cursor = "" }: ListOptions = {}): Promise<ListResult> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 1000)
      throw new RangeError("Invalid list limit");
    let after = "";
    if (cursor) {
      const parsed = JSON.parse(new TextDecoder().decode(decode(cursor))) as {
        prefix: string;
        after: string;
      };
      if (parsed.prefix !== prefix) throw new Error("Cursor prefix mismatch");
      after = parsed.after;
    }
    // An indexed range, rather than a full-table LIKE scan on every request.
    const upper = prefixUpperBound(prefix);
    const rows = await this.db
      .prepare(
        `SELECT key, metadata, expires_at, deleted FROM kv_entries
      WHERE key >= ? AND key > ? ${upper === null ? "" : "AND key < ?"}
      ${this.legacy ? "" : "AND deleted = 0 AND (expires_at IS NULL OR expires_at > ?)"}
      ORDER BY key ${this.legacy ? "" : "LIMIT ?"}`,
      )
      .bind(
        prefix,
        after,
        ...(upper === null ? [] : [upper]),
        ...(this.legacy ? [] : [now(), limit + 1]),
      )
      .all<Omit<Row, "value">>();
    let entries: ListKey[];
    if (this.legacy) {
      const map = new Map<string, ListKey>();
      let next: string | null = null;
      do {
        const page: ListResult = await this.legacy.list({
          prefix,
          ...(next ? { cursor: next } : {}),
        });
        for (const key of page.keys) if (key.name > after) map.set(key.name, key);
        next = page.list_complete ? null : page.cursor;
      } while (next);
      for (const row of rows.results) {
        map.delete(row.key);
        if (!row.deleted && (row.expires_at === null || row.expires_at > now()))
          map.set(row.key, this.listKey(row));
      }
      entries = [...map.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    } else entries = rows.results.map((row) => this.listKey(row));
    const complete = entries.length <= limit;
    const keys = entries.slice(0, limit);
    return {
      keys,
      list_complete: complete,
      cursor: complete
        ? ""
        : encode(
            new TextEncoder().encode(JSON.stringify({ prefix, after: keys.at(-1)?.name ?? "" })),
          ),
      cacheStatus: null,
    };
  }

  private listKey(row: Omit<Row, "value">): ListKey {
    return {
      name: row.key,
      ...(row.expires_at === null ? {} : { expiration: row.expires_at }),
      ...(row.metadata === "null" ? {} : { metadata: JSON.parse(row.metadata) as unknown }),
    };
  }
}

/** Returns env with `OAUTH_KV` served from D1 (the provider's storage contract). */
export function withD1Storage(env: Env): StorageEnv {
  if (!(env as Partial<Env>).MCP_STORAGE) throw new Error("MCP_STORAGE D1 binding is required");
  // Boundary cast: D1KV implements the subset of KVNamespace the provider uses.
  return { ...env, OAUTH_KV: new D1KV(env.MCP_STORAGE) as unknown as KVNamespace };
}

/** Cron: delete up to 10k expired rows per run. */
export async function cleanupD1Storage(env: Env): Promise<void> {
  await env.MCP_STORAGE.prepare(
    `DELETE FROM kv_entries WHERE key IN
    (SELECT key FROM kv_entries WHERE expires_at <= ? LIMIT 10000)`,
  )
    .bind(now())
    .run();
}
