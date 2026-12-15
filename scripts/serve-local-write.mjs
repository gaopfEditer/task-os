import http from "node:http";
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = join(here, "..");
const PORT = Number(process.env.PORT || 8768);
const HOST = "127.0.0.1";
const WRITE_ALLOW = new Set(["data/crypto_ops.json"]);
const TRADER_BRIDGE_REL = "data/trader-bot-bridge.local.json";
const MAUSBOT_BRIDGE_REL = "data/mausbot-bot-bridge.local.json";

function loadBridge(rel) {
  const abs = join(ROOT, rel);
  if (!existsSync(abs)) return null;
  try {
    const j = JSON.parse(readFileSync(abs, "utf8"));
    return j && typeof j === "object" ? j : null;
  } catch {
    return null;
  }
}

function loadTraderBridge() {
  return loadBridge(TRADER_BRIDGE_REL);
}

function loadMausbotBridge() {
  return loadBridge(MAUSBOT_BRIDGE_REL);
}

async function dispatchBridgeWebhook(cfg, payload, res) {
  const message = String(payload.message ?? "").trim();
  if (!message) {
    sendJson(res, 400, { ok: false, error: "message 不能为空" });
    return;
  }
  const usePublic = payload.channel === "public";
  const url = usePublic
    ? String(cfg.webhookUrlPublic || "").trim()
    : String(cfg.webhookUrlLocal || cfg.webhookUrlPublic || "").trim();
  if (!url) {
    sendJson(res, 503, { ok: false, error: "未配置 webhook URL" });
    return;
  }
  const upstream = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message }),
  });
  const text = await upstream.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  sendJson(res, upstream.ok || upstream.status === 202 ? 200 : upstream.status, {
    ok: upstream.ok || upstream.status === 202,
    status: upstream.status,
    channel: usePublic ? "public" : "local",
    data,
  });
}

function sendBridgeConfig(cfg, res, defaults) {
  sendJson(res, 200, {
    ok: true,
    hasConfig: Boolean(cfg?.webhookUrlLocal || cfg?.webhookUrlPublic),
    botName: cfg?.botName || defaults.botName,
    automationName: cfg?.automationName || defaults.automationName,
    hasLocal: Boolean(cfg?.webhookUrlLocal),
    hasPublic: Boolean(cfg?.webhookUrlPublic),
  });
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".md": "text/markdown; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function safeRel(urlPath) {
  const raw = decodeURIComponent((urlPath || "/").split("?")[0] || "/");
  if (raw.includes("\0")) return null;
  const rel = raw === "/" ? "index.html" : raw.replace(/^\/+/, "");
  const abs = resolve(ROOT, rel);
  const relToRoot = relative(ROOT, abs);
  if (!relToRoot || relToRoot.startsWith("..") || relToRoot.includes(".." + sep)) return null;
  return relToRoot.split(sep).join("/");
}

function sendJson(res, status, obj) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(obj));
}

function sendFile(res, abs) {
  const ext = extname(abs).toLowerCase();
  res.writeHead(200, {
    "Content-Type": MIME[ext] || "application/octet-stream",
    "Cache-Control": "no-store, no-cache, must-revalidate",
    Pragma: "no-cache",
  });
  createReadStream(abs).pipe(res);
}

function readBody(req, limit = 2 * 1024 * 1024) {
  return new Promise((resolveBody, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error("body too large"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolveBody(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url || "/", "http://" + HOST + ":" + PORT);
    const method = (req.method || "GET").toUpperCase();

    if (u.pathname === "/__local_save_health") {
      sendJson(res, 200, { ok: true, write: true, allow: [...WRITE_ALLOW] });
      return;
    }

    if (u.pathname === "/__trader_bot_config" && method === "GET") {
      sendBridgeConfig(loadTraderBridge(), res, {
        botName: "【main】交易员",
        automationName: "外部调用交易员",
      });
      return;
    }

    if (u.pathname === "/__trader_bot_dispatch" && method === "POST") {
      const cfg = loadTraderBridge();
      if (!cfg) {
        sendJson(res, 503, { ok: false, error: "缺少 data/trader-bot-bridge.local.json" });
        return;
      }
      const body = await readBody(req, 256 * 1024);
      let payload;
      try {
        payload = JSON.parse(body || "{}");
      } catch {
        sendJson(res, 400, { ok: false, error: "invalid json" });
        return;
      }
      await dispatchBridgeWebhook(cfg, payload, res);
      return;
    }

    if (u.pathname === "/__mausbot_bot_config" && method === "GET") {
      sendBridgeConfig(loadMausbotBridge(), res, {
        botName: "MausBot",
        automationName: "外部调用 MausBot",
      });
      return;
    }

    if (u.pathname === "/__mausbot_bot_dispatch" && method === "POST") {
      const cfg = loadMausbotBridge();
      if (!cfg) {
        sendJson(res, 503, { ok: false, error: "缺少 data/mausbot-bot-bridge.local.json" });
        return;
      }
      const body = await readBody(req, 256 * 1024);
      let payload;
      try {
        payload = JSON.parse(body || "{}");
      } catch {
        sendJson(res, 400, { ok: false, error: "invalid json" });
        return;
      }
      await dispatchBridgeWebhook(cfg, payload, res);
      return;
    }

    if (method === "PUT" || method === "POST") {
      const rel = safeRel(u.pathname);
      if (!rel || !WRITE_ALLOW.has(rel)) {
        sendJson(res, 403, { error: "path not writable" });
        return;
      }
      const body = await readBody(req);
      try {
        JSON.parse(body);
      } catch {
        sendJson(res, 400, { error: "invalid json" });
        return;
      }
      const abs = join(ROOT, rel);
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, body.endsWith("\n") ? body : body + "\n", "utf8");
      sendJson(res, 200, { ok: true, path: rel, bytes: Buffer.byteLength(body, "utf8") });
      return;
    }

    if (method !== "GET" && method !== "HEAD") {
      res.writeHead(405);
      res.end("Method Not Allowed");
      return;
    }

    const rel = safeRel(u.pathname);
    if (!rel) {
      res.writeHead(400);
      res.end("Bad path");
      return;
    }
    const abs = join(ROOT, rel);
    if (!existsSync(abs) || !statSync(abs).isFile()) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    if (method === "HEAD") {
      const st = statSync(abs);
      res.writeHead(200, {
        "Content-Type": MIME[extname(abs).toLowerCase()] || "application/octet-stream",
        "Content-Length": st.size,
        "Cache-Control": "no-store",
      });
      res.end();
      return;
    }
    sendFile(res, abs);
  } catch (err) {
    sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
  }
});

server.on("error", (err) => {
  console.error(err);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log("task-os local write server http://" + HOST + ":" + PORT + "/");
  console.log("writable: " + [...WRITE_ALLOW].join(", "));
  console.log("trader bot: GET /__trader_bot_config , POST /__trader_bot_dispatch");
});
