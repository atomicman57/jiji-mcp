/** Narrows untrusted JSON to an object record; non-objects become `{}`. */
export function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

/**
 * JavaScript `String()` coercion for untrusted upstream values. Explicit so the
 * port reproduces v0.3 output byte-for-byte (objects still render as
 * "[object Object]" rather than throwing).
 */
export function toText(value: unknown): string {
  return String(value);
}
