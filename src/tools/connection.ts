import { defineTool } from "../mcp/tool.js";
import type { ToolContext } from "./context.js";

export const connectionStatusTool = ({ request }: ToolContext) =>
  defineTool({
    name: "jiji_connection_status",
    description:
      "Check the extension-free companion and visible Jiji sign-in status. Does not read cookies or passwords.",
    inputSchema: {},
    run: () => request({ action: "status" }),
  });

export const openSignInTool = ({ request }: ToolContext) =>
  defineTool({
    name: "jiji_open_sign_in",
    description:
      "Open Jiji’s normal sign-in page in the companion browser, without any browser extension. The user completes login there. Never supply passwords or OTPs to this tool.",
    inputSchema: {},
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    },
    run: () => request({ action: "login" }),
  });
