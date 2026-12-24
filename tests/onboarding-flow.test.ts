import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "fitbot-onb-"));
Object.assign(process.env, {
  FIT_BOT_TOKEN: "123456:TEST_TOKEN_TEST_TOKEN_TEST",
  ALLOWED_USER_ID: "7", // admin bypasses device verification in onboarding
  GEMINI_API_KEY: "test-gemini-key",
  DATABASE_URL: `file:${join(dir, "test.db").replace(/\\/g, "/")}`,
  DATABASE_AUTH_TOKEN: "",
  BOT_TZ_OFFSET_MIN: "240"
});

const { bot } = await import("../src/bot.js");
const { getProfileRaw, getOnboardingState } = await import("../src/db.js");

type Call = { method: string; payload: any };
let calls: Call[] = [];
bot.botInfo = { id: 42, is_bot: true, first_name: "FitBot", username: "fitbot_test_bot", can_join_groups: false, can_read_all_group_messages: false, supports_inline_queries: false, can_connect_to_business: false, has_main_web_app: false } as any;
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
  await bot.handleUpdate({ update_id: updateId++, message: { message_id: updateId, date: Math.floor(Date.now() / 1000), chat: { id: 7, type: "private", first_name: "Иван" }, from: USER, text, entities } } as any);
  return calls;
}
async function click(data: string, opts?: { photo?: boolean }) {
  calls = [];
  const msg: any = { message_id: 50, date: 0, chat: { id: 7, type: "private" }, from: { id: 42, is_bot: true, first_name: "FitBot" }, text: "old" };
  if (opts?.photo !== false) msg.photo = [{ file_id: "x" }];
  await bot.handleUpdate({ update_id: updateId++, callback_query: { id: String(updateId), from: USER, chat_instance: "x", data, message: msg } } as any);
  return calls;
}

test("onboarding runs 5 steps and saves profile with timezone", async () => {
  await send("/start");
  let last = calls.filter(c => c.method === "sendMessage").at(-1)?.payload?.text || "";
  assert.match(last, /Быстрый старт \(1\/5\)/);
  assert.match(last, /цель/i);

  await click("ob:goal:cut");
  last = calls.filter(c => c.method === "sendMessage").at(-1)?.payload?.text || "";
  assert.match(last, /Быстрый старт \(2\/5\)/);

  await click("ob:sex:male");
  last = calls.filter(c => c.method === "sendMessage").at(-1)?.payload?.text || "";
  assert.match(last, /Быстрый старт \(3\/5\)/);

  await click("ob:activity:medium");
  last = calls.filter(c => c.method === "sendMessage").at(-1)?.payload?.text || "";
  assert.match(last, /Быстрый старт \(4\/5\)/);

  await send("25 180 85");
  last = calls.filter(c => c.method === "sendMessage").at(-1)?.payload?.text || "";
  assert.match(last, /Быстрый старт \(5\/5\)/);

  // real case: timezone step is a TEXT message (no photo) -> pressing tz button must still finish
  await click("ob:tz:Europe/Moscow", { photo: false });
  // finish should show photo main card
  const photo = [...calls].reverse().find(c => (c.method === "sendPhoto" || c.method === "editMessageMedia") && c.payload)?.payload;
  assert.ok(photo);
  const caption = String(photo.caption || photo.media?.caption || "");
  assert.match(caption, /Профиль и норма готовы/);
  assert.match(caption, /Как пользоваться/);

  const p = await getProfileRaw("7");
  assert.ok(p);
  assert.equal(Number(p.age), 25);
  assert.equal(Number(p.height_cm), 180);
  assert.equal(Number(p.weight_kg), 85);
  assert.equal(String(p.sex), "male");
  assert.equal(String(p.timezone), "Europe/Moscow");
  assert.equal(Number(p.target_kcal) > 1000, true);
  const st = await getOnboardingState("7");
  assert.equal(st.step, null);
});

test("onboarding goal step shows 4 clear options and supports maintain", async () => {
  const USER2 = { id: 72, is_bot: false, first_name: "Nina" };
  let uid2 = 5000;
  async function send2(text: string) {
    calls = [];
    const entities = text.startsWith("/") ? [{ type: "bot_command", offset: 0, length: text.split(/\s/)[0].length }] : undefined;
    await bot.handleUpdate({ update_id: uid2++, message: { message_id: uid2, date: Math.floor(Date.now() / 1000), chat: { id: 72, type: "private", first_name: "Nina" }, from: USER2, text, entities } } as any);
    return calls;
  }
  async function click2(data: string, opts?: { photo?: boolean }) {
    calls = [];
    const msg: any = { message_id: 5010, date: 0, chat: { id: 72, type: "private" }, from: { id: 42, is_bot: true, first_name: "FitBot" }, text: "old" };
    if (opts?.photo !== false) msg.photo = [{ file_id: "x" }];
    await bot.handleUpdate({ update_id: uid2++, callback_query: { id: String(uid2), from: USER2, chat_instance: "x", data, message: msg } } as any);
    return calls;
  }

  await send2("/start");
  const msg = calls.filter(c => c.method === "sendMessage").at(-1)?.payload;
  const text = String(msg?.text || "");
  assert.match(text, /Быстрый старт \(1\/5\)/);
  const buttons = (msg?.reply_markup?.inline_keyboard ?? []).flat().map((b: any) => String(b.text));
  assert.ok(buttons.some((t: string) => t.includes("Похудение")));
  assert.ok(buttons.some((t: string) => t.includes("Поддержание формы")));
  assert.ok(buttons.some((t: string) => t.includes("Тонус / Рекомпозиция")));
  assert.ok(buttons.some((t: string) => t.includes("Набор массы")));

  await click2("ob:goal:maintain");
  await click2("ob:sex:female");
  await click2("ob:activity:medium");
  await send2("30 165 60");
  await click2("ob:tz:Europe/Moscow", { photo: false });
  const p = await getProfileRaw("72");
  assert.ok(p);
  assert.equal(String(p.goal), "maintain");
  assert.equal(Number(p.target_kcal) > 1000, true);
});

test("ob:resume returns user to unfinished onboarding step and stuck users are detected", async () => {
  const db = await import("../src/db.js");
  const USER3 = { id: 73, is_bot: false, first_name: "Stuck" };
  let uid3 = 7000;
  await db.ensureOnboardingProfile("73");
  await db.setOnboardingState("73", "activity", { goal: "cut", sex: "male" } as any);
  // make profile look "stuck" (>60 min ago)
  await db.db.execute({ sql: "UPDATE profiles SET updated_at=?, onboarding_nudge_sent=0, trial_until=NULL, subscription_until=NULL WHERE user_id=?", args: [new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(), "73"] });

  const stuck = await db.getStuckOnboardingUsers(60, 7);
  assert.ok(stuck.some((u: any) => u.userId === "73"));

  calls = [];
  const msg: any = { message_id: 7010, date: 0, chat: { id: 73, type: "private" }, from: { id: 42, is_bot: true, first_name: "FitBot" }, text: "old" };
  await bot.handleUpdate({ update_id: uid3++, callback_query: { id: String(uid3), from: USER3, chat_instance: "x", data: "ob:resume", message: msg } } as any);
  const last = calls.filter(c => c.method === "sendMessage").at(-1)?.payload?.text || "";
  assert.match(last, /Быстрый старт \(3\/5\)/);
  assert.match(last, /активност/i);
});
