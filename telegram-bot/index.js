"use strict";

const crypto = require("crypto");
const http = require("http");
const admin = require("firebase-admin");
const { getFirestore } = require("firebase-admin/firestore");
const { onRequest } = require("firebase-functions/v2/https");
const { createBotHandler } = require("./botLogic");

const PROJECT_ID = process.env.FIREBASE_PROJECT_ID || "gen-lang-client-0125290990";
const DATABASE_ID =
  process.env.FIRESTORE_DATABASE_ID ||
  "ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633";

let cachedHandler = null;

function initHandler() {
  if (cachedHandler) return cachedHandler;

  const botToken = (process.env.TELEGRAM_BOT_TOKEN || "").trim();
  if (!botToken) {
    throw new Error("Missing TELEGRAM_BOT_TOKEN in server environment variables.");
  }

  const app = admin.apps.length
    ? admin.app()
    : admin.initializeApp({ projectId: PROJECT_ID });

  const db = getFirestore(app, DATABASE_ID);
  cachedHandler = createBotHandler({ db, botToken });
  return cachedHandler;
}

function verifyWebhookSecret(req) {
  const expected = (process.env.TELEGRAM_WEBHOOK_SECRET || "").trim();
  if (!expected) {
    // Reject webhook calls if secret is not configured in production
    return false;
  }
  const received = String(req.headers["x-telegram-bot-api-secret-token"] || "");
  const expectedBuf = Buffer.from(expected, "utf8");
  const receivedBuf = Buffer.from(received, "utf8");
  if (expectedBuf.length !== receivedBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, receivedBuf);
}

/**
 * Firebase Cloud Functions v2 HTTPS Webhook entrypoint.
 * Deploy with: firebase deploy --only functions:telegramWebhook
 */
exports.telegramWebhook = onRequest(
  {
    region: "europe-west1",
    maxInstances: 20,
    secrets: ["TELEGRAM_BOT_TOKEN", "TELEGRAM_WEBHOOK_SECRET"],
  },
  async (req, res) => {
    if (req.method !== "POST") {
      res.status(405).send("Method Not Allowed");
      return;
    }
    if (!verifyWebhookSecret(req)) {
      res.status(403).send("Forbidden");
      return;
    }

    try {
      const handleUpdate = initHandler();
      await handleUpdate(req.body);
      res.status(200).json({ ok: true });
    } catch (err) {
      console.error("NexoraEDU Telegram webhook error:", err);
      // Return 200 to prevent Telegram infinite retry storms on transient user errors
      res.status(200).json({ ok: false });
    }
  }
);

/**
 * Standalone Node.js runtime (Webhook server OR --polling dev mode).
 */
async function startStandalone() {
  const handleUpdate = initHandler();
  const isPolling = process.argv.includes("--polling");

  if (isPolling) {
    const botToken = process.env.TELEGRAM_BOT_TOKEN.trim();
    console.log("NexoraEDU Telegram Bot started in long-polling dev mode...");
    let offset = 0;
    while (true) {
      try {
        const res = await fetch(
          `https://api.telegram.org/bot${botToken}/getUpdates?timeout=25&offset=${offset}`
        );
        const data = await res.json();
        if (data.ok && Array.isArray(data.result)) {
          for (const upd of data.result) {
            offset = upd.update_id + 1;
            await handleUpdate(upd).catch((e) => console.error("Update error:", e));
          }
        }
      } catch (err) {
        console.error("Polling error:", err);
        await new Promise((r) => setTimeout(r, 3000));
      }
    }
  }

  const port = Number(process.env.PORT || 8080);
  const server = http.createServer((req, res) => {
    if (req.method === "GET" && req.url === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, service: "nexoraedu-telegram-bot" }));
      return;
    }

    if (req.method !== "POST" || req.url !== "/webhook") {
      res.writeHead(404);
      res.end("Not Found");
      return;
    }

    if (!verifyWebhookSecret(req)) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }

    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 256 * 1024) {
        req.destroy();
      }
    });
    req.on("end", async () => {
      try {
        const update = JSON.parse(body || "{}");
        await handleUpdate(update);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
      } catch (err) {
        console.error("Standalone webhook error:", err);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false }));
      }
    });
  });

  server.listen(port, () => {
    console.log(`NexoraEDU Telegram Bot webhook listening on port ${port}`);
  });
}

if (require.main === module) {
  startStandalone().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
