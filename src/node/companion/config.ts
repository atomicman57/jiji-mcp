import fs from "node:fs/promises";
import path from "node:path";
import { runtimeDir } from "../paths.js";

/** `<runtime>/config.json`, written with mode 0600. */
export interface CompanionConfig {
  cloudOrigin: string;
  cloudEnabled: boolean;
  enabled?: boolean;
  /** Hand-edited config files may store the port as a string. */
  port?: number | string;
  /** Executable implementing list-documents/get-document/put-document. */
  credentialHelper?: string;
}

const configPath = () => path.join(runtimeDir, "config.json");

export async function loadConfig(): Promise<CompanionConfig> {
  const defaults: CompanionConfig = { cloudOrigin: "", cloudEnabled: false };
  try {
    return {
      ...defaults,
      ...(JSON.parse(await fs.readFile(configPath(), "utf8")) as Partial<CompanionConfig>),
    };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    return defaults;
  }
}

export async function saveConfig(config: CompanionConfig): Promise<void> {
  await fs.writeFile(configPath(), JSON.stringify(config, null, 2) + "\n", { mode: 0o600 });
}
