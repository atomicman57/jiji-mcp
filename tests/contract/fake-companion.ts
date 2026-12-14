// The recorder and contract replay deliberately share one synthetic companion.
export { fakeCompanion } from "../../scripts/contract/fake-companion.mjs";
export type UpstreamVariant =
  "ok" | "forbidden" | "changed" | "error" | "intl-phone" | "no-phone" | "no-chat";
