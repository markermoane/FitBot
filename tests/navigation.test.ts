import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "fitbot-nav-"));
Object.assign(process.env, {
  FIT_BOT_TOKEN: "123456:TEST_TOKEN_TEST_TOKEN_TEST",
  ALLOWED_USER_ID: "1",
  GEMINI_API_KEY: "test-gemini-key",
  DATABASE_URL: `file:${join(dir, "test.db").replace(/\\/g, "/")}`,
  DATABASE_AUTH_TOKEN: "",
  BOT_TZ_OFFSET_MIN: "240"
});

const { bot } = await import("../src/bot.js");
const { db, initDb, addFoodEntries, upsertProfileCommand } = await import("../src/db.js");

type Call = { method: string; payload: any };
let calls: Call[] = [];
bot.botInfo = { id: 42, is_bot: true, first_name: "FitBot", username: "fitbot_test_bot", can_join_groups: false, can_read_all_group_messages: false, supports_inline_queries: false, can_connect_to_business: false, has_main_web_app: false } as any;

await initDb();
await upsertProfileCommand("7", { name:"Иван", age:25, weightKg:80, heightCm:180, goal:"recomp", activity:"moderate", targetKcal:2800, targetProtein:180, targetFat:80, targetCarbs:320, programName:"PPL 4 дня", baseWeights:"жим 80 присед 100 тяга 120" } as any);
bot.api.config.use(async (_prev, method, payload) => {
  calls.push({ method, payload });
  const result = (method === "sendMessage" || method === "sendPhoto")
    ? { message_id: calls.length, date: 0, chat: { id: 7, type: "private" }, text: (payload as any).text, caption: (payload as any).caption, photo: [{ file_id: "x" }] }
    : (method === "editMessageText" || method === "editMessageCaption" || method === "editMessageMedia")
      ? { message_id: 99, date: 0, chat: { id: 7, type: "private" }, text: (payload as any).text, caption: (payload as any).caption, photo: [{ file_id: "x" }] }
      : true;
  return { ok: true, result } as any;
});

let updateId = 100;
const USER = { id: 7, is_bot: false, first_name: "Иван" };
async function send(text: string) {
  calls = [];
  const entities = text.startsWith("/") ? [{ type: "bot_command", offset: 0, length: text.split(/\s/)[0].length }] : undefined;
  await bot.handleUpdate({ update_id: updateId++, message: { message_id: updateId, date: Math.floor(Date.now() / 1000), chat: { id: 7, type: "private", first_name: "Test" }, from: USER, text, entities } } as any);
  return calls
    .filter(c => ["sendMessage","sendPhoto","editMessageMedia","editMessageCaption","editMessageText"].includes(c.method))
    .map(c => ({ ...c.payload, text: c.payload?.text ?? c.payload?.caption ?? c.payload?.media?.caption ?? "" }));
}
async function click(data: string, messageText = "old") {
  calls = [];
  await bot.handleUpdate({ update_id: updateId++, callback_query: { id: `cb_${updateId}`, from: USER, chat_instance: "x", data, message: { message_id: 99, date: 0, chat: { id: 7, type: "private" }, from: { id: 42, is_bot: true, first_name: "FitBot" }, text: messageText } } } as any);
  return calls;
}

test.before(async () => { await initDb(); });
test.after(() => { db.close(); try { rmSync(dir, { recursive: true, force: true }); } catch {} });

test("/start shows main screen with one main menu button", async () => {
  await send("/start");
  const photo = calls.find(c => c.method === "sendPhoto")?.payload;
  assert.ok(photo);
  const text = photo.caption || photo.text || "";
  assert.match(text, /Выбери действие/);
  const kb = photo.reply_markup.inline_keyboard.flat().map((b: any) => b.text);
  assert.ok(kb.includes("📋 Команды и управление"));
  assert.ok(kb.includes("📊 Сегодня"));
  assert.ok(kb.includes("📈 Прогресс"));
});

test("menu callback shows command grid with back button", async () => {
  const out = await click("nav:menu");
  const edit = out.find(c => ["editMessageText","editMessageMedia","editMessageCaption","sendPhoto","sendMessage"].includes(c.method))?.payload;
  assert.ok(edit);
  const rows = (edit.reply_markup?.inline_keyboard ?? []).map((r: any[]) => r.map((b: any) => b.text));
  assert.deepEqual(rows[0], ["📖 Как пользоваться"]);
  assert.deepEqual(rows[1], ["👤 Профиль", "📊 Сегодня"]);
  assert.deepEqual(rows[2], ["🏋️ План тренировок", "🥗 План питания"]);
  assert.deepEqual(rows[3], ["🗑 Удалить еду", "📈 Прогресс"]);
  assert.deepEqual(rows[4], ["🔔 Пинги", "💎 Подписка"]);
  assert.deepEqual(rows[5], ["🧹 Очистить", "🆘 Поддержка"]);
  assert.deepEqual(rows[6], ["🏠 Главное меню"]);
});

test("command hint shows copyable template and back", async () => {
  const out = await click("cmd:profile");
  const edit = out.find(c => ["editMessageText","editMessageMedia","editMessageCaption","sendPhoto","sendMessage"].includes(c.method))?.payload;
  const caption = edit?.caption || edit?.text || "";
  assert.match(caption, /Профиль|Имя/i);
  assert.match(caption, /<code>Имя:/);
  const rows = (edit.reply_markup?.inline_keyboard ?? []).map((r: any[]) => r.map((b: any) => b.text));
  assert.ok(rows.flat().some((t: string) => t.includes("Назад") || t.includes("Меню") || t.includes("Главное меню")));
});

test("internal screens have home button, main screen does not", async () => {
  // main
  await send("/start");
  const main = calls.find(c => c.method === "sendPhoto")?.payload;
  const mainBtns = (main?.reply_markup?.inline_keyboard ?? []).flat().map((b: any) => b.text);
  assert.ok(mainBtns.length > 0);
  assert.ok(!mainBtns.includes("🏠 Главное меню"));

  // menu
  await click("nav:menu");
  const menu = [...calls].reverse().find(c => ["editMessageMedia","sendPhoto","editMessageText","sendMessage"].includes(c.method) && c.payload?.reply_markup)?.payload;
  const menuBtns = (menu?.reply_markup?.inline_keyboard ?? []).flat().map((b: any) => b.text);
  assert.ok(menuBtns.includes("🏠 Главное меню"));

  // today
  await click("nav:today");
  const today = [...calls].reverse().find(c => ["editMessageMedia","sendPhoto","editMessageText","sendMessage"].includes(c.method) && c.payload?.reply_markup)?.payload;
  const todayBtns = (today?.reply_markup?.inline_keyboard ?? []).flat().map((b: any) => b.text);
  assert.ok(todayBtns.includes("🏠 Главное меню"));

  // progress
  await click("nav:progress");
  const prog = [...calls].reverse().find(c => ["editMessageMedia","sendPhoto","editMessageText","sendMessage"].includes(c.method) && c.payload?.reply_markup)?.payload;
  const progBtns = (prog?.reply_markup?.inline_keyboard ?? []).flat().map((b: any) => b.text);
  assert.ok(progBtns.includes("🏠 Главное меню"));
});

test("/profile saves data and /del_food removes by name", async () => {
  const saved = await send("/profile Иван - 25 - 80 - 180 - PPL - 2800/180/80/320 - жим 80");
  assert.match(saved[0].text, /Профиль сохранён/);
  await addFoodEntries("7", [{ description: "банан", grams: 120, kcal: 100, protein: 1, fat: 0, carbs: 24 }], new Date().toISOString());
  await addFoodEntries("7", [{ description: "йогурт", grams: 200, kcal: 120, protein: 10, fat: 3, carbs: 12 }], new Date().toISOString());
  const del = await send("/del_food банан");
  assert.match(del[0].text, /Удалено: банан/);
  const rows = await db.execute({ sql: "SELECT description FROM food_entries WHERE user_id='7' ORDER BY id" });
  assert.deepEqual(rows.rows.map((r: any) => r.description), ["йогурт"]);
});

test("/del_food without arg shows inline delete buttons", async () => {
  const out = await send("/del_food");
  assert.match(out[0].text, /Удаление еды за сегодня/);
  const kb = out[0].reply_markup.inline_keyboard.flat().map((b: any) => b.text);
  assert.ok(kb.some((t: string) => t.includes("йогурт")));
  assert.ok(kb.includes("⬅️ Меню") || kb.includes("↩️ Назад"));
});

test("photo-screen transitions edit in place (no delete+sendPhoto)", async () => {
  // start from a photo screen
  calls = [];
  await bot.handleUpdate({ update_id: updateId++, message: { message_id: updateId, date: Math.floor(Date.now() / 1000), chat: { id: 7, type: "private", first_name: "Test" }, from: USER, text: "/start", entities: [{ type: "bot_command", offset: 0, length: 6 }] } } as any);

  const photoMsg = { message_id: 500, date: 0, chat: { id: 7, type: "private" }, from: { id: 42, is_bot: true, first_name: "FitBot" }, photo: [{ file_id: "main_photo" }] };
  async function clickPhoto(data: string) {
    calls = [];
    await bot.handleUpdate({ update_id: updateId++, callback_query: { id: `cb_${updateId}`, from: USER, chat_instance: "x", data, message: photoMsg } } as any);
    return calls;
  }

  for (const step of ["nav:menu", "nav:today", "nav:progress", "nav:home"]) {
    const out = await clickPhoto(step);
    const methods = out.map(c => c.method);
    assert.ok(methods.includes("editMessageMedia"), `${step} should use editMessageMedia, got ${JSON.stringify(methods)}`);
    assert.ok(!methods.includes("sendPhoto"), `${step} should not sendPhoto when editing photo screen, got ${JSON.stringify(methods)}`);
    const deletedIds = out.filter(c => c.method === "deleteMessage").map(c => c.payload?.message_id);
    assert.ok(!deletedIds.includes(500), `${step} should not delete current photo screen, deleted ${JSON.stringify(deletedIds)}`);
  }
});
