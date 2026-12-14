// Compatibility entry for deploy configs that still point `main` at
// cloud/worker.mjs (e.g. a local wrangler config holding the real D1 id).
// wrangler.jsonc uses src/index.ts; both bundle to the same Worker.
export { default, JijiBridge, hash } from "../src/index.ts";
