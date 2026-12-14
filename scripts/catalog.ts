// Regenerates FEATURES.json from the typed catalog: `npm run catalog:write`.
import { writeFile } from "node:fs/promises";
import { featureMap } from "../src/domain/catalog.js";

await writeFile(
  new URL("../FEATURES.json", import.meta.url),
  JSON.stringify(featureMap(), null, 2) + "\n",
);
