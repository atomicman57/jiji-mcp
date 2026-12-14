import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import http from "node:http";
import { fileURLToPath } from "node:url";
import { escapeHtml as escape } from "../../http/responses.js";
import { errorMessage, ValidationError } from "../../lib/errors.js";
import type { JijiBrowser } from "../browser/driver.js";
import type { CompanionState } from "./actions.js";
import type { CloudRelay } from "./cloud-relay.js";
import { saveConfig, type CompanionConfig } from "./config.js";
import type { ApprovalPlans } from "./plans.js";

const PANEL_ASSETS = new URL("../../../assets/panel/", import.meta.url);
const MAX_FORM_CHARS = 12000;
const COOKIE = "jiji-companion";

export interface ControlPanelDeps {
  port: number;
  origin: string;
  config: CompanionConfig;
  state: CompanionState;
  browser: JijiBrowser;
  plans: ApprovalPlans;
  relay: CloudRelay;
  action: (message: unknown) => Promise<unknown>;
}

function send(res: http.ServerResponse, data: unknown, status = 200): void {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(JSON.stringify(data));
}

async function readForm(req: http.IncomingMessage): Promise<URLSearchParams> {
  let raw = "";
  for await (const c of req) {
    raw += String(c);
    if (raw.length > MAX_FORM_CHARS) throw new ValidationError("Request too large.");
  }
  return new URLSearchParams(raw);
}

/**
 * Loopback-only owner control page: sign-in, pairing codes, connect /
 * disconnect and plan approval. State-changing POSTs need the exact Host and
 * Origin, the per-process HttpOnly session cookie and the per-process CSRF
 * token, so neither other sites nor agents can approve plans.
 */
export function createControlPanel(deps: ControlPanelDeps): http.Server {
  const { port, origin, config, state, browser, plans, relay, action } = deps;
  const session = randomBytes(32).toString("hex");
  const csrf = randomBytes(32).toString("hex");
  const csrfField = `<input type="hidden" name="csrf" value="${csrf}">`;

  function html(res: http.ServerResponse, body: string): void {
    res.writeHead(200, {
      "Content-Type": "text/html;charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy":
        "default-src 'self'; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      "Set-Cookie": `${COOKIE}=${session}; HttpOnly; SameSite=Strict; Path=/`,
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
    });
    res.end(
      `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Jiji MCP companion</title><link rel="stylesheet" href="/panel.css"><body><main><a class="brand" href="/">Jiji MCP</a>${body}</main><script src="/panel.js"></script></body></html>`,
    );
  }

  const hasSession = (req: http.IncomingMessage) =>
    req.headers.cookie?.split(";").some((c) => c.trim() === `${COOKIE}=${session}`) ?? false;

  async function post(req: http.IncomingMessage, res: http.ServerResponse, u: URL): Promise<void> {
    if (req.headers.origin !== origin || !hasSession(req)) {
      send(res, { error: "Open the companion control page before submitting an action." }, 403);
      return;
    }
    const form = await readForm(req);
    if (form.get("csrf") !== csrf) {
      send(res, { error: "Request expired. Reload the control page." }, 403);
      return;
    }
    if (u.pathname === "/api/login") {
      send(res, await action({ action: "login" }));
      return;
    }
    if (u.pathname === "/api/pair") {
      if (!relay.identity)
        throw new ValidationError(relay.error || "Cloud relay is not configured.");
      const { code } = (await relay.remote("/bridge/pair")) as { code: string };
      send(res, { code, expires_in: 600 });
      return;
    }
    if (u.pathname === "/api/disconnect") {
      state.enabled = false;
      config.enabled = false;
      await saveConfig(config);
      relay.stop();
      if (relay.identity) await relay.remote("/bridge/disconnect").catch(() => {});
      await browser.run(() => browser.close());
      send(res, { disconnected: true });
      return;
    }
    if (u.pathname === "/api/connect") {
      state.enabled = true;
      config.enabled = true;
      await saveConfig(config);
      void relay.start();
      send(res, { connected: true });
      return;
    }
    if (u.pathname.startsWith("/api/approve/")) {
      send(
        res,
        await plans.approve(u.pathname.split("/").pop() ?? "", (p) =>
          browser.run<unknown>(() =>
            p.type === "jiji_message"
              ? browser.send(p)
              : p.type === "jiji_advert"
                ? browser.executeAdvert(p.parameters as Parameters<JijiBrowser["executeAdvert"]>[0])
                : browser.executeAction(String(p.operation), p.parameters),
          ),
        ),
      );
      return;
    }
    send(res, { error: "Not found" }, 404);
    return;
  }

  function approvalPage(res: http.ServerResponse, id: string): void {
    const p = plans.public(plans.get(id));
    const approve = (label: string) =>
      `<form action="/api/approve/${escape(p.id)}" method="post">${csrfField}<button ${p.state !== "pending" ? "disabled" : ""}>${label}</button></form><p id="result" role="status">Status: ${escape(p.state)}</p>`;
    if (p.type !== "jiji_message") {
      html(
        res,
        `<span class="eyebrow">REVIEW EXACT CHANGES</span><h1>${escape(p.title)}</h1><p>${escape(p.purpose)}</p><pre>${escape(JSON.stringify(p.parameters, null, 2))}</pre><p>This approval applies these changes once on your Jiji account. Review public posts, reports, and deletions carefully. Payments and credential changes are completed directly on Jiji.</p>${approve("Approve these changes on Jiji")}`,
      );
      return;
    }
    html(
      res,
      `<span class="eyebrow">REVIEW BEFORE SENDING</span><h1>Message ${escape(p.seller)}</h1><p>${escape(p.title)}</p><a href="${escape(p.listing_url)}" target="_blank" rel="noreferrer">View the exact Jiji listing</a>${p.offer_amount === undefined ? "" : `<h2>Native offer: ₦${escape(p.offer_amount)}</h2>`}<pre>${escape(p.message)}</pre><p>Approval sends this exact message or offer once. Check any offer, delivery address, or payment commitment carefully.</p>${approve("Approve and send on Jiji")}`,
    );
    return;
  }

  const home = () =>
    `<span class="eyebrow">NO BROWSER EXTENSION REQUIRED</span><h1>Your Jiji, connected.</h1><p>Sign in directly on Jiji in the companion browser. Your agents share the connection; your password and cookies stay in that browser.</p><section><h2>Connection</h2><p id="status" role="status">Checking connection…</p><form action="/api/login" method="post">${csrfField}<button>Open Jiji sign-in</button></form><form action="/api/connect" method="post">${csrfField}<button class="secondary">Connect agents</button></form></section><section><h2>Pair ChatGPT, Claude or Grokbot</h2><p>Use this MCP URL in your agent:</p><code>${escape(config.cloudOrigin)}/mcp</code><p>Generate a code for each agent. Enter it only on your MCP server’s connection page.</p><form action="/api/pair" method="post">${csrfField}<button>Generate pairing code</button></form><output id="pairing"></output></section><section><h2>Review changes</h2><p>Agents can prepare messages and account changes. You review their exact contents here before anything is submitted. Preparing a plan sends nothing. Payments, identity uploads and credential changes are completed directly on Jiji.</p></section><form action="/api/disconnect" method="post">${csrfField}<button class="secondary">Disconnect</button></form><p id="result" role="status"></p>`;

  return http.createServer((req, res) => {
    void (async (): Promise<void> => {
      try {
        if (req.headers.host !== `127.0.0.1:${port}`) {
          send(res, { error: "Host rejected" }, 403);
          return;
        }
        const u = new URL(req.url ?? "/", origin);
        if (req.method === "POST") {
          await post(req, res, u);
          return;
        }
        if (req.method !== "GET") {
          send(res, { error: "Method rejected" }, 405);
          return;
        }
        if (u.pathname === "/panel.css" || u.pathname === "/panel.js") {
          const file = fileURLToPath(new URL(u.pathname.slice(1), PANEL_ASSETS));
          res.writeHead(200, {
            "Content-Type": u.pathname.endsWith(".css") ? "text/css" : "text/javascript",
            "X-Content-Type-Options": "nosniff",
          });
          res.end(await fs.readFile(file));
          return;
        }
        if (u.pathname === "/api/status") {
          send(res, {
            ...((await action({ action: "status" })) as object),
            enabled: state.enabled,
            cloud_error: relay.error,
          });
          return;
        }
        if (u.pathname.startsWith("/approve/")) {
          approvalPage(res, u.pathname.split("/").pop() ?? "");
          return;
        }
        if (u.pathname === "/") {
          html(res, home());
          return;
        }
        send(res, { error: "Not found" }, 404);
        return;
      } catch (e) {
        send(res, { error: errorMessage(e) }, 400);
      }
    })();
  });
}
