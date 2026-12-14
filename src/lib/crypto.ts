const hex = (bytes: Uint8Array): string =>
  [...bytes].map((v) => v.toString(16).padStart(2, "0")).join("");

/** Lower-case hex SHA-256 of a UTF-8 string. */
export async function hash(value: string): Promise<string> {
  return hex(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))),
  );
}

/** 64 hex characters from a CSPRNG. */
export const randomHex = (): string => hex(crypto.getRandomValues(new Uint8Array(32)));
