import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "fitbot-e2e-"));
Object.assign(process.env, {
  FIT_BOT_TOKEN: "123456:TEST_TOKEN_TEST_TOKEN_TEST",
  ALLOWED_USER_ID: "999",
  GEMINI_API_KEY: "test-gemini-key",
  DATABASE_URL: `file:${join(dir, "test.db").replace(/\\/g, "/")}`,
  DATABASE_AUTH_TOKEN: "",
  BOT_TZ_OFFSET_MIN: "240",
  YOOKASSA_PROVIDER_TOKEN: "test:yookassa_token",
  AI_RATE_LIMIT_MS: "0"
});

// ---- Gemini fetch mock ----
const realFetch = globalThis.fetch;
function geminiText(text: string) {
  return { candidates: [{ content: { parts: [{ text }] } }] };
}
globalThis.fetch = async (input: any, init?: any) => {
  const url = String(typeof input === "string" ? input : input?.url || "");
  if (url.includes("generativelanguage.googleapis.com")) {
    const body = JSON.parse(String(init?.body || "{}"));
    const joined = JSON.stringify(body).toLowerCase();
    let text = "Ок.";
    if (joined.includes("is_confident") || joined.includes("разбери еду") || (joined.includes("food") && joined.includes("кбжу"))) {
      // food estimation
      if (joined.includes("суп") && !joined.includes("курица")) {
        text = JSON.stringify({ is_confident:false, clarification_text:"Уточни суп и порцию.", options:[
          {name:"Суп куриный", weight_g:300, kcal:180, p:12, f:6, c:18},
          {name:"Суп овощной", weight_g:300, kcal:120, p:4, f:3, c:20}
        ]});
      } else {
        text = JSON.stringify({ is_confident:true, clarification_text:"", options:[{name:"Курица и рис", weight_g:300, kcal:420, p:35, f:10, c:45}] });
      }
    } else if (joined.includes("weekly progress") || joined.includes("прогресс") || joined.includes("анализ") || joined.includes("цель")) {
      text = JSON.stringify({ reason:"Вес стабилен, держи план.", suggested_kcal:2600 });
    } else if (joined.includes("план питания") || joined.includes("food plan") || joined.includes("рацион")) {
      text = "Завтрак: творог 200г\nОбед: курица 200г + рис 150г\nУжин: рыба 200г";
    } else if ((joined.includes("план трениров") || joined.includes("training plan") || joined.includes("programme") || joined.includes("тренировочн")) && !joined.includes("сколько") && !joined.includes("как ") && !joined.includes("почему")) {
      text = "Понедельник: жим лёжа 4x6-8\nСреда: присед 4x6-8\nПятница: тяга 3x5";
    } else if (joined.includes("coach") || joined.includes("тренер") || joined.includes("вопрос") || joined.includes("белк") || joined.includes("сон") || joined.includes("сколько") || joined.includes("можно")) {
      text = "Держи план: белок в каждом приёме пищи, сон 7-8ч.";
    } else if (joined.includes("extracttext") || joined.includes("распознай текст") || joined.includes("извлеки текст")) {
      text = "План: присед 4x8, жим 4x8";
    } else if (joined.includes("json")) {
      text = JSON.stringify({ is_confident:true, items:[{name:"Блюдо", grams:200, kcal:300, protein:20, fat:10, carbs:30}] });
    }
    return new Response(JSON.stringify(geminiText(text)), { status: 200, headers: { "content-type": "application/json" } });
  }
  return realFetch(input, init);
};

const { bot } = await import("../src/bot.js");
const { db, bindDeviceAndCheckTrial } = await import("../src/db.js");

type Call = { method: string; payload: any };
let calls: Call[] = [];
bot.botInfo = { id: 42, is_bot: true, first_name: "FitBot", username: "fitbot_test_bot", can_join_groups: false, can_read_all_group_messages: false, supports_inline_queries: false, can_connect_to_business: false, has_main_web_app: false } as any;
bot.api.config.use(async (_prev, method, payload) => {
  calls.push({ method, payload });
  const p = payload as any;
  if (method === "sendInvoice") return { ok: true, result: { message_id: 900 + calls.length, date: 0, chat: { id: p.chat_id, type: "private" }, invoice: { title: p.title } } } as any;
  const result = (method === "sendMessage" || method === "sendPhoto")
    ? { message_id: calls.length, date: 0, chat: { id: p.chat_id ?? 7, type: "private" }, text: p.text, caption: p.caption, photo: p.photo ? [{ file_id: "x" }] : undefined }
    : (method === "editMessageText" || method === "editMessageCaption" || method === "editMessageMedia")
      ? { message_id: p.message_id ?? 99, date: 0, chat: { id: p.chat_id ?? 7, type: "private" }, text: p.text, caption: p.caption, photo: [{ file_id: "x" }] }
      : true;
  return { ok: true, result } as any;
});

let updateId = 1000;
const USER = { id: 7, is_bot: false, first_name: "Иван" };
function msg(text: string) {
  const entities = text.startsWith("/") ? [{ type: "bot_command", offset: 0, length: text.split(/\s/)[0].length }] : undefined;
  return { update_id: updateId++, message: { message_id: updateId, date: Math.floor(Date.now() / 1000), chat: { id: 7, type: "private", first_name: "Иван" }, from: USER, text, entities } } as any;
}
function photoMsg(caption = "", fileId = "photo1") {
  return { update_id: updateId++, message: { message_id: updateId, date: Math.floor(Date.now() / 1000), chat: { id: 7, type: "private", first_name: "Иван" }, from: USER, caption, photo: [{ file_id: fileId, file_unique_id: fileId, width: 100, height: 100 }] } } as any;
}
function cb(data: string, message: any = { message_id: 50, date: 0, chat: { id: 7, type: "private" }, from: { id: 42, is_bot: true, first_name: "FitBot" }, text: "old", photo: [{ file_id: "x" }] }) {
  return { update_id: updateId++, callback_query: { id: String(updateId), from: USER, chat_instance: "x", data, message } } as any;
}
async function send(text: string) { calls = []; await bot.handleUpdate(msg(text)); return calls; }
async function click(data: string, message?: any) { calls = []; await bot.handleUpdate(cb(data, message)); return calls; }
async function sendPhoto(caption = "") { calls = []; await bot.handleUpdate(photoMsg(caption)); return calls; }
function lastText() {
  const c = [...calls].reverse().find(x => ["sendMessage","editMessageText","sendPhoto","editMessageMedia","editMessageCaption"].includes(x.method));
  return String(c?.payload?.text || c?.payload?.caption || c?.payload?.media?.caption || "");
}
function allText() { return calls.map(c => String(c.payload?.text || c.payload?.caption || c.payload?.media?.caption || "")).join("\n"); }
function hasMethod(m: string) { return calls.some(c => c.method === m); }
function lastKeyboardTexts() {
  const c = [...calls].reverse().find(x => x.payload?.reply_markup?.inline_keyboard);
  return (c?.payload?.reply_markup?.inline_keyboard ?? []).flat().map((b: any) => b.text);
}

test("E2E: full bot flow", async () => {
  // 1) /start -> onboarding 5 steps
  await send("/start");
  assert.match(lastText(), /Быстрый старт \(1\/5\)/);
  await click("ob:goal:recomp");
  assert.match(lastText(), /Быстрый старт \(2\/5\)/);
  await click("ob:sex:male");
  assert.match(lastText(), /Быстрый старт \(3\/5\)/);
  await click("ob:activity:medium");
  assert.match(lastText(), /Быстрый старт \(4\/5\)/);
  await send("25 180 80");
  assert.match(lastText(), /Быстрый старт \(5\/5\)/);
  // final step from text message (no photo) - realistic
  calls = [];
  await bot.handleUpdate(cb("ob:tz:Europe/Moscow", { message_id: 55, date: 0, chat: { id: 7, type: "private" }, from: { id: 42, is_bot: true, first_name: "FitBot" }, text: "step 5" }));
  assert.match(allText(), /подтвердите устройство|Подтвердить устройство|КБЖУ рассчитаны/i);
  const verifyBtn = ((calls.at(-1)?.payload?.reply_markup?.inline_keyboard ?? []) as any[]).flat().find((b: any) => b.web_app?.url?.includes("/verify.html"));
  assert.ok(verifyBtn, "verify web_app button must be shown after onboarding");

  // simulate successful device verification (same effect as /api/verify-device)
  const bind = await bindDeviceAndCheckTrial("7", "e2e-device-hash-0001");
  assert.equal(bind.isDuplicate, false);

  // 2) /profile hint + multiline form + quick updates
  await send("/profile");
  assert.match(allText(), /Имя:/);
  assert.match(allText(), /КБЖУ: авто/);
  await send(`/profile
Имя: Иван
Возраст: 26
Рост: 181
Вес: 82
Цель: рекомпозиция
Программа: PPL 4 дня
КБЖУ: авто
Веса: жим 80, присед 100`);
  assert.match(allText(), /Профиль сохранён/);

  await send("цель сушка");
  assert.match(allText(), /Профиль обновлён/);
  await send("кбжу авто");
  assert.match(allText(), /Профиль обновлён/);
  await send("программа фулбоди 3 дня");
  assert.match(allText(), /Профиль обновлён/);

  // 3) food: confident
  await click("nav:home");
  await send("курица 200г рис 150г");
  assert.match(allText(), /Ккал|ккал|Записано|Съедено/);

  // ambiguous food -> options
  await send("суп");
  assert.match(allText(), /Уточни|вариант|Выбери/i);
  // pick option 1
  const optCall = calls.find(c => (c.payload?.reply_markup?.inline_keyboard ?? []).flat().some((b:any)=>String(b.callback_data||"").startsWith("food_opt:")));
  assert.ok(optCall);
  const optData = (optCall!.payload.reply_markup.inline_keyboard as any[]).flat().map((b:any)=>b.callback_data).find((d:string)=>String(d).startsWith("food_opt:"));
  await click(String(optData));
  assert.match(allText(), /Ккал|ккал|Записано|Съедено|Удалить/);

  // delete by command
  await send("/del_food курица");
  assert.match(allText(), /Удалено|не найдена/i);

  // create one more and delete by inline button
  await send("йогурт 200г");
  await send("/del_food");
  assert.match(allText(), /Удаление еды|Выбери запись/i);
  const delKb = (calls.find(c => (c.payload?.reply_markup?.inline_keyboard ?? []).flat().some((b:any)=>/^((del_food|food_del):)/.test(String(b.callback_data||""))))?.payload.reply_markup.inline_keyboard as any[]) || [];
  const delData = delKb.flat().map((b:any)=>b.callback_data).find((d:string)=>/^((del_food|food_del):)/.test(String(d||"")));
  assert.ok(delData);
  await click(String(delData));
  assert.match(allText(), /Удалено|Итого за сегодня|не найдена/i);

  // 4) today + close day
  await send("/today");
  assert.match(allText(), /Сегодня|КБЖУ|ккал/i);
  const todayKb = lastKeyboardTexts();
  assert.ok(todayKb.includes("🏠 Главное меню"));

  calls = []; await bot.handleUpdate(cb("day_close", { message_id: 50, date: 0, chat: { id: 7, type: "private" }, from: { id: 42, is_bot: true, first_name: "FitBot" }, text: "old" }));
  assert.match(allText(), /День закрыт|Итог|ккал/i);

  // 5) weight + workout + progress
  await send("вес 81.5 талия 82");
  assert.match(allText(), /Замер|вес|81\.5/i);
  await send("жим 80 8 8 7");
  assert.match(allText(), /Записано|жим/i);
  await send("/progress");
  assert.match(allText(), /Прогресс|Детали/i);
  assert.ok(lastKeyboardTexts().includes("🏠 Главное меню"));

  // 6) plans
  await send("/plan_train");
  assert.match(allText(), /План тренировок|Понедельник|жим/i);
  await send("/plan_food");
  assert.match(allText(), /План питания|Завтрак|ккал|овсян|куриц/i);
  await send("/save_train Пн: жим 4x6");
  assert.match(allText(), /План тренировок сохранён/);
  await send("/save_food Завтрак: творог 200г");
  assert.match(allText(), /План питания сохранён/);

  // 7) pings and clear
    await send("/pings");
  assert.ok(hasMethod("sendPhoto") || hasMethod("editMessageMedia") || /pings|статус|пинк/i.test(allText().toLowerCase()));
    await click("pings:toggle");
  assert.ok(hasMethod("sendPhoto") || hasMethod("editMessageMedia") || hasMethod("editMessageCaption") || /пинг|статус|вкл|выкл/i.test(allText().toLowerCase()));
  await send("/clear");
  assert.ok(hasMethod("deleteMessage") || hasMethod("sendPhoto"));

    // 8) billing: free-form question outside AI coach tab is blocked (no Gemini), suggests AI coach tab
  // make user fresh-like billing state by direct DB manipulation: keep profile but reset sub/trial
  await db.execute({ sql: "UPDATE profiles SET subscription_until=NULL, trial_until=?, trial_used=15, daily_ai_date=NULL, daily_ai_count=0 WHERE user_id=?", args: [new Date(Date.now()+86400000).toISOString(), "7"] });
  await send("Что посоветовать по еде?");
  assert.match(allText(), /Для вопросов и консультаций перейди во вкладку «🧠 ИИ-тренер»/);
  assert.ok(lastKeyboardTexts().some((t: string) => t.includes("ИИ-тренер")));

await send("/sub");
  assert.match(allText(), /Подписка|PRO/i);
  const subKb = lastKeyboardTexts();
  assert.ok(subKb.includes("⭐ Оплатить 250 Stars (30 дн.)"));

  await click("pay:stars");
  assert.ok(hasMethod("sendInvoice"));
  const inv = calls.find(c => c.method === "sendInvoice");
  assert.ok(inv?.payload);

  // pre_checkout + successful_payment
  calls = [];
  await bot.handleUpdate({ update_id: updateId++, pre_checkout_query: { id: "pcq1", from: USER, currency: "XTR", total_amount: 250, invoice_payload: "sub:7:30:stars" } } as any);
  assert.ok(calls.some(c => c.method === "answerPreCheckoutQuery" && c.payload.ok === true));

  calls = [];
  await bot.handleUpdate({ update_id: updateId++, message: { message_id: updateId, date: 0, chat: { id: 7, type: "private" }, from: USER, successful_payment: { currency: "XTR", total_amount: 250, invoice_payload: "sub:7:30:stars", telegram_payment_charge_id: "t1", provider_payment_charge_id: "p1" } } } as any);
  assert.match(allText(), /Подписка PRO активна/);

  // unlocked AI works now
  await send("что съесть на ужин");
  assert.doesNotMatch(allText(), /Пробный период завершён/);

  // /grant (admin)
  const adminUpdate = { update_id: updateId++, message: { message_id: updateId, date: 0, chat: { id: 999, type: "private" }, from: { id: 999, is_bot: false, first_name: "Admin" }, text: "/grant 7 30", entities: [{ type: "bot_command", offset: 0, length: 6 }] } } as any;
  calls = []; await bot.handleUpdate(adminUpdate);
  assert.match(allText(), /Подписка выдана/);

  // 8b) support screen + menu file_id reuse + support forwarding
  const tMenu1 = Date.now();
  await click("nav:menu");
  const menuMs1 = Date.now() - tMenu1;
  const menuPayload1 = [...calls].reverse().find(c => ["sendPhoto","editMessageMedia"].includes(c.method) && c.payload)?.payload;
  assert.ok(menuPayload1);

  const tMenu2 = Date.now();
  await click("nav:menu");
  const menuMs2 = Date.now() - tMenu2;
  const menuCall2 = [...calls].reverse().find(c => ["sendPhoto","editMessageMedia"].includes(c.method) && c.payload);
  assert.ok(menuCall2);
  // second open should reuse cached Telegram file_id (string), not upload a new file
  const reusedPhoto = menuCall2.method === "editMessageMedia" ? menuCall2.payload?.media?.media : menuCall2.payload?.photo;
  assert.equal(typeof reusedPhoto, "string");

  // cache: Сегодня (no data change -> second open uses cached file_id)
  calls = [];
  await click("nav:today");
  const today1 = [...calls].reverse().find(c => ["sendPhoto","editMessageMedia"].includes(c.method) && c.payload);
  assert.ok(today1, "today should render photo screen");
  calls = [];
  await click("nav:today");
  const today2 = [...calls].reverse().find(c => ["sendPhoto","editMessageMedia"].includes(c.method) && c.payload);
  assert.ok(today2, "today second open should return photo screen");
  const todayPhoto2 = today2.method === "editMessageMedia" ? today2.payload?.media?.media : today2.payload?.photo;
  assert.equal(typeof todayPhoto2, "string", "today second open must reuse cached file_id");

  // cache: План тренировок (no data change -> second open uses cached file_id)
  calls = [];
  await click("cmd:plan_train");
  const plan1 = [...calls].reverse().find(c => ["sendPhoto","editMessageMedia"].includes(c.method) && c.payload);
  assert.ok(plan1, "plan_train should render photo screen");
  calls = [];
  await click("cmd:plan_train");
  const plan2 = [...calls].reverse().find(c => ["sendPhoto","editMessageMedia"].includes(c.method) && c.payload);
  assert.ok(plan2, "plan_train second open should return photo screen");
  const planPhoto2 = plan2.method === "editMessageMedia" ? plan2.payload?.media?.media : plan2.payload?.photo;
  assert.equal(typeof planPhoto2, "string", "plan_train second open must reuse cached file_id");

  const tSupport = Date.now();
  await click("cmd:support");
  const supportMs = Date.now() - tSupport;
  assert.match(allText(), /Поддержка FitBot|FAQ/i);
  const supportKb = lastKeyboardTexts();
  assert.ok(supportKb.includes("🏠 Главное меню"));

  const tSupportMsg = Date.now();
  calls = [];
  await bot.handleUpdate(msg("/support Не работает кнопка оплаты"));
  const supportMsgMs = Date.now() - tSupportMsg;
  const adminForward = calls.find(c => c.method === "sendMessage" && String(c.payload?.chat_id) === "999");
  assert.ok(adminForward, "support message must be forwarded to admin");
  assert.match(String(adminForward.payload?.text || ""), /Обращение в поддержку/);
  assert.match(String(adminForward.payload?.text || ""), /user_id: 7/);
  assert.match(String(adminForward.payload?.text || ""), /Не работает кнопка оплаты/);
  const userReply = [...calls].reverse().find(c => c.method === "sendMessage" && String(c.payload?.chat_id) === "7");
  assert.match(String(userReply?.payload?.text || ""), /Обращение передано в поддержку/);

  // admin replies by reply_to_message
  calls = [];
  await bot.handleUpdate({
    update_id: updateId++,
    message: {
      message_id: updateId,
      date: Math.floor(Date.now() / 1000),
      chat: { id: 999, type: "private" },
      from: { id: 999, is_bot: false, first_name: "Admin" },
      text: "Проверили оплату, попробуйте ещё раз",
      reply_to_message: {
        message_id: 500,
        date: Math.floor(Date.now() / 1000),
        chat: { id: 999, type: "private" },
        from: { id: 42, is_bot: true, first_name: "FitBot" },
        text: String(adminForward.payload?.text || "")
      }
    }
  } as any);
  const delivered = calls.find(c => c.method === "sendMessage" && String(c.payload?.chat_id) === "7");
  assert.ok(delivered, "admin reply must be delivered to user");
  assert.match(String(delivered.payload?.text || ""), /Ответ поддержки/);
  assert.match(String(delivered.payload?.text || ""), /Проверили оплату/);
  const confirm = calls.find(c => c.method === "sendMessage" && String(c.payload?.chat_id) === "999" && /Ответ отправлен пользователю 7/.test(String(c.payload?.text || "")));
  assert.ok(confirm, "admin must get confirmation");

  // admin replies by /reply command
  calls = [];
  await bot.handleUpdate({
    update_id: updateId++,
    message: {
      message_id: updateId,
      date: Math.floor(Date.now() / 1000),
      chat: { id: 999, type: "private" },
      from: { id: 999, is_bot: false, first_name: "Admin" },
      text: "/reply 7 Попробуйте снова, всё должно работать",
      entities: [{ type: "bot_command", offset: 0, length: 6 }]
    }
  } as any);
  const delivered2 = calls.find(c => c.method === "sendMessage" && String(c.payload?.chat_id) === "7" && /Попробуйте снова/.test(String(c.payload?.text || "")));
  assert.ok(delivered2, "admin /reply must deliver to user");
  const confirm2 = calls.find(c => c.method === "sendMessage" && String(c.payload?.chat_id) === "999" && /Ответ отправлен пользователю 7/.test(String(c.payload?.text || "")));
  assert.ok(confirm2, "admin must get confirmation for /reply");

  console.log(`[e2e timing] menu#1=${menuMs1}ms menu#2(cache)=${menuMs2}ms supportScreen=${supportMs}ms supportForward=${supportMsgMs}ms`);

  // 9) home button from key screens
  for (const data of ["nav:menu","nav:today","nav:progress"]) {
    await click(data);
    const kb = lastKeyboardTexts();
    assert.ok(kb.includes("🏠 Главное меню"), `no home button on ${data}`);
  }
  await send("/start");
  const mainKb = lastKeyboardTexts();
  assert.ok(!mainKb.includes("🏠 Главное меню"));
  assert.ok(mainKb.includes("📋 Команды и управление"));
});


test("multiline commands /profile and /save_train (newline right after command) are parsed and saved", async () => {
  calls = [];
  // /profile with newline immediately after command (no space)
  await bot.handleUpdate(msg("/profile\nИмя: Иван\nВозраст: 19\nРост: 180\nВес: 75\nЦель: набор\nАктивность: средняя\nКБЖУ: авто\nПрограмма: База\nБазы: жим 60, тяга 80"));
  const profileReply = allText();
  assert.match(profileReply, /Профиль сохранён|профиль сохранён/i);
  // DB actually saved
  const pRes = await db.execute({ sql: "SELECT name, age, height_cm, weight_kg, goal, program_name, target_kcal FROM profiles WHERE user_id=?", args: ["7"] });
  assert.equal(pRes.rows.length, 1);
  const p: any = pRes.rows[0];
  assert.equal(String(p.name), "Иван");
  assert.equal(Number(p.age), 19);
  assert.equal(Number(p.height_cm), 180);
  assert.equal(Number(p.weight_kg), 75);
  assert.equal(String(p.goal), "bulk");
  assert.equal(String(p.program_name), "База");
  assert.ok(Number(p.target_kcal) > 1000);

  // /save_train with newline immediately after command (no space)
  calls = [];
  await bot.handleUpdate(msg("/save_train\nДень 1\nЖим лёжа 4x6\nТяга 4x6"));
  const saveReply = allText();
  assert.match(saveReply, /План тренировок сохранён|сохранён/i);
  const planRes = await db.execute({ sql: "SELECT content FROM saved_plans WHERE user_id=? AND type='train' ORDER BY created_at DESC LIMIT 1", args: ["7"] });
  assert.equal(planRes.rows.length, 1);
  assert.match(String((planRes.rows[0] as any).content || ""), /День 1/);
  assert.match(String((planRes.rows[0] as any).content || ""), /Жим лёжа/);

  // /save_food with newline immediately after command
  calls = [];
  await bot.handleUpdate(msg("/save_food\nЗавтрак: овсянка 80г\nОбед: курица 200г"));
  const foodReply = allText();
  assert.match(foodReply, /План питания сохранён|сохранён/i);
  const foodPlan = await db.execute({ sql: "SELECT content FROM saved_plans WHERE user_id=? AND type='food' ORDER BY created_at DESC LIMIT 1", args: ["7"] });
  assert.equal(foodPlan.rows.length, 1);
  assert.match(String((foodPlan.rows[0] as any).content || ""), /овсянка/);
});

test("perf: repeated /ping and menu click stay within DB query budget", async () => {
  const { resetRequestPerf, getPerfSnapshot } = await import("../src/perf.js");
  const admin = { id: 999, is_bot: false, first_name: "Admin", username: "admin" };
  let localId = 900000;
  function adminMsg(text: string) {
    const entities = text.startsWith("/") ? [{ type: "bot_command", offset: 0, length: text.split(/\s/)[0].length }] : undefined;
    return { update_id: localId++, message: { message_id: localId, date: Math.floor(Date.now() / 1000), chat: { id: 999, type: "private" }, from: admin, text, entities } } as any;
  }
  function userCb(data: string, message: any) {
    return { update_id: localId++, callback_query: { id: String(localId), from: { id: 7, is_bot: false, first_name: "Test" }, chat_instance: "x", data, message } } as any;
  }

  // warmup
  resetRequestPerf();
  await bot.handleUpdate(adminMsg("/ping"));
  // actual measured run
  resetRequestPerf();
  calls = [];
  await bot.handleUpdate(adminMsg("/ping"));
  const pingPerf = getPerfSnapshot();
  assert.ok((pingPerf.dbQueries ?? pingPerf.lastDbQueryCount) <= 4, `expected <=4 db queries for /ping, got ${JSON.stringify(pingPerf)}`);

  resetRequestPerf();
  calls = [];
  await bot.handleUpdate(userCb("nav:menu", { message_id: 5001, date: 0, chat: { id: 7, type: "private" }, from: { id: 42, is_bot: true, first_name: "FitBot" }, photo: [{ file_id: "x" }] }));
  const menuPerf = getPerfSnapshot();
  assert.ok((menuPerf.dbQueries ?? menuPerf.lastDbQueryCount) <= 6, `expected <=6 db queries for menu click, got ${JSON.stringify(menuPerf)}`);
});
