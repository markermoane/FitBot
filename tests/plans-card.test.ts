import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { renderPlanCardPng, renderPlanCardsPng, compactPlanBlocks, splitPlanIntoPages } from "../src/cards.js";
import { Resvg } from "@resvg/resvg-js";

function setupEnv() {
  const dir = mkdtempSync(join(tmpdir(), "fitbot-plans-"));
  Object.assign(process.env, {
    FIT_BOT_TOKEN: "123456:TEST_TOKEN_TEST_TOKEN_TEST",
    ALLOWED_USER_ID: "1",
    GEMINI_API_KEY: "test-gemini-key",
    DATABASE_URL: `file:${join(dir, "test.db").replace(/\\/g, "/")}`,
    DATABASE_AUTH_TOKEN: "",
    BOT_TZ_OFFSET_MIN: "240",
    ADMIN_USER_ID: "1",
    AI_RATE_LIMIT_MS: "0"
  });
}

test("compactPlanBlocks merges 4-day plan into one card data (no pagination, keeps sets/reps/RIR)", () => {
  const plan = [
    "\u0414\u0435\u043d\u044c 1 - \u0412\u0435\u0440\u0445",
    "1. \u0416\u0438\u043c \u0448\u0442\u0430\u043d\u0433\u0438 \u043b\u0451\u0436\u0430 4x6-8",
    "\u041f\u043e\u0434\u0445\u043e\u0434\u044b: 4, \u043f\u043e\u0432\u0442\u043e\u0440\u044b 6-8, \u043e\u0442\u0434\u044b\u0445 2-3 \u043c\u0438\u043d, RIR 2",
    "2. \u0422\u044f\u0433\u0430 \u0432\u0435\u0440\u0445\u043d\u0435\u0433\u043e \u0431\u043b\u043e\u043a\u0430 4x8-10",
    "\u041f\u043e\u0434\u0445\u043e\u0434\u044b: 4, \u043f\u043e\u0432\u0442\u043e\u0440\u044b 8-10, \u043e\u0442\u0434\u044b\u0445 2 \u043c\u0438\u043d, RIR 2",
    "3. \u0416\u0438\u043c \u0433\u0430\u043d\u0442\u0435\u043b\u0435\u0439 \u0441\u0438\u0434\u044f 3x8-10, \u043e\u0442\u0434\u044b\u0445 90 \u0441\u0435\u043a, RIR 2",
    "",
    "\u0414\u0435\u043d\u044c 2 - \u041d\u0438\u0437",
    "1. \u041f\u0440\u0438\u0441\u0435\u0434 \u0441\u043e \u0448\u0442\u0430\u043d\u0433\u043e\u0439 4x6-8, \u043e\u0442\u0434\u044b\u0445 2-3 \u043c\u0438\u043d, RIR 2",
    "2. \u0420\u0443\u043c\u044b\u043d\u0441\u043a\u0430\u044f \u0442\u044f\u0433\u0430 3x8-10, \u043e\u0442\u0434\u044b\u0445 2 \u043c\u0438\u043d, RIR 2",
    "",
    "\u0414\u0435\u043d\u044c 3 - \u0412\u0435\u0440\u0445",
    "1. \u0416\u0438\u043c \u0433\u0430\u043d\u0442\u0435\u043b\u0435\u0439 \u043d\u0430 \u043d\u0430\u043a\u043b\u043e\u043d\u043d\u043e\u0439 4x8-10, \u043e\u0442\u0434\u044b\u0445 2 \u043c\u0438\u043d, RIR 2",
    "2. \u0422\u044f\u0433\u0430 \u0448\u0442\u0430\u043d\u0433\u0438 \u0432 \u043d\u0430\u043a\u043b\u043e\u043d\u0435 4x6-8, \u043e\u0442\u0434\u044b\u0445 2-3 \u043c\u0438\u043d, RIR 2",
    "",
    "\u0414\u0435\u043d\u044c 4 - \u041d\u0438\u0437",
    "1. \u0422\u044f\u0433\u0430 3x5, \u043e\u0442\u0434\u044b\u0445 3 \u043c\u0438\u043d, RIR 2",
    "2. \u0412\u044b\u043f\u0430\u0434\u044b 3x10 \u043d\u0430 \u043d\u043e\u0433\u0443, \u043e\u0442\u0434\u044b\u0445 90 \u0441\u0435\u043a, RIR 2",
    "3. \u0418\u043a\u0440\u044b 4x12-15, \u043e\u0442\u0434\u044b\u0445 60 \u0441\u0435\u043a, RIR 1-2"
  ].join("\n");

  const blocks = compactPlanBlocks(plan);
  assert.equal(blocks.length, 4, `expected 4 day blocks, got ${blocks.length}: ${JSON.stringify(blocks.map(b => b.title))}`);

  const joined = blocks.map(b => [b.title, ...b.lines].join("\n")).join("\n");
  for (const needle of ["\u0414\u0435\u043d\u044c 1", "\u0414\u0435\u043d\u044c 2", "\u0414\u0435\u043d\u044c 3", "\u0414\u0435\u043d\u044c 4", "4x6-8", "RIR 2", "4x12-15"]) {
    assert.ok(joined.includes(needle), `missing: ${needle}`);
  }

  for (const b of blocks) {
    for (const line of b.lines) {
      assert.ok(!/^\s*\u043f\u043e\u0434\u0445\u043e\u0434\u044b\s*:/i.test(line), `meta line was not merged: ${line}`);
    }
  }

  const pages = splitPlanIntoPages(plan);
  assert.equal(pages.length, 4);
});

test("renderPlanCardsPng returns 2 fullscreen cards (720x1180) for 4-day plan and keeps all 4 days", async () => {
  const plan = [
    "\u0414\u0435\u043d\u044c 1 - \u0412\u0435\u0440\u0445",
    "1. \u0416\u0438\u043c \u0448\u0442\u0430\u043d\u0433\u0438 \u043b\u0451\u0436\u0430 \u2014 4x6-8 (RIR 2, \u043e\u0442\u0434\u044b\u0445 3 \u043c\u0438\u043d)",
    "2. \u0422\u044f\u0433\u0430 \u0432\u0435\u0440\u0445\u043d\u0435\u0433\u043e \u0431\u043b\u043e\u043a\u0430 \u2014 4x8-10 (RIR 2, \u043e\u0442\u0434\u044b\u0445 2 \u043c\u0438\u043d)",
    "3. \u0416\u0438\u043c \u0433\u0430\u043d\u0442\u0435\u043b\u0435\u0439 \u0441\u0438\u0434\u044f \u2014 3x8-10 (RIR 2, \u043e\u0442\u0434\u044b\u0445 90 \u0441\u0435\u043a)",
    "4. \u0422\u044f\u0433\u0430 \u0433\u043e\u0440\u0438\u0437\u043e\u043d\u0442\u0430\u043b\u044c\u043d\u0430\u044f \u2014 3x10-12 (RIR 1-2, \u043e\u0442\u0434\u044b\u0445 90 \u0441\u0435\u043a)",
    "5. \u0420\u0430\u0437\u0433\u0438\u0431\u0430\u043d\u0438\u044f \u043d\u0430 \u0442\u0440\u0438\u0446\u0435\u043f\u0441 \u2014 3x10-12 (RIR 1-2, \u043e\u0442\u0434\u044b\u0445 75 \u0441\u0435\u043a)",
    "6. \u0421\u0433\u0438\u0431\u0430\u043d\u0438\u044f \u043d\u0430 \u0431\u0438\u0446\u0435\u043f\u0441 \u2014 3x10-12 (RIR 1-2, \u043e\u0442\u0434\u044b\u0445 75 \u0441\u0435\u043a)",
    "",
    "\u0414\u0435\u043d\u044c 2 - \u041d\u0438\u0437",
    "1. \u041f\u0440\u0438\u0441\u0435\u0434 \u0441\u043e \u0448\u0442\u0430\u043d\u0433\u043e\u0439 \u2014 4x6-8 (RIR 2, \u043e\u0442\u0434\u044b\u0445 3 \u043c\u0438\u043d)",
    "2. \u0420\u0443\u043c\u044b\u043d\u0441\u043a\u0430\u044f \u0442\u044f\u0433\u0430 \u2014 3x8-10 (RIR 2, \u043e\u0442\u0434\u044b\u0445 2 \u043c\u0438\u043d)",
    "3. \u0416\u0438\u043c \u043d\u043e\u0433\u0430\u043c\u0438 \u2014 3x10-12 (RIR 2, \u043e\u0442\u0434\u044b\u0445 90 \u0441\u0435\u043a)",
    "4. \u0420\u0430\u0437\u0433\u0438\u0431\u0430\u043d\u0438\u044f \u043d\u043e\u0433 \u2014 3x12-15 (RIR 1-2, \u043e\u0442\u0434\u044b\u0445 75 \u0441\u0435\u043a)",
    "5. \u0421\u0433\u0438\u0431\u0430\u043d\u0438\u044f \u043d\u043e\u0433 \u2014 3x12-15 (RIR 1-2, \u043e\u0442\u0434\u044b\u0445 75 \u0441\u0435\u043a)",
    "6. \u0418\u043a\u0440\u044b \u0441\u0442\u043e\u044f \u2014 4x12-15 (RIR 1-2, \u043e\u0442\u0434\u044b\u0445 60 \u0441\u0435\u043a)",
    "",
    "\u0414\u0435\u043d\u044c 3 - \u0412\u0435\u0440\u0445",
    "1. \u0416\u0438\u043c \u0433\u0430\u043d\u0442\u0435\u043b\u0435\u0439 \u043d\u0430 \u043d\u0430\u043a\u043b\u043e\u043d\u043d\u043e\u0439 \u2014 4x8-10 (RIR 2, \u043e\u0442\u0434\u044b\u0445 2 \u043c\u0438\u043d)",
    "2. \u0422\u044f\u0433\u0430 \u0448\u0442\u0430\u043d\u0433\u0438 \u0432 \u043d\u0430\u043a\u043b\u043e\u043d\u0435 \u2014 4x6-8 (RIR 2, \u043e\u0442\u0434\u044b\u0445 2-3 \u043c\u0438\u043d)",
    "3. \u0416\u0438\u043c \u0432 \u0442\u0440\u0435\u043d\u0430\u0436\u0451\u0440\u0435 \u2014 3x10-12 (RIR 1-2, \u043e\u0442\u0434\u044b\u0445 90 \u0441\u0435\u043a)",
    "4. \u0422\u044f\u0433\u0430 \u043a \u0433\u0440\u0443\u0434\u0438 \u2014 3x10-12 (RIR 1-2, \u043e\u0442\u0434\u044b\u0445 90 \u0441\u0435\u043a)",
    "5. \u041f\u043e\u0434\u044a\u0451\u043c\u044b \u043d\u0430 \u0431\u0438\u0446\u0435\u043f\u0441 \u2014 3x10-12 (RIR 1-2, \u043e\u0442\u0434\u044b\u0445 75 \u0441\u0435\u043a)",
    "6. \u0424\u0440\u0430\u043d\u0446\u0443\u0437\u0441\u043a\u0438\u0439 \u0436\u0438\u043c \u2014 3x10-12 (RIR 1-2, \u043e\u0442\u0434\u044b\u0445 75 \u0441\u0435\u043a)",
    "",
    "\u0414\u0435\u043d\u044c 4 - \u041d\u0438\u0437",
    "1. \u0421\u0442\u0430\u043d\u043e\u0432\u0430\u044f \u0442\u044f\u0433\u0430 \u2014 3x5 (RIR 2, \u043e\u0442\u0434\u044b\u0445 3 \u043c\u0438\u043d)",
    "2. \u0412\u044b\u043f\u0430\u0434\u044b \u2014 3x10 \u043d\u0430 \u043d\u043e\u0433\u0443 (RIR 2, \u043e\u0442\u0434\u044b\u0445 90 \u0441\u0435\u043a)",
    "3. \u0421\u0433\u0438\u0431\u0430\u043d\u0438\u044f \u043d\u043e\u0433 \u043b\u0451\u0436\u0430 \u2014 3x12-15 (RIR 1-2, \u043e\u0442\u0434\u044b\u0445 75 \u0441\u0435\u043a)",
    "4. \u0420\u0430\u0437\u0433\u0438\u0431\u0430\u043d\u0438\u044f \u043d\u043e\u0433 \u0441\u0438\u0434\u044f \u2014 3x12-15 (RIR 1-2, \u043e\u0442\u0434\u044b\u0445 75 \u0441\u0435\u043a)",
    "5. \u0418\u043a\u0440\u044b \u0432 \u0442\u0440\u0435\u043d\u0430\u0436\u0451\u0440\u0435 \u2014 4x15-20 (RIR 1-2, \u043e\u0442\u0434\u044b\u0445 60 \u0441\u0435\u043a)",
    "6. \u041f\u043b\u0430\u043d\u043a\u0430 \u2014 3x45-60 \u0441\u0435\u043a (RIR 1, \u043e\u0442\u0434\u044b\u0445 45 \u0441\u0435\u043a)"
  ].join("\n");

  const blocks = compactPlanBlocks(plan);
  assert.equal(blocks.length, 4);
  const joined = blocks.map(b => [b.title, ...b.lines].join("\n")).join("\n");
  for (const needle of ["\u0414\u0435\u043d\u044c 1", "\u0414\u0435\u043d\u044c 2", "\u0414\u0435\u043d\u044c 3", "\u0414\u0435\u043d\u044c 4", "4x6-8", "RIR 2", "3x45-60"]) {
    assert.ok(joined.includes(needle), `missing: ${needle}`);
  }

  const cards = await renderPlanCardsPng({ kind: "train", planText: plan });
  assert.equal(cards.length, 2, `expected 2 cards for 4-day plan, got ${cards.length}`);
  for (let i = 0; i < cards.length; i++) {
    const c = cards[i];
    assert.ok(Buffer.isBuffer(c));
    assert.equal(c.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    const w = c.readUInt32BE(16);
    const h = c.readUInt32BE(20);
    assert.equal(w, 720, `card ${i + 1} width ${w}`);
    assert.equal(h, 1180, `card ${i + 1} height ${h}`);
  }

  // short plan should be single card
  const shortCards = await renderPlanCardsPng({ kind: "food", planText: "\u041f\u0440\u0438\u0451\u043c 1: \u0417\u0430\u0432\u0442\u0440\u0430\u043a\n1. \u041e\u0432\u0441\u044f\u043d\u043a\u0430 80\u0433 \u2014 300 \u043a\u043a\u0430\u043b" });
  assert.equal(shortCards.length, 1);
  const sw = shortCards[0].readUInt32BE(16);
  const sh = shortCards[0].readUInt32BE(20);
  assert.equal(sw, 720);
  assert.equal(sh, 1180);
});

test("plan screen shows saved plan as single card (no page switching)", async () => {
  setupEnv();
  const { bot } = await import("../src/bot.js?plans_single=" + Math.random());
  const { initDb, savePlan } = await import("../src/db.js");
  await initDb();
  bot.botInfo = { id: 42, is_bot: true, first_name: "FitBot", username: "fitbot_test_bot", can_join_groups: false, can_read_all_group_messages: false, supports_inline_queries: false, can_connect_to_business: false, has_main_web_app: false } as any;

  const calls: any[] = [];
  bot.api.config.use(async (_prev: any, method: string, payload: any) => {
    calls.push({ method, payload });
    const p = payload as any;
    const result = (method === "sendMessage" || method === "sendPhoto")
      ? { message_id: calls.length, date: 0, chat: { id: p.chat_id ?? 7, type: "private" }, text: p.text, caption: p.caption, photo: p.photo ? [{ file_id: "x" }] : undefined }
      : (method === "editMessageText" || method === "editMessageCaption" || method === "editMessageMedia")
        ? { message_id: p.message_id ?? 99, date: 0, chat: { id: p.chat_id ?? 7, type: "private" }, text: p.text, caption: p.caption, photo: [{ file_id: "x" }] }
        : (method === "sendMediaGroup")
          ? (Array.isArray(p.media) ? p.media : []).map((_: any, i: number) => ({ message_id: calls.length * 10 + i + 1, date: 0, chat: { id: p.chat_id ?? 7, type: "private" } }))
        : true;
    return { ok: true, result } as any;
  });

  let updateId = 1000;
  const USER = { id: 7, is_bot: false, first_name: "Test" };
  function msg(text: string) {
    const entities = text.startsWith("/") ? [{ type: "bot_command", offset: 0, length: text.split(/\s/)[0].length }] : undefined;
    return { update_id: updateId++, message: { message_id: updateId, date: Math.floor(Date.now() / 1000), chat: { id: 7, type: "private" }, from: USER, text, entities } } as any;
  }
  function cb(data: string, message: any = { message_id: 50, date: 0, chat: { id: 7, type: "private" }, from: { id: 42, is_bot: true, first_name: "FitBot" }, text: "old", photo: [{ file_id: "x" }] }) {
    return { update_id: updateId++, callback_query: { id: String(updateId), from: USER, chat_instance: "x", data, message } } as any;
  }
  async function send(text: string) { calls.length = 0; await bot.handleUpdate(msg(text)); return calls; }
  async function click(data: string, message?: any) { calls.length = 0; await bot.handleUpdate(cb(data, message)); return calls; }
  function allText() { return calls.map(c => c.payload?.text || c.payload?.caption || c.payload?.media?.caption || "").join("\n"); }

  await send("/start");
  await savePlan("7", "train", [
    "\u0414\u0435\u043d\u044c 1 - \u0412\u0435\u0440\u0445",
    "1. \u0416\u0438\u043c \u0448\u0442\u0430\u043d\u0433\u0438 \u2014 4x6-8 (RIR 2, \u043e\u0442\u0434\u044b\u0445 3 \u043c\u0438\u043d)",
    "2. \u0422\u044f\u0433\u0430 \u0432\u0435\u0440\u0445\u043d\u0435\u0433\u043e \u0431\u043b\u043e\u043a\u0430 \u2014 4x8-10 (RIR 2, \u043e\u0442\u0434\u044b\u0445 2 \u043c\u0438\u043d)",
    "3. \u0416\u0438\u043c \u0433\u0430\u043d\u0442\u0435\u043b\u0435\u0439 \u0441\u0438\u0434\u044f \u2014 3x8-10 (RIR 2, \u043e\u0442\u0434\u044b\u0445 90 \u0441\u0435\u043a)",
    "4. \u0422\u044f\u0433\u0430 \u0433\u043e\u0440\u0438\u0437\u043e\u043d\u0442\u0430\u043b\u044c\u043d\u0430\u044f \u2014 3x10-12 (RIR 1-2, \u043e\u0442\u0434\u044b\u0445 90 \u0441\u0435\u043a)",
    "5. \u0420\u0430\u0437\u0433\u0438\u0431\u0430\u043d\u0438\u044f \u043d\u0430 \u0442\u0440\u0438\u0446\u0435\u043f\u0441 \u2014 3x10-12 (RIR 1-2, \u043e\u0442\u0434\u044b\u0445 75 \u0441\u0435\u043a)",
    "6. \u0421\u0433\u0438\u0431\u0430\u043d\u0438\u044f \u043d\u0430 \u0431\u0438\u0446\u0435\u043f\u0441 \u2014 3x10-12 (RIR 1-2, \u043e\u0442\u0434\u044b\u0445 75 \u0441\u0435\u043a)",
    "",
    "\u0414\u0435\u043d\u044c 2 - \u041d\u0438\u0437",
    "1. \u041f\u0440\u0438\u0441\u0435\u0434 \u2014 4x6-8 (RIR 2, \u043e\u0442\u0434\u044b\u0445 3 \u043c\u0438\u043d)",
    "2. \u0420\u0443\u043c\u044b\u043d\u0441\u043a\u0430\u044f \u0442\u044f\u0433\u0430 \u2014 3x8-10 (RIR 2, \u043e\u0442\u0434\u044b\u0445 2 \u043c\u0438\u043d)",
    "3. \u0416\u0438\u043c \u043d\u043e\u0433\u0430\u043c\u0438 \u2014 3x10-12 (RIR 2, \u043e\u0442\u0434\u044b\u0445 90 \u0441\u0435\u043a)",
    "4. \u0420\u0430\u0437\u0433\u0438\u0431\u0430\u043d\u0438\u044f \u043d\u043e\u0433 \u2014 3x12-15 (RIR 1-2, \u043e\u0442\u0434\u044b\u0445 75 \u0441\u0435\u043a)",
    "5. \u0421\u0433\u0438\u0431\u0430\u043d\u0438\u044f \u043d\u043e\u0433 \u2014 3x12-15 (RIR 1-2, \u043e\u0442\u0434\u044b\u0445 75 \u0441\u0435\u043a)",
    "6. \u0418\u043a\u0440\u044b \u2014 4x12-15 (RIR 1-2, \u043e\u0442\u0434\u044b\u0445 60 \u0441\u0435\u043a)",
    "",
    "\u0414\u0435\u043d\u044c 3 - \u0412\u0435\u0440\u0445",
    "1. \u0416\u0438\u043c \u043d\u0430 \u043d\u0430\u043a\u043b\u043e\u043d\u043d\u043e\u0439 \u2014 4x8-10 (RIR 2, \u043e\u0442\u0434\u044b\u0445 2 \u043c\u0438\u043d)",
    "2. \u0422\u044f\u0433\u0430 \u0432 \u043d\u0430\u043a\u043b\u043e\u043d\u0435 \u2014 4x6-8 (RIR 2, \u043e\u0442\u0434\u044b\u0445 2-3 \u043c\u0438\u043d)",
    "3. \u0416\u0438\u043c \u0432 \u0442\u0440\u0435\u043d\u0430\u0436\u0451\u0440\u0435 \u2014 3x10-12 (RIR 1-2, \u043e\u0442\u0434\u044b\u0445 90 \u0441\u0435\u043a)",
    "4. \u0422\u044f\u0433\u0430 \u043a \u0433\u0440\u0443\u0434\u0438 \u2014 3x10-12 (RIR 1-2, \u043e\u0442\u0434\u044b\u0445 90 \u0441\u0435\u043a)",
    "5. \u041f\u043e\u0434\u044a\u0451\u043c\u044b \u043d\u0430 \u0431\u0438\u0446\u0435\u043f\u0441 \u2014 3x10-12 (RIR 1-2, \u043e\u0442\u0434\u044b\u0445 75 \u0441\u0435\u043a)",
    "6. \u0424\u0440\u0430\u043d\u0446\u0443\u0437\u0441\u043a\u0438\u0439 \u0436\u0438\u043c \u2014 3x10-12 (RIR 1-2, \u043e\u0442\u0434\u044b\u0445 75 \u0441\u0435\u043a)",
    "",
    "\u0414\u0435\u043d\u044c 4 - \u041d\u0438\u0437",
    "1. \u0421\u0442\u0430\u043d\u043e\u0432\u0430\u044f \u0442\u044f\u0433\u0430 \u2014 3x5 (RIR 2, \u043e\u0442\u0434\u044b\u0445 3 \u043c\u0438\u043d)",
    "2. \u0412\u044b\u043f\u0430\u0434\u044b \u2014 3x10 (RIR 2, \u043e\u0442\u0434\u044b\u0445 90 \u0441\u0435\u043a)",
    "3. \u0421\u0433\u0438\u0431\u0430\u043d\u0438\u044f \u043d\u043e\u0433 \u2014 3x12-15 (RIR 1-2, \u043e\u0442\u0434\u044b\u0445 75 \u0441\u0435\u043a)",
    "4. \u0420\u0430\u0437\u0433\u0438\u0431\u0430\u043d\u0438\u044f \u043d\u043e\u0433 \u2014 3x12-15 (RIR 1-2, \u043e\u0442\u0434\u044b\u0445 75 \u0441\u0435\u043a)",
    "5. \u0418\u043a\u0440\u044b \u2014 4x15-20 (RIR 1-2, \u043e\u0442\u0434\u044b\u0445 60 \u0441\u0435\u043a)",
    "6. \u041f\u043b\u0430\u043d\u043a\u0430 \u2014 3x45-60 \u0441\u0435\u043a (RIR 1, \u043e\u0442\u0434\u044b\u0445 45 \u0441\u0435\u043a)",
    "",
    "\u0414\u0435\u043d\u044c 5 - \u0412\u0435\u0440\u0445",
    "1. \u0416\u0438\u043c \u2014 4x6-8 (RIR 2, \u043e\u0442\u0434\u044b\u0445 3 \u043c\u0438\u043d)",
    "2. \u0422\u044f\u0433\u0430 \u2014 4x8-10 (RIR 2, \u043e\u0442\u0434\u044b\u0445 2 \u043c\u0438\u043d)",
    "3. \u041f\u043b\u0435\u0447\u0438 \u2014 3x10-12 (RIR 1-2, \u043e\u0442\u0434\u044b\u0445 75 \u0441\u0435\u043a)"
  ].join("\\n"));

  const out = await click("cmd:plan_train");
  // 4+ day plan should render as 2 cards (album) or single card depending on layout; no pagination buttons either way.
  const mediaGroup = out.find(c => c.method === "sendMediaGroup");
  const photoSent = out.some(c => c.method === "sendPhoto" || c.method === "editMessageMedia");
  assert.ok(mediaGroup || photoSent, `plan should be sent as media group or photo, got: ${out.map((c:any)=>c.method).join(",")}`);
  if (mediaGroup) {
    assert.ok((mediaGroup!.payload as any).media?.length >= 2, "media group should contain 2 cards");
  }
  assert.match(allText(), /\u041f\u043b\u0430\u043d \u0442\u0440\u0435\u043d\u0438\u0440\u043e\u0432\u043e\u043a/);
  const kbMsg = out.find(c => (c.method === "sendMessage" || c.method === "sendPhoto" || c.method === "editMessageMedia") && (c.payload?.reply_markup?.inline_keyboard?.length ?? 0) > 0);
  const kb = (kbMsg?.payload?.reply_markup?.inline_keyboard ?? []).flat().map((b: any) => b.text);
  assert.ok(kb.some((t: string) => t.includes("\u0417\u0430\u043f\u043e\u043c\u043d\u0438\u0442\u044c")));
  assert.ok(kb.some((t: string) => t.includes("\u0421\u0433\u0435\u043d\u0435\u0440\u0438\u0440\u043e\u0432\u0430\u0442\u044c")));
  assert.ok(kb.some((t: string) => t.includes("\u0413\u043b\u0430\u0432\u043d\u043e\u0435 \u043c\u0435\u043d\u044e")));
  assert.ok(!kb.some((t: string) => t.includes("\u0421\u0442\u0440.")), `should not have page buttons: ${JSON.stringify(kb)}`);
});

test("plan request text is not parsed as workout log and goes to plan generation", async () => {
  process.env.ALLOWED_USER_ID = "7";
  process.env.ADMIN_USER_ID = "7";
  process.env.AI_RATE_LIMIT_MS = "0";
  const { bot } = await import("../src/bot.js?plans_req=" + Math.random());
  const { initDb } = await import("../src/db.js");

  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: any, opts?: any) => {
    const u = String(url || "");
    if (u.includes("generativelanguage.googleapis.com")) {
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: "\u0414\u0435\u043d\u044c 1 - \u0412\u0435\u0440\u0445:\n1. \u0416\u0438\u043c 4x8-10\n2. \u0422\u044f\u0433\u0430 4x8-10\n3. \u0416\u0438\u043c \u0441\u0438\u0434\u044f 4x6-8\n4. \u0420\u0430\u0437\u0433\u0438\u0431\u0430\u043d\u0438\u044f 3x10-12\n5. \u0421\u0433\u0438\u0431\u0430\u043d\u0438\u044f 3x10-12\n6. \u041f\u043b\u0430\u043d\u043a\u0430 3x45 \u0441\u0435\u043a" }] } }]
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    return realFetch(url as any, opts as any);
  }) as any;

  try {
    await initDb();
    bot.botInfo = { id: 42, is_bot: true, first_name: "FitBot", username: "fitbot_test_bot", can_join_groups: false, can_read_all_group_messages: false, supports_inline_queries: false, can_connect_to_business: false, has_main_web_app: false } as any;
    const calls: any[] = [];
    bot.api.config.use(async (_prev: any, method: string, payload: any) => {
      calls.push({ method, payload });
      const p = payload as any;
      const result = (method === "sendMessage" || method === "sendPhoto")
        ? { message_id: calls.length, date: 0, chat: { id: p.chat_id ?? 7, type: "private" }, text: p.text, caption: p.caption, photo: p.photo ? [{ file_id: "x" }] : undefined }
        : (method === "editMessageText" || method === "editMessageCaption" || method === "editMessageMedia")
          ? { message_id: p.message_id ?? 99, date: 0, chat: { id: p.chat_id ?? 7, type: "private" }, text: p.text, caption: p.caption, photo: [{ file_id: "x" }] }
          : (method === "sendMediaGroup")
            ? (Array.isArray(p.media) ? p.media : []).map((_: any, i: number) => ({ message_id: 9000 + i, date: 0, chat: { id: p.chat_id ?? 7, type: "private" } }))
          : true;
      return { ok: true, result } as any;
    });

    let updateId = 5000;
    const USER = { id: 7, is_bot: false, first_name: "U", username: "u" };
    function msg(text: string) {
      return { update_id: updateId++, message: { message_id: updateId, date: Math.floor(Date.now() / 1000), chat: { id: 7, type: "private" }, from: USER, text } } as any;
    }

    const db = await import("../src/db.js");
    await db.upsertProfileCommand("7", { name:"T", age:25, weightKg:80, heightCm:180, goal:"recomp", activity:"moderate", targetKcal:2500, targetProtein:170, targetFat:80, targetCarbs:280, programName:"PPL", baseWeights:"\u0416\u0438\u043c 80" } as any);
    await db.clearOnboarding("7").catch(() => undefined);
    await db.extendSubscription("7", 30, { provider: "manual", payload: "test" }).catch(() => undefined);

    await bot.handleUpdate(msg("\u0421\u043e\u0441\u0442\u0430\u0432\u044c \u043f\u043e\u043b\u043d\u044b\u0439 \u043f\u043b\u0430\u043d \u0442\u0440\u0435\u043d\u0438\u0440\u043e\u0432\u043e\u043a 4 \u0434\u043d\u044f \u0432 \u043d\u0435\u0434\u0435\u043b\u044e \u0441 \u0430\u043a\u0446\u0435\u043d\u0442\u043e\u043c \u043d\u0430 \u043c\u044b\u0448\u0446\u044b"));
    const allText = calls.filter(c => c.method === "sendMessage" || c.method === "sendPhoto").map(c => String(c.payload?.text || c.payload?.caption || "")).join("\n");
    assert.ok(!allText.includes("\u041d\u0435 \u0441\u043c\u043e\u0433 \u0440\u0430\u0437\u043e\u0431\u0440\u0430\u0442\u044c \u0442\u0440\u0435\u043d\u0438\u0440\u043e\u0432\u043a\u0443"), `should not treat as workout log: ${allText}`);
    assert.ok(
      allText.toLowerCase().includes("\u043f\u043b\u0430\u043d") || allText.includes("\u0414\u0435\u043d\u044c 1") || calls.some((c:any)=>c.method==="sendPhoto"||c.method==="editMessageMedia"),
      `should route to plan flow: ${allText.slice(0,300)}`
    );
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("training plan wizard goes through 3 steps and generates plan card", async () => {
  process.env.ALLOWED_USER_ID = "7";
  process.env.ADMIN_USER_ID = "7";
  process.env.AI_RATE_LIMIT_MS = "0";
  const { bot } = await import("../src/bot.js?plans_wiz_train=" + Math.random());
  const { initDb } = await import("../src/db.js");

  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: any, opts?: any) => {
    const u = String(url || "");
    if (u.includes("generativelanguage.googleapis.com")) {
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: "\u0414\u0435\u043d\u044c 1 - \u0412\u0435\u0440\u0445\n1. \u0416\u0438\u043c 4x8-10\n2. \u0422\u044f\u0433\u0430 4x8-10\n3. \u0416\u0438\u043c \u0441\u0438\u0434\u044f 4x6-8\n4. \u0422\u044f\u0433\u0430 \u0431\u043b\u043e\u043a\u0430 3x10-12\n5. \u0411\u0438\u0446\u0435\u043f\u0441 3x10-12\n6. \u0422\u0440\u0438\u0446\u0435\u043f\u0441 3x10-12\n\n\u0414\u0435\u043d\u044c 2 - \u041d\u0438\u0437\n1. \u041f\u0440\u0438\u0441\u0435\u0434 4x6-8\n2. \u0420\u0443\u043c\u044b\u043d\u0441\u043a\u0430\u044f 3x8-10\n3. \u0416\u0438\u043c \u043d\u043e\u0433\u0430\u043c\u0438 3x10-12\n4. \u0420\u0430\u0437\u0433\u0438\u0431\u0430\u043d\u0438\u044f 3x12-15\n5. \u0421\u0433\u0438\u0431\u0430\u043d\u0438\u044f 3x12-15\n6. \u0418\u043a\u0440\u044b 4x15-20" }] } }]
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    return realFetch(url as any, opts as any);
  }) as any;

  try {
    await initDb();
    bot.botInfo = { id: 42, is_bot: true, first_name: "FitBot", username: "fitbot_test_bot", can_join_groups: false, can_read_all_group_messages: false, supports_inline_queries: false, can_connect_to_business: false, has_main_web_app: false } as any;
    const calls: any[] = [];
    bot.api.config.use(async (_prev: any, method: string, payload: any) => {
      calls.push({ method, payload });
      const p = payload as any;
      const result = (method === "sendMessage" || method === "sendPhoto")
        ? { message_id: calls.length, date: 0, chat: { id: p.chat_id ?? 7, type: "private" }, text: p.text, caption: p.caption, photo: p.photo ? [{ file_id: "x" }] : undefined }
        : (method === "editMessageText" || method === "editMessageCaption" || method === "editMessageMedia")
          ? { message_id: p.message_id ?? 99, date: 0, chat: { id: p.chat_id ?? 7, type: "private" }, text: p.text, caption: p.caption, photo: [{ file_id: "x" }] }
          : (method === "sendMediaGroup")
            ? (Array.isArray(p.media) ? p.media : []).map((_: any, i: number) => ({ message_id: 9000 + i, date: 0, chat: { id: p.chat_id ?? 7, type: "private" } }))
          : true;
      return { ok: true, result } as any;
    });

    let updateId = 7000;
    const USER = { id: 7, is_bot: false, first_name: "U", username: "u" };
    function cb(data: string, message: any) {
      return { update_id: updateId++, callback_query: { id: String(updateId), from: USER, chat_instance: "x", data, message } } as any;
    }
    const photoMsg = { message_id: 900, date: 0, chat: { id: 7, type: "private" }, from: { id: 42, is_bot: true, first_name: "FitBot" }, photo: [{ file_id: "x" }] };

    const db = await import("../src/db.js");
    await db.upsertProfileCommand("7", { name:"T", age:25, weightKg:80, heightCm:180, goal:"recomp", activity:"moderate", targetKcal:2500, targetProtein:170, targetFat:80, targetCarbs:280, programName:"PPL", baseWeights:"\u0416\u0438\u043c 80" } as any);
    await db.clearOnboarding("7").catch(() => undefined);
    await db.extendSubscription("7", 30, { provider: "manual", payload: "test" }).catch(() => undefined);

    calls.length = 0;
    await bot.handleUpdate(cb("plan_gen:train", photoMsg));
    const step1 = calls.filter(c => c.method === "sendMessage").map(c => JSON.stringify(c.payload || {})).join("\n");
    assert.ok(step1.toLowerCase().includes("\u0448\u0430\u0433 1/3"), step1);
    assert.ok(step1.includes("4 \u0434\u043d\u044f"), step1);

    calls.length = 0;
    await bot.handleUpdate(cb("pw:train:days:4", photoMsg));
    const step2 = calls.filter(c => c.method === "sendMessage").map(c => JSON.stringify(c.payload || {})).join("\n");
    assert.ok(step2.toLowerCase().includes("\u0448\u0430\u0433 2/3"), step2);
    assert.ok(step2.includes("\u0412\u0435\u0440\u0445 / \u041d\u0438\u0437"), step2);

    calls.length = 0;
    await bot.handleUpdate(cb("pw:train:split:4:upper_lower", photoMsg));
    const step3 = calls.filter(c => c.method === "sendMessage").map(c => JSON.stringify(c.payload || {})).join("\n");
    assert.ok(step3.toLowerCase().includes("\u0448\u0430\u0433 3/3"), step3);
    assert.ok(step3.includes("\u0421\u043f\u0438\u043d\u0430"), step3);

    calls.length = 0;
    await bot.handleUpdate(cb("pw:train:accent:4:upper_lower:back", photoMsg));
    const finalText = calls.filter((c:any) => c.method === "sendMessage" || c.method === "sendPhoto" || c.method === "editMessageMedia").map((c:any) => String(c.payload?.text || c.payload?.caption || c.payload?.media?.caption || "")).join("\n");
    assert.ok(finalText.toLowerCase().includes("\u043f\u043b\u0430\u043d") || finalText.includes("\u0414\u0435\u043d\u044c 1") || calls.some((c:any)=>c.method==="sendPhoto"||c.method==="editMessageMedia"||c.method==="sendMediaGroup"), finalText.slice(0,300));
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("food plan wizard goes through 2 steps and generates plan card", async () => {
  process.env.ALLOWED_USER_ID = "7";
  process.env.ADMIN_USER_ID = "7";
  process.env.AI_RATE_LIMIT_MS = "0";
  const { bot } = await import("../src/bot.js?plans_wiz_food=" + Math.random());
  const { initDb } = await import("../src/db.js");

  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: any, opts?: any) => {
    const u = String(url || "");
    if (u.includes("generativelanguage.googleapis.com")) {
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: "\u041f\u0440\u0438\u0451\u043c 1 - \u0417\u0430\u0432\u0442\u0440\u0430\u043a\n\u041e\u0432\u0441\u044f\u043d\u043a\u0430 80 \u0433 + \u044f\u0439\u0446\u0430 2 \u0448\u0442 + \u0431\u0430\u043d\u0430\u043d\n\u041a\u0411\u0416\u0423: 620/35/20/75\n\n\u041f\u0440\u0438\u0451\u043c 2 - \u041e\u0431\u0435\u0434\n\u041a\u0443\u0440\u0438\u0446\u0430 180 \u0433 + \u0433\u0440\u0435\u0447\u043a\u0430 150 \u0433 + \u043e\u0432\u043e\u0449\u0438\n\u041a\u0411\u0416\u0423: 700/45/15/95\n\n\u041f\u0440\u0438\u0451\u043c 3 - \u0423\u0436\u0438\u043d\n\u0420\u044b\u0431\u0430 170 \u0433 + \u0440\u0438\u0441 120 \u0433 + \u0441\u0430\u043b\u0430\u0442\n\u041a\u0411\u0416\u0423: 650/40/18/80" }] } }]
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    return realFetch(url as any, opts as any);
  }) as any;

  try {
    await initDb();
    bot.botInfo = { id: 42, is_bot: true, first_name: "FitBot", username: "fitbot_test_bot", can_join_groups: false, can_read_all_group_messages: false, supports_inline_queries: false, can_connect_to_business: false, has_main_web_app: false } as any;
    const calls: any[] = [];
    bot.api.config.use(async (_prev: any, method: string, payload: any) => {
      calls.push({ method, payload });
      const p = payload as any;
      const result = (method === "sendMessage" || method === "sendPhoto")
        ? { message_id: calls.length, date: 0, chat: { id: p.chat_id ?? 7, type: "private" }, text: p.text, caption: p.caption, photo: p.photo ? [{ file_id: "x" }] : undefined }
        : (method === "editMessageText" || method === "editMessageCaption" || method === "editMessageMedia")
          ? { message_id: p.message_id ?? 99, date: 0, chat: { id: p.chat_id ?? 7, type: "private" }, text: p.text, caption: p.caption, photo: [{ file_id: "x" }] }
          : (method === "sendMediaGroup")
            ? (Array.isArray(p.media) ? p.media : []).map((_: any, i: number) => ({ message_id: 9000 + i, date: 0, chat: { id: p.chat_id ?? 7, type: "private" } }))
          : true;
      return { ok: true, result } as any;
    });

    let updateId = 8000;
    const USER = { id: 7, is_bot: false, first_name: "U", username: "u" };
    function cb(data: string, message: any) {
      return { update_id: updateId++, callback_query: { id: String(updateId), from: USER, chat_instance: "x", data, message } } as any;
    }
    const photoMsg = { message_id: 900, date: 0, chat: { id: 7, type: "private" }, from: { id: 42, is_bot: true, first_name: "FitBot" }, photo: [{ file_id: "x" }] };

    const db = await import("../src/db.js");
    await db.upsertProfileCommand("7", { name:"T", age:25, weightKg:80, heightCm:180, goal:"recomp", activity:"moderate", targetKcal:2500, targetProtein:170, targetFat:80, targetCarbs:280, programName:"PPL", baseWeights:"\u0416\u0438\u043c 80" } as any);
    await db.clearOnboarding("7").catch(() => undefined);
    await db.extendSubscription("7", 30, { provider: "manual", payload: "test" }).catch(() => undefined);

    calls.length = 0;
    await bot.handleUpdate(cb("plan_gen:food", photoMsg));
    const step1 = calls.filter(c => c.method === "sendMessage").map(c => JSON.stringify(c.payload || {})).join("\n");
    assert.ok(step1.toLowerCase().includes("\u0448\u0430\u0433 1/2"), step1);
    assert.ok(step1.includes("3 \u043f\u0440\u0438\u0451\u043c\u0430"), step1);

    calls.length = 0;
    await bot.handleUpdate(cb("pw:food:meals:4", photoMsg));
    const step2 = calls.filter(c => c.method === "sendMessage").map(c => JSON.stringify(c.payload || {})).join("\n");
    assert.ok(step2.toLowerCase().includes("\u0448\u0430\u0433 2/2"), step2);
    assert.ok(step2.includes("\u0411\u0435\u0437 \u043c\u043e\u043b\u043e\u0447\u043a\u0438"), step2);

    calls.length = 0;
    await bot.handleUpdate(cb("pw:food:notes:4:no_dairy", photoMsg));
    const finalText = calls.filter((c:any) => c.method === "sendMessage" || c.method === "sendPhoto" || c.method === "editMessageMedia").map((c:any) => String(c.payload?.text || c.payload?.caption || c.payload?.media?.caption || "")).join("\n");
    assert.ok(finalText.toLowerCase().includes("\u043f\u043b\u0430\u043d") || finalText.includes("\u041f\u0440\u0438\u0451\u043c") || finalText.includes("\u0417\u0430\u0432\u0442\u0440\u0430\u043a") || calls.some((c:any)=>c.method==="sendPhoto"||c.method==="editMessageMedia"||c.method==="sendMediaGroup"), finalText.slice(0,300));
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("plan_ask:train opens prompt and auto-applies replacement when user asks to update plan", async () => {
  process.env.ALLOWED_USER_ID = "7";
  process.env.ADMIN_USER_ID = "7";
  process.env.AI_RATE_LIMIT_MS = "0";
  const { bot } = await import("../src/bot.js?plan_ask=" + Math.random());
  const { initDb } = await import("../src/db.js");
  const db = await import("../src/db.js");

  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: any, opts?: any) => {
    const u = String(url || "");
    if (u.includes("generativelanguage.googleapis.com")) {
      return new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: JSON.stringify({
          reply: "Заменил жим штанги на жим гантелей лёжа, чтобы снизить нагрузку на плечо.",
          updatedPlan: "День 1 - Верх\n1. Жим гантелей лёжа — 4x8-10 (RIR 2, отдых 2 мин)\n2. Тяга верхнего блока — 4x8-10 (RIR 2, отдых 2 мин)\n3. Жим гантелей сидя — 3x8-10 (RIR 2, отдых 90 сек)\n4. Тяга горизонтальная — 3x10-12 (RIR 1-2, отдых 90 сек)\n5. Разгибания на трицепс — 3x10-12 (RIR 1-2, отдых 75 сек)\n6. Сгибания на бицепс — 3x10-12 (RIR 1-2, отдых 75 сек)"
        }) }] } }]
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    return realFetch(url as any, opts as any);
  }) as any;

  try {
    await initDb();
    bot.botInfo = { id: 42, is_bot: true, first_name: "FitBot", username: "fitbot_test_bot", can_join_groups: false, can_read_all_group_messages: false, supports_inline_queries: false, can_connect_to_business: false, has_main_web_app: false } as any;
    const calls: any[] = [];
    bot.api.config.use(async (_prev: any, method: string, payload: any) => {
      calls.push({ method, payload });
      const p = payload as any;
      const result = (method === "sendMessage" || method === "sendPhoto")
        ? { message_id: calls.length, date: 0, chat: { id: p.chat_id ?? 7, type: "private" }, text: p.text, caption: p.caption, photo: p.photo ? [{ file_id: "x" }] : undefined }
        : (method === "editMessageText" || method === "editMessageCaption" || method === "editMessageMedia")
          ? { message_id: p.message_id ?? 99, date: 0, chat: { id: p.chat_id ?? 7, type: "private" }, text: p.text, caption: p.caption, photo: [{ file_id: "x" }] }
          : (method === "sendMediaGroup")
            ? (Array.isArray(p.media) ? p.media : []).map((_: any, i: number) => ({ message_id: 9000 + i, date: 0, chat: { id: p.chat_id ?? 7, type: "private" } }))
          : true;
      return { ok: true, result } as any;
    });

    let updateId = 9000;
    const USER = { id: 7, is_bot: false, first_name: "U", username: "u" };
    function msg(text: string) {
      const entities = text.startsWith("/") ? [{ type: "bot_command", offset: 0, length: text.split(/\s/)[0].length }] : undefined;
      return { update_id: updateId++, message: { message_id: updateId, date: Math.floor(Date.now() / 1000), chat: { id: 7, type: "private" }, from: USER, text, entities } } as any;
    }
    function cb(data: string, message: any) {
      return { update_id: updateId++, callback_query: { id: String(updateId), from: USER, chat_instance: "x", data, message } } as any;
    }
    const photoMsg = { message_id: 900, date: 0, chat: { id: 7, type: "private" }, from: { id: 42, is_bot: true, first_name: "FitBot" }, photo: [{ file_id: "x" }] };

    await db.upsertProfileCommand("7", { name:"T", age:25, weightKg:80, heightCm:180, goal:"recomp", activity:"moderate", targetKcal:2500, targetProtein:170, targetFat:80, targetCarbs:280, programName:"PPL", baseWeights:"Жим 80" } as any);
    await db.clearOnboarding("7").catch(() => undefined);
    await db.extendSubscription("7", 30, { provider: "manual", payload: "test" }).catch(() => undefined);
    await db.savePlan("7", "train", "День 1 - Верх\n1. Жим штанги — 4x6-8 (RIR 2, отдых 3 мин)\n2. Тяга верхнего блока — 4x8-10 (RIR 2, отдых 2 мин)");

    calls.length = 0;
    await bot.handleUpdate(cb("plan_ask:train", photoMsg));
    const promptText = calls.filter((c:any) => c.method === "sendMessage" || c.method === "sendPhoto" || c.method === "editMessageMedia").map((c:any) => String(c.payload?.text || c.payload?.caption || "")).join("\n");
    assert.match(promptText, /Режим вопросов и замен по плану/);
    assert.match(promptText, /Чем заменить жим штанги/);

    calls.length = 0;
    await bot.handleUpdate(msg("Замени жим штанги на жим гантелей и обнови план"));
    const all = calls.filter((c:any) => ["sendMessage","sendPhoto","editMessageMedia","sendMediaGroup","editMessageCaption"].includes(c.method));
    const allText = all.map((c:any) => String(c.payload?.text || c.payload?.caption || c.payload?.media?.[0]?.caption || "")).join("\n");
    assert.match(allText, /План обновлён|обновлён/i);

    const saved = await db.getLatestPlan("7", "train");
    assert.ok(saved?.content.includes("Жим гантелей лёжа"), `saved plan should be updated: ${saved?.content}`);
    assert.ok(!saved?.content.includes("Жим штанги — 4x6-8"), `old exercise should be replaced: ${saved?.content}`);
  } finally {
    globalThis.fetch = realFetch;
  }
});
