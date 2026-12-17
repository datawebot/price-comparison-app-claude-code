// Minimal client for datawebot's MCP server over plain HTTP (JSON-RPC).
// Key comes from DATAWEBOT_API_KEY (loaded from .env by server.js). Never log it.

const ENDPOINT = "https://mcp.datawebot.com/mcp";
const PROTOCOL_VERSION = "2025-06-18";

let rpcId = 0;
let sessionId = null; // set if the server hands one out on initialize
let initPromise = null;

class DatawebotError extends Error {
  constructor(message, { status, code } = {}) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function headers() {
  const key = process.env.DATAWEBOT_API_KEY;
  if (!key) throw new DatawebotError("DATAWEBOT_API_KEY is not set (expected in .env)");
  const h = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    Authorization: `Bearer ${key}`,
    "MCP-Protocol-Version": PROTOCOL_VERSION,
  };
  if (sessionId) h["Mcp-Session-Id"] = sessionId;
  return h;
}

// The server may answer with plain JSON or a Server-Sent Events stream.
async function readJsonRpc(res) {
  const text = await res.text();
  const type = res.headers.get("content-type") || "";
  if (type.includes("text/event-stream")) {
    const messages = text
      .split(/\r?\n/)
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).trim())
      .filter(Boolean)
      .map((d) => JSON.parse(d));
    return messages.find((m) => m.result || m.error) || messages[messages.length - 1];
  }
  return text ? JSON.parse(text) : null;
}

async function post(body, timeoutMs = 30000) {
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (res.headers.get("mcp-session-id")) sessionId = res.headers.get("mcp-session-id");
  if (!res.ok && res.status !== 202) {
    let detail = "";
    try {
      const j = await readJsonRpc(res);
      detail = j?.error?.message || j?.message || "";
    } catch {}
    throw new DatawebotError(`datawebot HTTP ${res.status}${detail ? `: ${detail}` : ""}`, { status: res.status });
  }
  return res.status === 202 ? null : readJsonRpc(res);
}

function initialize() {
  initPromise ??= (async () => {
    await post({
      jsonrpc: "2.0",
      id: ++rpcId,
      method: "initialize",
      params: { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: "price-compare", version: "0.1.0" } },
    });
    await post({ jsonrpc: "2.0", method: "notifications/initialized" });
  })().catch((err) => {
    initPromise = null; // let the next call try again
    throw err;
  });
  return initPromise;
}

// Call an MCP tool and return its parsed payload ({ data, summary, meta, ... }).
async function callTool(name, args) {
  await initialize();
  const msg = await post({ jsonrpc: "2.0", id: ++rpcId, method: "tools/call", params: { name, arguments: args } });
  if (msg?.error) throw new DatawebotError(msg.error.message || "tool call failed", { code: msg.error.code });
  const result = msg?.result;
  let payload = result?.structuredContent;
  if (!payload) {
    const text = (result?.content || []).filter((c) => c.type === "text").map((c) => c.text).join("");
    try {
      payload = JSON.parse(text);
    } catch {
      payload = { error: { message: text || "empty response" } };
    }
  }
  if (result?.isError || payload?.error) {
    const e = payload?.error;
    throw new DatawebotError(typeof e === "string" ? e : e?.message || e?.code || "tool returned an error", { code: e?.code });
  }
  return payload;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// search_products on one shop. If datawebot answers "working", poll get_results.
async function searchProducts({ query, site, limit = 10, maxCredits = 5, maxWaitMs = 60000 }) {
  let payload = await callTool("search_products", { query, site, country: "US", limit, max_credits: maxCredits });
  const deadline = Date.now() + maxWaitMs;
  while (payload?.data?.status === "working") {
    if (Date.now() > deadline) throw new DatawebotError(`timed out waiting for ${site}`);
    await sleep(Math.min(10, Math.max(2, payload.data.check_after_seconds || 5)) * 1000);
    payload = await callTool("get_results", { request_id: payload.data.request_id });
  }
  return payload;
}

module.exports = { searchProducts, callTool, DatawebotError };
