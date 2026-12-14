import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { promisify } from "node:util";
import { ValidationError } from "../../lib/errors.js";

const exec = promisify(execFile);
const DOCUMENT = "jiji-mcp-companion";

interface IdentityDocument {
  identities?: Record<string, string>;
}

/**
 * Loads (or creates and stores) this installation's 256-bit relay identity
 * for `origin` from the owner's encrypted credential helper. The identity is
 * only ever sent in the WebSocket upgrade's Authorization header.
 */
export async function loadIdentity(helper: string | undefined, origin: string): Promise<string> {
  if (!helper)
    throw new ValidationError(
      "Configure a credential helper before enabling the cloud relay. Local tools do not require it.",
    );
  const names: unknown = JSON.parse(
    (await exec(helper, ["list-documents", "--prefix", DOCUMENT])).stdout,
  );
  let document: IdentityDocument = { identities: {} };
  const listed = Array.isArray(names) ? names : Object.keys(names as object);
  if (listed.includes(DOCUMENT))
    document = JSON.parse(
      (await exec(helper, ["get-document", DOCUMENT])).stdout,
    ) as IdentityDocument;
  const identities = (document.identities ??= {});
  const existing = identities[origin];
  if (existing) return existing;
  const created = randomBytes(32).toString("hex");
  identities[origin] = created;
  await new Promise<void>((resolve, reject) => {
    const child = spawn(helper, ["put-document", DOCUMENT], { stdio: ["pipe", "pipe", "pipe"] });
    child.on("error", reject);
    child.on("exit", (code) =>
      code === 0
        ? resolve()
        : reject(new Error("Could not save bridge identity in the encrypted credential store.")),
    );
    child.stdin.end(JSON.stringify(document));
  });
  return created;
}
