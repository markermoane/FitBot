import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "fitbot-test-"));
Object.assign(process.env, {
  FIT_BOT_TOKEN: "123456:TEST_TOKEN_TEST_TOKEN_TEST",
  ALLOWED_USER_ID: "1",
  GEMINI_API_KEY: "test-gemini-key",
  DATABASE_URL: `file:${join(dir, "test.db").replace(/\\/g, "/")}`,
  DATABASE_AUTH_TOKEN: "",
  BOT_TZ_OFFSET_MIN: "240"
});

const { bot } = await import("../src/bot.js");
const { db, initDb } = await import("../src/db.js");

type Call = { method: string; payload: any };
let calls: Call[] = [];
bot.botInfo = {
  id: 42, is_bot: true, first_name: "FitBot", username: "fitbot_test_bot",
  can_join_groups: false, can_read_all_group_messages: false, supports_inline_queries: false,
  can_connect_to_business: false, has_main_web_app: false
} as any;
bot.api.config.use(async (_prev, method, payload) => {
  calls.push({ method, payload });
  const p = payload as any;
  const result = (method === "sendMessage" || method === "sendPhoto")
    ? { message_id: calls.length, date: 0, chat: { id: 7, type: "private" }, text: p.text, caption: p.caption, photo: p.photo ? [{ file_id: "x" }] : undefined }
    : (method === "editMessageMedia" || method === "editMessageCaption" || method === "editMessageText")
      ? { message_id: 99, date: 0, chat: { id: 7, type: "private" }, text: p.text, caption: p.caption ?? p?.media?.caption, photo: [{ file_id: "x" }] }
      : true;
  return { ok: true, result } as any;
});

let updateId = 1;
const USER = { id: 7, is_bot: false, first_name: "Иван" };
async function send(text: string) {
  calls = [];
  const entities = text.startsWith("/") ? [{ type: "bot_command", offset: 0, length: text.split(/\s/)[0].length }] : undefined;
  await bot.handleUpdate({
    update_id: updateId++,
    message: { message_id: updateId, date: Math.floor(Date.now() / 1000), chat: { id: 7, type: "private", first_name: "Test" }, from: USER, text, entities }
  } as any);
  return calls
    .filter(c => ["sendMessage","sendPhoto","editMessageMedia","editMessageCaption","editMessageText"].includes(c.method))
    .map(c => ({ ...c.payload, text: c.payload?.text ?? c.payload?.caption ?? c.payload?.media?.caption ?? "" }));
}

test.before(async () => {
  await initDb();
});

test.after(() => {
  db.close();
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* Windows may still hold the file */ }
});

test("/profile saves profile via new format", async () => {
  const out = await send("/profile Иван - 25 - 80 - 180 - PPL - 2800/180/80/320 - жим 80");
  assert.equal(out.length, 1);
  assert.match(out[0].text, /Профиль сохранён/);
  assert.match(out[0].text, /2800/);
  const row = await db.execute({ sql: "SELECT name, program_name, base_weights, target_kcal FROM profiles WHERE user_id='7'" });
  assert.equal((row.rows[0] as any).name, "Иван");
  assert.equal((row.rows[0] as any).program_name, "PPL");
  assert.equal((row.rows[0] as any).base_weights, "жим 80");
  assert.equal(Number((row.rows[0] as any).target_kcal), 2800);
});

test("multi-line gym message logs every exercise in order", async () => {
  const out = await send("жим 105 на 6\nтяга верхнего блока 80 на 6\nжим в хамере 160 на 6");
  assert.equal(out.length, 1);
  const { text } = out[0];
  assert.match(text, /жим/);
  assert.match(text, /105/);
  assert.match(text, /Цель на следующую тренировку|Следующая цель/i);
  const rows = await db.execute({ sql: "SELECT exercise,weight_kg,reps_text,tonnage FROM workout_logs WHERE user_id='7' ORDER BY id" });
  assert.deepEqual(rows.rows.map((r: any) => [r.exercise, Number(r.weight_kg), r.reps_text, Number(r.tonnage)]), [
    ["жим", 105, "6", 630],
    ["тяга верхнего блока", 80, "6", 480],
    ["жим в хамере", 160, "6", 960]
  ]);
});

test("second session shows delta to the previous one", async () => {
  const out = await send("жим 105 на 7\nтяга верхнего блока 80 6х3");
  assert.match(out[0].text, /\+105/);
  const last = await db.execute({ sql: "SELECT reps_text FROM workout_logs WHERE user_id='7' ORDER BY id DESC LIMIT 1" });
  assert.equal((last.rows[0] as any).reps_text, "6,6,6");
});
