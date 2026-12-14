import { execFileSync } from "node:child_process";

/**
 * Bundles the Worker exactly as `wrangler deploy` would (dry run, no network,
 * no Cloudflare account) so Miniflare integration tests run the real bundle.
 */
export default function setup(): void {
  if (process.env.SKIP_WORKER_BUILD === "1") return;
  execFileSync("npx", ["wrangler", "deploy", "--dry-run", "--outdir", "work/cloud-build"], {
    stdio: ["ignore", "ignore", "inherit"],
  });
}
