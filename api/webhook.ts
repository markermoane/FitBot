import type { VercelRequest, VercelResponse } from "@vercel/node";
import type { Bot } from "grammy";
import { bot } from "../src/bot.js";
import { getPerfSnapshot, markRequestStart, resetRequestPerf, setPerf } from "../src/perf.js";

export const config = {
  api: {
    bodyParser: true
  }
};

export default async function handler(
  req: VercelRequest,
  res: VercelResponse
) {
  const t0 = performance.now();
  markRequestStart();
  resetRequestPerf();

  if (req.method !== "POST") {
    return res.status(405).send("Method Not Allowed");
  }

  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  const receivedSecret = req.headers["x-telegram-bot-api-secret-token"];

  if (
    !secret ||
    typeof receivedSecret !== "string" ||
    receivedSecret !== secret
  ) {
    return res.status(401).send("Unauthorized");
  }

  const body = req.body;

  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    !Number.isInteger((body as any).update_id)
  ) {
    return res.status(400).send("Invalid Telegram Update");
  }

  try {
    const initT0 = performance.now();
    await bot.init();
    setPerf("lastInitDbMs", Math.round(performance.now() - initT0));

    const hT0 = performance.now();
    await bot.handleUpdate(
      body as Parameters<Bot["handleUpdate"]>[0]
    );
    setPerf("lastHandlerMs", Math.round(performance.now() - hT0));

    const total = Math.round(performance.now() - t0);
    setPerf("lastWebhookMs", total);
    setPerf("updatedAt", new Date().toISOString());
    const p = getPerfSnapshot();
    console.log(`[perf] total=${total}ms initDb=${Math.round(p.lastInitDbMs)}ms db=${Math.round(p.lastDbQueryMs)}ms/${p.lastDbQueryCount} tg=${Math.round(p.lastTelegramApiMs)}ms/${p.lastTelegramApiCalls} region=${process.env.VERCEL_REGION || "unknown"}`);
    return res.status(200).send("OK");
  } catch (error) {
    const total = Math.round(performance.now() - t0);
    setPerf("lastWebhookMs", total);
    setPerf("updatedAt", new Date().toISOString());
    console.error("Webhook processing failed:", error, getPerfSnapshot());
    return res.status(500).send("Internal Server Error");
  }
}
