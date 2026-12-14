import type { McpServer, ToolCallback } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult, ToolAnnotations } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { toToolError } from "../lib/errors.js";

export type ToolArgs<S extends z.ZodRawShape> = z.output<z.ZodObject<S>>;

/** A typed MCP tool: zod input shape, inferred argument type and handler. */
export interface ToolSpec<S extends z.ZodRawShape> {
  name: string;
  description: string;
  inputSchema: S;
  annotations?: ToolAnnotations;
  /** Returns any JSON-serialisable value; throws for tool errors. */
  run(args: ToolArgs<S>): unknown;
}

export const defineTool = <S extends z.ZodRawShape>(spec: ToolSpec<S>): ToolSpec<S> => spec;

export const READ_ONLY: ToolAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
};

/** Prepares something for owner review; never mutates Jiji by itself. */
export const PREPARES_CHANGE: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: true,
};

const outputSchema = { data: z.unknown() };

/**
 * Registers a tool with the shared result envelope: the value is returned as
 * JSON text and as `structuredContent.data`; any thrown error becomes an
 * `isError` result carrying the error message.
 */
export function registerTool<S extends z.ZodRawShape>(server: McpServer, spec: ToolSpec<S>): void {
  const handler = async (args: ToolArgs<S>): Promise<CallToolResult> => {
    try {
      const text = JSON.stringify(await spec.run(args));
      const data: unknown = JSON.parse(text);
      return {
        content: [{ type: "text", text }],
        structuredContent: { data },
      };
    } catch (error) {
      return toToolError(error);
    }
  };
  server.registerTool(
    spec.name,
    {
      description: spec.description,
      inputSchema: spec.inputSchema,
      outputSchema,
      annotations: spec.annotations ?? READ_ONLY,
    },
    // Boundary cast: the SDK cannot relate its generic ShapeOutput<S> to zod's
    // z.output<ZodObject<S>>. It validates args against this same shape before
    // invoking the handler, so the runtime types agree.
    handler as unknown as ToolCallback<S>,
  );
}
