import { errorMessage, ValidationError } from "../../lib/errors.js";
import { CompanionReplacedError, runCloudSession } from "./cloud-socket.js";
import type { CompanionConfig } from "./config.js";
import { loadIdentity } from "./identity.js";
import type { CompanionState } from "./actions.js";

const MAX_BACKOFF_MS = 30000;
const REMOTE_TIMEOUT_MS = 30000;

/**
 * Keeps the companion connected to the cloud relay with capped exponential
 * backoff, until disabled, aborted or replaced by another companion.
 */
export class CloudRelay {
  identity: string | undefined;
  error = "";
  private abort: AbortController | null = null;

  constructor(
    private readonly config: CompanionConfig,
    private readonly state: CompanionState,
    private readonly action: (message: unknown) => Promise<unknown>,
  ) {}

  async start(): Promise<void> {
    if (this.abort || !this.config.cloudEnabled || !this.state.enabled) return;
    try {
      const u = new URL(this.config.cloudOrigin);
      if (u.protocol !== "https:" || u.origin !== this.config.cloudOrigin)
        throw new ValidationError("Cloud origin must be an HTTPS origin.");
      this.identity = await loadIdentity(this.config.credentialHelper, this.config.cloudOrigin);
      const identity = this.identity;
      this.abort = new AbortController();
      const signal = this.abort.signal;
      let failures = 0;
      // Re-read on every iteration: stop()/disconnect flip these while we await.
      const running = () => !signal.aborted && this.state.enabled;
      while (running()) {
        try {
          await runCloudSession({
            origin: this.config.cloudOrigin,
            identity,
            signal,
            action: this.action,
            onConnected: () => {
              this.state.cloudConnected = true;
              this.error = "";
              failures = 0;
            },
          });
        } catch (e) {
          if (signal.aborted) break;
          this.state.cloudConnected = false;
          this.error = errorMessage(e);
          if (e instanceof CompanionReplacedError) break;
          const delay = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** Math.min(failures++, 5));
          await sleep(delay, signal);
        }
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") this.error = errorMessage(e);
    } finally {
      this.state.cloudConnected = false;
      this.abort = null;
    }
  }

  stop(): void {
    this.abort?.abort();
  }

  /** Authenticated POST to the relay's companion routes (pairing, disconnect). */
  async remote(route: string, body: unknown = {}, signal?: AbortSignal): Promise<unknown> {
    const timeout = AbortSignal.timeout(REMOTE_TIMEOUT_MS);
    const r = await fetch(this.config.cloudOrigin + route, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + String(this.identity),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!r.ok) throw new Error("Cloud relay returned HTTP " + String(r.status));
    return r.json();
  }
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
  });
}
