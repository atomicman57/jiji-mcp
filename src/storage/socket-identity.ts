/** What a hibernating companion WebSocket carries across Object restarts. */
export interface SocketAttachment {
  protocol: number;
  connectionId?: string;
}

/** The two WebSocket methods this module needs (keeps it unit-testable). */
export interface AttachableSocket {
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
}

// A serialized ID survives hibernation and new JS wrappers for the same socket.
export function socketConnectionId(ws: AttachableSocket): string {
  const attachment = (ws.deserializeAttachment() as SocketAttachment | null) || { protocol: 1 };
  if (!attachment.connectionId) {
    attachment.connectionId = crypto.randomUUID();
    ws.serializeAttachment(attachment);
  }
  return attachment.connectionId;
}

export function matchesSocket(connectionId: string | undefined, ws: AttachableSocket): boolean {
  return connectionId === socketConnectionId(ws);
}
