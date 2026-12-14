import { createHash, createHmac, webcrypto } from "node:crypto";

// Synthetic rows in the pre-TypeScript workers-oauth-provider + D1 format.
// Intentionally bypass D1KV and all current OAuth issuance code.
export async function legacyOAuth(
  db: D1Database,
  userId: string,
  props: unknown,
  scope: string[],
  audience: string,
) {
  const grantId = "legacy-grant";
  const clientId = "legacy-client";
  const access = `${userId}:${grantId}:${"a".repeat(32)}`;
  const refresh = `${userId}:${grantId}:${"b".repeat(32)}`;
  const hash = (s: string) => createHash("sha256").update(s).digest("hex");
  const key = await webcrypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, [
    "encrypt",
    "decrypt",
  ]);
  const encryptedProps = base64(
    await webcrypto.subtle.encrypt(
      { name: "AES-GCM", iv: new Uint8Array(12) },
      key,
      new TextEncoder().encode(JSON.stringify(props)),
    ),
  );
  // Public domain-separation constant from the baseline OAuth provider, not a secret.
  const wrappingSalt = new Uint8Array([
    34, 126, 38, 134, 141, 241, 225, 109, 128, 112, 234, 23, 151, 91, 71, 166, 130, 24, 250, 135,
    40, 174, 222, 133, 181, 29, 74, 217, 150, 202, 202, 67,
  ]);
  const wrap = async (token: string) => {
    const wrappingKey = await webcrypto.subtle.importKey(
      "raw",
      createHmac("sha256", wrappingSalt).update(token).digest(),
      "AES-KW",
      false,
      ["wrapKey"],
    );
    return base64(await webcrypto.subtle.wrapKey("raw", key, wrappingKey, "AES-KW"));
  };
  const createdAt = Math.floor(Date.now() / 1000);
  const grant = {
    id: grantId,
    clientId,
    userId,
    scope,
    encryptedProps,
    createdAt,
    resource: audience,
    refreshTokenId: hash(refresh),
    refreshTokenWrappedKey: await wrap(refresh),
  };
  const token = {
    id: hash(access),
    grantId,
    userId,
    createdAt,
    expiresAt: createdAt + 3600,
    audience,
    scope,
    wrappedEncryptionKey: await wrap(access),
    grant: { clientId, scope, encryptedProps },
  };
  await legacyRow(
    db,
    `client:${clientId}`,
    JSON.stringify({
      clientId,
      clientName: "Legacy fixture",
      redirectUris: ["https://client.example/callback"],
      tokenEndpointAuthMethod: "none",
      grantTypes: ["authorization_code", "refresh_token"],
      responseTypes: ["code"],
    }),
  );
  await legacyRow(db, `grant:${userId}:${grantId}`, JSON.stringify(grant));
  await legacyRow(db, `token:${userId}:${grantId}:${hash(access)}`, JSON.stringify(token));
  return { access, refresh, clientId };
}
export async function legacyRow(db: D1Database, key: string, value: string) {
  await db
    .prepare(
      "INSERT INTO kv_entries(key,value,metadata,expires_at,deleted) VALUES(?,?,'null',NULL,0)",
    )
    .bind(key, base64(new TextEncoder().encode(value)))
    .run();
}

function base64(value: ArrayBuffer | Uint8Array): string {
  return btoa(
    Array.from(value instanceof Uint8Array ? value : new Uint8Array(value), (x) =>
      String.fromCharCode(x),
    ).join(""),
  );
}
