import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

/**
 * Base class for expected, user-facing failures. Messages are written for the
 * agent/owner and are returned verbatim as MCP tool errors, so they must never
 * contain credentials or raw upstream payloads.
 */
export abstract class JijiMcpError extends Error {
  abstract readonly code: string;
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = new.target.name;
  }
}

/** Input rejected by a domain rule (beyond the tool's zod schema). */
export class ValidationError extends JijiMcpError {
  readonly code = "invalid_input";
}

/** Jiji answered with an HTTP error or a payload whose format changed. */
export class UpstreamError extends JijiMcpError {
  readonly code = "upstream_error";
}

/** The browser companion is offline, busy, timed out or lost its socket. */
export class CompanionError extends JijiMcpError {
  readonly code = "companion_unavailable";
}

/** The OAuth grant does not include account-feature access. */
export class PermissionDeniedError extends JijiMcpError {
  readonly code = "permission_denied";
}

/** A cursor, plan or conversation reference is unknown or expired. */
export class NotFoundError extends JijiMcpError {
  readonly code = "not_found";
}

/** Message text for any thrown value (non-Error throws are stringified). */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Single mapping from thrown errors to MCP tool results. Every tool reports
 * failures as `isError` results whose text is the error message, matching the
 * JavaScript implementation byte for byte.
 */
export function toToolError(error: unknown): CallToolResult {
  return { isError: true, content: [{ type: "text", text: errorMessage(error) }] };
}
