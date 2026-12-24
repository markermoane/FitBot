// Integration tests for food clarification/delete callbacks.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "fitbot-food-cb-"));
Object.assign(process.env, {
  FIT_BOT_TOKEN: "123456:TEST_TOKEN_TEST_TOKEN_TEST",
  ALLOWED_USER_ID: "1",
  GEMINI_API_KEY: "test-gemini-key",
  DATABASE_URL: `file:${join(dir, "test.db").replace(/\\/g, "/")}`,
  DATABASE_AUTH_TOKEN: "",
  BOT_TZ_OFFSET_MIN: "240"
});

const { bot } = await import("../src/bot.js");
const { db, initDb, savePendingFoodRequest, addFoodEntries, getFoodEntriesByDate } = await import("../src/db.js");

type Call = { method: string; payload: any };
let calls: Call[] = [];
bot.botInfo = {
  id: 42, is_bot: true, first_name: "FitBot", username: "fitbot_test_bot",
  can_join_groups: false, can_read_all_group_messages: false, supports_inline_queries: false,
  can_connect_to_business: false, has_main_web_app: false
} as any;
bot.api.config.use(async (_prev, method, payload) => {
  calls.push({ method, payload });
  const result = (method === "sendMessage" || method === "sendPhoto")
    ? { message_id: calls.length, date: 0, chat: { id: 7, type: "private" }, text: (payload as any).text, caption: (payload as any).caption, photo: [{ file_id: "x" }] }
    : (method === "editMessageText" || method === "editMessageCaption" || method === "editMessageMedia")
      ? { message_id: (payload as any).message_id ?? 99, date: 0, chat: { id: 7, type: "private" }, text: (payload as any).text, caption: (payload as any).caption, photo: [{ file_id: "x" }], media: (payload as any).media }
      : true;
  return { ok: true, result } as any;
});

let updateId = 100;
const USER = { id: 7, is_bot: false, first_name: "Иван" };
const OTHER_USER = { id: 99, is_bot: false, first_name: "Другой" };

async function press(data: string, from = USER) {
  calls = [];
  await bot.handleUpdate({
    update_id: updateId++,
    callback_query: {
      id: `cb_${updateId}`,
      from,
      chat_instance: "test",
      data,
      message: {
        message_id: 55,
        date: Math.floor(Date.now() / 1000),
        chat: { id: Number(from.id), type: "private", first_name: from.first_name },
        from: { id: 42, is_bot: true, first_name: "FitBot" },
        text: "предыдущее сообщение"
      }
    }
  } as any);
  return {
    answers: calls.filter(c => c.method === "answerCallbackQuery").map(c => c.payload),
    edits: calls.filter(c => ["editMessageText", "editMessageMedia", "editMessageCaption"].includes(c.method)).map(c => c.payload),
    sends: calls.filter(c => ["sendMessage", "sendPhoto"].includes(c.method)).map(c => c.payload)
  };
}

const today = () => {
  const d = new Date(Date.now() + 240 * 60000); // BOT_TZ_OFFSET_MIN=240
  return d.toISOString().slice(0, 10);
};

test.before(async () => {
  await initDb();
  await db.execute({
    sql: "INSERT OR REPLACE INTO profiles(user_id,sex,age,height_cm,weight_kg,goal,activity,updated_at) VALUES(?,?,?,?,?,?,?,?)",
    args: ["7", "male", 25, 180, 80, "recomp", "moderate", new Date().toISOString()]
  });
});

test.after(() => {
  db.close();
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* Windows may still hold the file */ }
});

test("food_opt saves selected option, deletes pending, updates message with delete button", async () => {
  const pendingId = await savePendingFoodRequest("7", {
    date: today(),
    clarification_text: "Уточни вариант",
    options: [
      { name: "Молочный суп", weight_g: 300, kcal: 120, p: 10, f: 4, c: 8 },
      { name: "Борщ", weight_g: 300, kcal: 150, p: 6, f: 5, c: 18 }
    ]
  });

  const out = await press(`food_opt:${pendingId}:1`);
  assert.equal(out.answers.length, 1);

  const pending = await db.execute({ sql: "SELECT id FROM pending_food_requests WHERE id=?", args: [pendingId] });
  assert.equal(pending.rows.length, 0);

  const items = await getFoodEntriesByDate("7", today(), 240);
  const borsh = items.find(i => i.description === "Борщ");
  assert.ok(borsh, "selected option should be saved");
  assert.equal(Math.round(Number(borsh!.kcal)), 150);
  assert.equal(Number(borsh!.grams), 300);

  const edited = out.edits.at(-1) ?? out.sends.at(-1);
  assert.ok(edited, "should update message");
  const text = String(edited.caption || edited.text || edited.media?.caption || "");
  assert.match(text, /Борщ|Записано/);
  const keyboard = JSON.stringify(edited.reply_markup ?? {});
  assert.match(keyboard, /food_del:/);
});

test("food_edit deletes pending and asks to retype name and weight", async () => {
  const pendingId = await savePendingFoodRequest("7", {
    date: today(),
    clarification_text: "Уточни",
    options: [{ name: "Суп", weight_g: 200, kcal: 10, p: 1, f: 0, c: 2 }]
  });

  const out = await press(`food_edit:${pendingId}`);
  assert.equal(out.answers[0]?.text, "✏️ Ввести точнее");

  const pending = await db.execute({ sql: "SELECT id FROM pending_food_requests WHERE id=?", args: [pendingId] });
  assert.equal(pending.rows.length, 0);

  const msg = out.sends.at(-1);
  assert.ok(msg);
  assert.match(String(msg.text || msg.caption || ""), /название и вес/i);
});

test("food_del deletes entry, recalculates day stats, updates message with confirmation", async () => {
  // clean today's entries for deterministic check
  const existing = await getFoodEntriesByDate("7", today(), 240);
  for (const r of existing) { if (r.id) await db.execute({ sql: "DELETE FROM food_entries WHERE id=?", args: [r.id] }); }
  await addFoodEntries("7", [
    { description: "творог", grams: 200, kcal: 220, protein: 34, fat: 6, carbs: 8 },
    { description: "банан", grams: 120, kcal: 100, protein: 1, fat: 0, carbs: 24 }
  ], new Date().toISOString());
  const rows = await getFoodEntriesByDate("7", today(), 240);
  const toDelete = rows.find(r => r.description === "творог");
  assert.ok(toDelete?.id);

  const out = await press(`food_del:${toDelete!.id}`);
  assert.equal(out.answers[0]?.text, "Удалено");

  const remaining = await getFoodEntriesByDate("7", today(), 240);
  assert.deepEqual(remaining.map(r => r.description), ["банан"]);

  const edited = out.edits.at(-1) ?? out.sends.at(-1);
  assert.ok(edited);
  const text = String(edited.caption || edited.text || edited.media?.caption || "");
  assert.match(text, /Удалено|пересчитана/);
  assert.match(text, /карточке|Итог/);
});

test("repeated/foreign pending or food id is handled gracefully", async () => {
  const missing = await press("food_opt:999999:0");
  // answerCallbackQuery is called first (perf); missing case reports via message
  assert.ok(missing.answers.length >= 1);
  assert.equal(missing.edits.length, 0);
  const missingMsg = missing.sends.at(-1);
  assert.match(String(missingMsg?.text || missingMsg?.caption || ""), /уже обработан|не найден/i);

  const foreign = await press("food_del:999999");
  assert.ok(foreign.answers.length >= 1);
  const foreignMsg = foreign.sends.at(-1);
  assert.match(String(foreignMsg?.text || foreignMsg?.caption || ""), /не найдена/i);

  const pendingId = await savePendingFoodRequest("7", {
    date: today(),
    clarification_text: "Уточни",
    options: [{ name: "Суп", weight_g: 200, kcal: 10, p: 1, f: 0, c: 2 }]
  });
  const other = await press(`food_opt:${pendingId}:0`, OTHER_USER);
  assert.ok(other.answers.length >= 1);
  const otherMsg = other.sends.at(-1);
  assert.match(String(otherMsg?.text || otherMsg?.caption || ""), /уже обработан|не найден/i);
  const stillThere = await db.execute({ sql: "SELECT id FROM pending_food_requests WHERE id=?", args: [pendingId] });
  assert.equal(stillThere.rows.length, 1);
});
