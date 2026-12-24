import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

async function loadDb() {
  const dir = mkdtempSync(join(tmpdir(), "fitbot-cleanup-"));
  Object.assign(process.env, {
    FIT_BOT_TOKEN: "123456:TEST_TOKEN_TEST_TOKEN_TEST",
    ALLOWED_USER_ID: "1",
    GEMINI_API_KEY: "test-gemini-key",
    DATABASE_URL: `file:${join(dir, "test.db").replace(/\\/g, "/")}`,
    DATABASE_AUTH_TOKEN: "",
    BOT_TZ_OFFSET_MIN: "240",
  });
  const mod = await import("../src/db.js?" + Math.random());
  return mod;
}

test("trackMessageId keeps last 30 ids and clear returns them", async () => {
  const db = await loadDb();
  await db.upsertProfileCommand("1", { name:"T", age:20, weightKg:80, heightCm:180, goal:"recomp", activity:"moderate", targetKcal:2500, targetProtein:160, targetFat:70, targetCarbs:300, programName:"PPL", baseWeights:"Жим 80" } as any);
  for (let i = 1; i <= 35; i++) await db.trackMessageId("1", i);
  const ids = await db.getRecentMessageIds("1");
  assert.equal(ids.length, 30);
  assert.equal(ids[0], 6);
  assert.equal(ids[29], 35);
  const cleared = await db.getAndClearRecentMessageIds("1");
  assert.deepEqual(cleared, ids);
  assert.deepEqual(await db.getRecentMessageIds("1"), []);
});

test("last screen message id is stored and cleared", async () => {
  const db = await loadDb();
  await db.upsertProfileCommand("2", { name:"T", age:20, weightKg:80, heightCm:180, goal:"recomp", activity:"moderate", targetKcal:2500, targetProtein:160, targetFat:70, targetCarbs:300, programName:"PPL", baseWeights:"Жим 80" } as any);
  await db.setLastScreenMessageId("2", 555);
  assert.equal(await db.getLastScreenMessageId("2"), 555);
  await db.setLastScreenMessageId("2", null);
  assert.equal(await db.getLastScreenMessageId("2"), null);
});

test("/stats reply is tracked and removed when user presses Главное меню", async () => {
  const dir = mkdtempSync(join(tmpdir(), "fitbot-stats-cleanup-"));
  Object.assign(process.env, {
    FIT_BOT_TOKEN: "123456:TEST_TOKEN_TEST_TOKEN_TEST",
    ALLOWED_USER_ID: "7",
    ADMIN_USER_ID: "7",
    GEMINI_API_KEY: "test-gemini-key",
    DATABASE_URL: `file:${join(dir, "test.db").replace(/\\/g, "/")}`,
    DATABASE_AUTH_TOKEN: "",
    BOT_TZ_OFFSET_MIN: "240",
    AI_RATE_LIMIT_MS: "0"
  });

  const { bot } = await import("../src/bot.js?cleanup_stats=" + Math.random());
  const { initDb } = await import("../src/db.js");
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
        : true;
    return { ok: true, result } as any;
  });

  let updateId = 1000;
  const USER = { id: 7, is_bot: false, first_name: "Admin", username: "admin" };
  function msg(text: string) {
    const entities = text.startsWith("/") ? [{ type: "bot_command", offset: 0, length: text.split(/\s/)[0].length }] : undefined;
    return { update_id: updateId++, message: { message_id: updateId, date: Math.floor(Date.now() / 1000), chat: { id: 7, type: "private" }, from: USER, text, entities } } as any;
  }
  function cb(data: string, message: any) {
    return { update_id: updateId++, callback_query: { id: String(updateId), from: USER, chat_instance: "x", data, message } } as any;
  }

  calls.length = 0;
  await bot.handleUpdate(msg("/stats"));
  const statsIdx = calls.findIndex(c => c.method === "sendMessage" && String(c.payload?.text || "").includes("Статистика FitBot"));
  assert.ok(statsIdx >= 0, "stats message should be sent");
  const statsMessageId = statsIdx + 1;

  calls.length = 0;
  await bot.handleUpdate(cb("nav:home", { message_id: 999, date: 0, chat: { id: 7, type: "private" }, from: { id: 42, is_bot: true, first_name: "FitBot" }, photo: [{ file_id: "x" }] }));
  const deletedIds = calls.filter(c => c.method === "deleteMessage").map(c => Number(c.payload?.message_id));
  assert.ok(deletedIds.includes(statsMessageId), `stats message (${statsMessageId}) should be deleted, got ${JSON.stringify(deletedIds)}`);
});
