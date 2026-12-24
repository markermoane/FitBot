import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "fitbot-aicoach-"));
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

const { bot } = await import("../src/bot.js");
const { initDb, upsertProfileCommand } = await import("../src/db.js");
await initDb();

type Call = { method: string; payload: any };
let calls: Call[] = [];
bot.botInfo = { id: 42, is_bot: true, first_name: "FitBot", username: "fitbot_test_bot", can_join_groups: false, can_read_all_group_messages: false, supports_inline_queries: false, can_connect_to_business: false, has_main_web_app: false } as any;
bot.api.config.use(async (_prev: any, method: string, payload: any) => {
  calls.push({ method, payload });
  const result = (method === "sendMessage" || method === "sendPhoto")
    ? { message_id: calls.length + 100, date: 0, chat: { id: payload.chat_id ?? 7, type: "private" }, text: payload.text, caption: payload.caption, photo: payload.photo ? [{ file_id: "cached_file_id_1" }] : undefined }
    : (method === "editMessageText" || method === "editMessageCaption" || method === "editMessageMedia")
      ? { message_id: payload.message_id ?? 99, date: 0, chat: { id: payload.chat_id ?? 7, type: "private" }, text: payload.text, caption: payload.caption, photo: [{ file_id: "cached_file_id_1" }] }
      : true;
  return { ok: true, result } as any;
});

await upsertProfileCommand("7", { name: "Тест", age: 30, weightKg: 80, heightCm: 180, goal: "maintain", activity: "moderate", targetKcal: 2500, targetProtein: 160, targetFat: 80, targetCarbs: 280, programName: null, baseWeights: null } as any);

let updateId = 5000;
const USER = { id: 7, is_bot: false, first_name: "Test", username: "u7" };

async function send(text: string) {
  calls = [];
  const entities = text.startsWith("/") ? [{ type: "bot_command", offset: 0, length: text.split(/\s/)[0].length }] : undefined;
  await bot.handleUpdate({ update_id: updateId++, message: { message_id: updateId, date: Math.floor(Date.now() / 1000), chat: { id: 7, type: "private" }, from: USER, text, entities } } as any);
  return calls;
}
async function click(data: string, message?: any) {
  calls = [];
  const msg = message ?? { message_id: 900, date: 0, chat: { id: 7, type: "private" }, from: { id: 42, is_bot: true, first_name: "FitBot" }, photo: [{ file_id: "x" }] };
  await bot.handleUpdate({ update_id: updateId++, callback_query: { id: String(updateId), from: USER, chat_instance: "x", data, message: msg } } as any);
  return calls;
}

function allTexts() {
  return calls.map(c => String(c.payload?.text || c.payload?.caption || c.payload?.media?.caption || "")).join("\n");
}
function allButtons() {
  return calls.flatMap(c => (c.payload?.reply_markup?.inline_keyboard ?? []).flat().map((b: any) => String(b.text || "")));
}

test("main screen has AI coach button", async () => {
  await send("/start");
  const buttons = allButtons();
  assert.ok(buttons.some(t => t.includes("ИИ-тренер")), `buttons: ${JSON.stringify(buttons)}`);
});

test("text question outside ai_chat does not call Gemini and suggests AI coach tab", async () => {
  await click("nav:home");
  const fetchCalls: string[] = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (input: any, init?: any) => {
    fetchCalls.push(String(input));
    return origFetch(input, init);
  }) as any;
  try {
    await send("как лучше спать чтобы похудеть?");
    const texts = allTexts();
    assert.match(texts, /Для вопросов и консультаций перейди во вкладку «🧠 ИИ-тренер»/);
    const buttons = allButtons();
    assert.ok(buttons.some(t => t.includes("ИИ-тренер")));
    const geminiCalls = fetchCalls.filter(u => u.includes("generativelanguage.googleapis.com"));
    assert.equal(geminiCalls.length, 0, `Gemini should not be called, got ${geminiCalls.length}`);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test("ai_chat mode sends fitness question to Gemini and rejects offtopic", async () => {
  await click("nav:ai_chat");
  const afterOpen = allButtons();
  assert.ok(afterOpen.some(t => t.includes("Главное меню")));

  const origFetch = globalThis.fetch;
  const seen: any[] = [];
  globalThis.fetch = (async (input: any, init?: any) => {
    const url = String(input);
    if (url.includes("generativelanguage.googleapis.com")) {
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      seen.push(body);
      const prompt = JSON.stringify(body);
      const isOfftopic = /напиши код на python/i.test(prompt);
      const answer = isOfftopic
        ? "⛔ Я отвечаю только на вопросы по фитнесу, тренировкам и питанию. Задай вопрос по теме спорта или рациона."
        : "Для набора массы держи небольшой профицит и прогрессию в базовых упражнениях.";
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: answer }] } }] }), { status: 200, headers: { "content-type": "application/json" } });
    }
    return origFetch(input, init);
  }) as any;
  try {
    await send("как набрать массу?");
    const t1 = allTexts();
    assert.match(t1, /профицит|прогрес/i);
    assert.ok(seen.length >= 1, "Gemini should be called for fitness question");

    await send("напиши код на python");
    const t2 = allTexts();
    assert.match(t2, /⛔ Я отвечаю только на вопросы по фитнесу/);
  } finally {
    globalThis.fetch = origFetch;
  }
});


test("nav:guide opens how-to guide card with menu buttons", async () => {
  const out = await click("nav:guide");
  const texts = out.map(c => String(c.payload?.text || c.payload?.caption || c.payload?.media?.caption || "")).join("\n");
  assert.match(texts, /\u041a\u0430\u043a \u043f\u043e\u043b\u044c\u0437\u043e\u0432\u0430\u0442\u044c\u0441\u044f FitBot/);
  assert.match(texts, /\u0417\u0430\u043f\u0438\u0441\u044c \u0435\u0434\u044b/);
  assert.match(texts, /\u0417\u0430\u043a\u0440\u044b\u0442\u044c \u0434\u0435\u043d\u044c/);
  const buttons = out.flatMap(c => (c.payload?.reply_markup?.inline_keyboard ?? []).flat().map((b: any) => String(b.text || "")));
  assert.ok(buttons.some(t => t.includes("\u0413\u043b\u0430\u0432\u043d\u043e\u0435 \u043c\u0435\u043d\u044e")));
  assert.ok(buttons.some(t => t.includes("\u041a\u043e\u043c\u0430\u043d\u0434\u044b")));
  assert.ok(out.some(c => c.method === "sendPhoto" || c.method === "editMessageMedia"));
});

test("ai_chat daily limit is 2/2 for trial user and not applied to PRO", async () => {
  const { activateTrial, extendSubscription, upsertProfileCommand } = await import("../src/db.js");

  // Trial user (not admin)
  await upsertProfileCommand("55", { name: "Trial", age: 25, weightKg: 70, heightCm: 175, goal: "maintain", activity: "moderate", targetKcal: 2200, targetProtein: 140, targetFat: 70, targetCarbs: 250, programName: null, baseWeights: null } as any);
  await activateTrial("55");

  const origFetch = globalThis.fetch;
  let geminiCalls = 0;
  globalThis.fetch = (async (input: any, init?: any) => {
    const url = String(input);
    if (url.includes("generativelanguage.googleapis.com")) {
      geminiCalls++;
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "\u041e\u0442\u0432\u0435\u0442 \u0442\u0440\u0435\u043d\u0435\u0440\u0430: \u0434\u0435\u043b\u0430\u0439 \u0431\u0430\u0437\u0443 \u0438 \u0441\u043b\u0435\u0434\u0438 \u0437\u0430 \u0442\u0435\u0445\u043d\u0438\u043a\u043e\u0439." }] } }] }), { status: 200, headers: { "content-type": "application/json" } });
    }
    return origFetch(input, init);
  }) as any;

  try {
    // enter ai_chat as trial user
    calls = [];
    await bot.handleUpdate({ update_id: updateId++, callback_query: { id: String(updateId), from: { id: 55, is_bot: false, first_name: "Trial" }, chat_instance: "x", data: "nav:ai_chat", message: { message_id: 900, date: 0, chat: { id: 55, type: "private" }, from: { id: 42, is_bot: true, first_name: "FitBot" }, photo: [{ file_id: "x" }] } } } as any);
    const openText = calls.map(c => String(c.payload?.text || c.payload?.caption || c.payload?.media?.caption || "")).join("\n");
    assert.match(openText, /\u043e\u0441\u0442\u0430\u043b\u043e\u0441\u044c 2 \u0438\u0437 2/);

    // question 1
    calls = [];
    await bot.handleUpdate({ update_id: updateId++, message: { message_id: updateId, date: Math.floor(Date.now()/1000), chat: { id: 55, type: "private" }, from: { id: 55, is_bot: false, first_name: "Trial" }, text: "\u041a\u0430\u043a \u0434\u0435\u043b\u0430\u0442\u044c \u0436\u0438\u043c?" } } as any);
    // question 2
    calls = [];
    await bot.handleUpdate({ update_id: updateId++, message: { message_id: updateId, date: Math.floor(Date.now()/1000), chat: { id: 55, type: "private" }, from: { id: 55, is_bot: false, first_name: "Trial" }, text: "\u0421\u043a\u043e\u043b\u044c\u043a\u043e \u0431\u0435\u043b\u043a\u0430 \u043d\u0443\u0436\u043d\u043e?" } } as any);
    // question 3 -> should be blocked
    calls = [];
    await bot.handleUpdate({ update_id: updateId++, message: { message_id: updateId, date: Math.floor(Date.now()/1000), chat: { id: 55, type: "private" }, from: { id: 55, is_bot: false, first_name: "Trial" }, text: "\u0410 \u043a\u0430\u043a \u0441 \u043a\u0430\u0440\u0434\u0438\u043e?" } } as any);
    const blockedText = calls.map(c => String(c.payload?.text || c.payload?.caption || c.payload?.media?.caption || "")).join("\n");
    assert.match(blockedText, /2 \u0438\u0437 2/);
    assert.match(blockedText, /\u0414\u043d\u0435\u0432\u043d\u043e\u0439 \u043b\u0438\u043c\u0438\u0442/);
    const blockedButtons = calls.flatMap(c => (c.payload?.reply_markup?.inline_keyboard ?? []).flat().map((b: any) => String(b.text || "")));
    assert.ok(blockedButtons.some(t => t.includes("\u041f\u043e\u0434\u043f\u0438\u0441\u043a\u0430 PRO")));
    assert.equal(geminiCalls, 2, `trial user should get only 2 coach answers, got ${geminiCalls}`);

    // PRO user: no 2/2 limit
    await upsertProfileCommand("56", { name: "Pro", age: 25, weightKg: 70, heightCm: 175, goal: "maintain", activity: "moderate", targetKcal: 2200, targetProtein: 140, targetFat: 70, targetCarbs: 250, programName: null, baseWeights: null } as any);
    await extendSubscription("56", 30, { provider: "manual", amount: 0, currency: "RUB", payload: "test" } as any);
    calls = [];
    await bot.handleUpdate({ update_id: updateId++, callback_query: { id: String(updateId), from: { id: 56, is_bot: false, first_name: "Pro" }, chat_instance: "x", data: "nav:ai_chat", message: { message_id: 901, date: 0, chat: { id: 56, type: "private" }, from: { id: 42, is_bot: true, first_name: "FitBot" }, photo: [{ file_id: "x" }] } } } as any);
    const proOpen = calls.map(c => String(c.payload?.text || c.payload?.caption || c.payload?.media?.caption || "")).join("\n");
    assert.match(proOpen, /PRO/);
    assert.doesNotMatch(proOpen, /\u043e\u0441\u0442\u0430\u043b\u043e\u0441\u044c 2 \u0438\u0437 2/);

    const before = geminiCalls;
    for (let i = 0; i < 3; i++) {
      calls = [];
      await bot.handleUpdate({ update_id: updateId++, message: { message_id: updateId, date: Math.floor(Date.now()/1000), chat: { id: 56, type: "private" }, from: { id: 56, is_bot: false, first_name: "Pro" }, text: `\u0412\u043e\u043f\u0440\u043e\u0441 ${i+1} \u043f\u0440\u043e \u0442\u0440\u0435\u043d\u0438\u0440\u043e\u0432\u043a\u0443` } } as any);
    }
    assert.equal(geminiCalls, before + 3, "PRO user should not be blocked by 2/day coach limit");
  } finally {
    globalThis.fetch = origFetch;
  }
});
