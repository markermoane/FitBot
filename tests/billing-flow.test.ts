import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "fitbot-billing-flow-"));
Object.assign(process.env, {
  FIT_BOT_TOKEN: "123456:TEST_TOKEN_TEST_TOKEN_TEST",
  ALLOWED_USER_ID: "999",
  GEMINI_API_KEY: "test-gemini-key",
  DATABASE_URL: `file:${join(dir, "test.db").replace(/\\/g, "/")}`,
  DATABASE_AUTH_TOKEN: "",
  BOT_TZ_OFFSET_MIN: "240"
});

const { bot } = await import("../src/bot.js");
const { initDb, upsertProfileCommand, getBillingStatus } = await import("../src/db.js");

type Call = { method: string; payload: any };
let calls: Call[] = [];
bot.botInfo = { id: 42, is_bot: true, first_name: "FitBot", username: "fitbot_test_bot", can_join_groups: false, can_read_all_group_messages: false, supports_inline_queries: false, can_connect_to_business: false, has_main_web_app: false } as any;
bot.api.config.use(async (_prev, method, payload) => {
  calls.push({ method, payload });
  return { ok: true, result: true } as any;
});

await initDb();
await upsertProfileCommand("7", { name:"U", age:25, weightKg:80, heightCm:180, goal:"recomp", activity:"moderate", targetKcal:2500, targetProtein:160, targetFat:70, targetCarbs:300, programName:"PPL", baseWeights:"" } as any);

test("pre_checkout_query is approved and successful_payment extends subscription", async () => {
  calls = [];
  await bot.handleUpdate({ update_id: 1, pre_checkout_query: { id: "pcq1", from: { id: 7, is_bot: false, first_name: "U" }, currency: "XTR", total_amount: 250, invoice_payload: "sub:7:30:stars" } } as any);
  const pcq = calls.find(c => c.method === "answerPreCheckoutQuery");
  assert.ok(pcq);
  assert.equal((pcq!.payload as any).ok, true);

  calls = [];
  await bot.handleUpdate({ update_id: 2, message: { message_id: 10, date: 0, chat: { id: 7, type: "private" }, from: { id: 7, is_bot: false, first_name: "U" }, successful_payment: { currency: "XTR", total_amount: 250, invoice_payload: "sub:7:30:stars", telegram_payment_charge_id: "t1", provider_payment_charge_id: "p1" } } } as any);
  const b = await getBillingStatus("7", "999");
  assert.equal(b.hasSubscription, true);
});

test("admin /grant gives subscription", async () => {
  calls = [];
  await bot.handleUpdate({ update_id: 3, message: { message_id: 11, date: 0, chat: { id: 999, type: "private" }, from: { id: 999, is_bot: false, first_name: "Admin" }, text: "/grant 7 30", entities: [{ type: "bot_command", offset: 0, length: 6 }] } } as any);
  const b = await getBillingStatus("7", "999");
  assert.equal(b.hasSubscription, true);
  const msg = calls.find(c => c.method === "sendMessage");
  assert.ok(msg);
});


test("SBP test button is admin-only and creates 1 RUB payment for admin", async () => {
  process.env.YOOKASSA_SHOP_ID = "123456";
  process.env.YOOKASSA_SECRET_KEY = "test_secret";

  const realFetch = globalThis.fetch;
  const seen: any[] = [];
  globalThis.fetch = (async (url: any, opts?: any) => {
    const u = String(url || "");
    if (u.includes("api.yookassa.ru/v3/payments")) {
      const body = opts?.body ? JSON.parse(String(opts.body)) : null;
      seen.push({ url: u, body });
      return new Response(JSON.stringify({
        id: "pay_test_1",
        status: "pending",
        confirmation: { confirmation_url: "https://yookassa.test/confirm/1" }
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    return realFetch(url as any, opts as any);
  }) as any;

  try {
    // regular user: no test button
    calls = [];
    await bot.handleUpdate({ update_id: 100, message: { message_id: 100, date: 0, chat: { id: 7, type: "private" }, from: { id: 7, is_bot: false, first_name: "U" }, text: "/sub", entities: [{ type: "bot_command", offset: 0, length: 4 }] } } as any);
    const userTexts = calls.filter(c => c.method === "sendMessage" || c.method === "sendPhoto" || c.method === "editMessageMedia").flatMap(c => {
      const kb = c.payload?.reply_markup?.inline_keyboard ?? c.payload?.reply_markup?.inline_keyboard ?? [];
      return (kb as any[]).flat().map((b: any) => String(b.text || ""));
    });
    assert.ok(!userTexts.some(t => t.includes("Тест СБП")), `regular user should not see test button: ${JSON.stringify(userTexts)}`);

    // admin: sees test button
    calls = [];
    await bot.handleUpdate({ update_id: 101, message: { message_id: 101, date: 0, chat: { id: 999, type: "private" }, from: { id: 999, is_bot: false, first_name: "Admin" }, text: "/sub", entities: [{ type: "bot_command", offset: 0, length: 4 }] } } as any);
    const adminTexts = calls.filter(c => c.method === "sendMessage" || c.method === "sendPhoto" || c.method === "editMessageMedia").flatMap(c => {
      const kb = c.payload?.reply_markup?.inline_keyboard ?? [];
      return (kb as any[]).flat().map((b: any) => String(b.text || ""));
    });
    assert.ok(adminTexts.some(t => t.includes("Тест СБП — 1 ₽")), `admin should see test button: ${JSON.stringify(adminTexts)}`);

    // admin clicks test button -> creates 1 RUB payment
    calls = [];
    await bot.handleUpdate({ update_id: 102, callback_query: { id: "cb_test", from: { id: 999, is_bot: false, first_name: "Admin" }, chat_instance: "x", data: "pay:yookassa_sbp_test", message: { message_id: 500, date: 0, chat: { id: 999, type: "private" }, from: { id: 42, is_bot: true, first_name: "FitBot" } } } } as any);
    const createCall = seen.find(x => x.url.includes("api.yookassa.ru/v3/payments"));
    assert.ok(createCall, "should call YooKassa create payment");
    assert.equal(String(createCall.body?.amount?.value), "1.00");
    assert.equal(String(createCall.body?.amount?.currency), "RUB");
    assert.match(String(createCall.body?.description || ""), /Тест оплаты FitBot PRO \(1 ₽\)/);

    const msg = calls.find(c => c.method === "sendMessage");
    assert.ok(msg);
    const msgKb = (msg!.payload as any)?.reply_markup?.inline_keyboard ?? [];
    const urlBtn = (msgKb as any[]).flat().find((b: any) => String(b.url || "").includes("yookassa.test/confirm/1"));
    assert.ok(urlBtn, "should send SBP URL button");
  } finally {
    globalThis.fetch = realFetch;
  }
});
