import { toText } from "../lib/json.js";

/** JSON response that is never cached. */
export const json = (data: unknown, status = 200): Response =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

/** HTML-escapes any value (numeric entities, as in v0.3). */
export const escapeHtml = (s: unknown): string =>
  toText(s ?? "").replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");

const PAGE_STYLE =
  "body{font:16px/1.6 system-ui;background:#f5f8f6;color:#18312b;max-width:560px;margin:40px auto;padding:24px}input,button{font:inherit;padding:12px;margin:10px 0;display:block}input{width:90%}button{background:#186044;color:white;border:0;border-radius:8px}a{color:#18583f}";

/** Script-free HTML page with a strict CSP. `body` must already be escaped. */
export function html(
  body: string,
  headers: HeadersInit = {},
  referrerPolicy = "same-origin",
): Response {
  const h = new Headers(headers);
  h.set("Content-Type", "text/html;charset=utf-8");
  h.set("Cache-Control", "no-store");
  h.set("Referrer-Policy", referrerPolicy);
  h.set("X-Content-Type-Options", "nosniff");
  h.set(
    "Content-Security-Policy",
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  );
  return new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Jiji MCP</title><style>${PAGE_STYLE}</style>${body}</html>`,
    { headers: h },
  );
}
