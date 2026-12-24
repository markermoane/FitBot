import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "fitbot-ref-"));
Object.assign(process.env, {
  FIT_BOT_TOKEN: "123456:TEST_TOKEN_TEST_TOKEN_TEST",
  ALLOWED_USER_ID: "999",
  GEMINI_API_KEY: "test-gemini-key",
  DATABASE_URL: `file:${join(dir, "test.db").replace(/\\/g, "/")}`,
  DATABASE_AUTH_TOKEN: "",
  BOT_TZ_OFFSET_MIN: "240"
});

const { bot } = await import("../src/bot.js");
const { initDb, upsertProfileCommand, getBillingStatus, getProfileRaw, saveUserAttribution, bindDeviceAndCheckTrial } = await import("../src/db.js");

type Call = { method: string; payload: any };
let calls: Call[] = [];
bot.botInfo = { id: 42, is_bot: true, first_name: "FitBot", username: "fitbot_test_bot", can_join_groups: false, can_read_all_group_messages: false, supports_inline_queries: false, can_connect_to_business: false, has_main_web_app: false } as any;
bot.api.config.use(async (_prev, method, payload) => {
  calls.push({ method, payload });
  const p = payload as any;
  const result = (method === "sendMessage" || method === "sendPhoto")
    ? { message_id: calls.length, date: 0, chat: { id: p.chat_id ?? 7, type: "private" }, text: p.text, caption: p.caption, photo: p.photo ? [{ file_id: "x" }] : undefined }
    : true;
  return { ok: true, result } as any;
});

await initDb();
// inviter profile
await upsertProfileCommand("100", { name:"Inviter", age:30, weightKg:80, heightCm:180, goal:"recomp", activity:"moderate", targetKcal:2500, targetProtein:160, targetFat:70, targetCarbs:300, programName:"PPL", baseWeights:"" } as any);

let updateId = 9000;
async function startAs(userId: number, payload = "") {
  calls = [];
  const text = payload ? `/start ${payload}` : "/start";
  await bot.handleUpdate({
    update_id: updateId++,
    message: {
      message_id: updateId,
      date: Math.floor(Date.now()/1000),
      chat: { id: userId, type: "private", first_name: `U${userId}` },
      from: { id: userId, is_bot: false, first_name: `U${userId}`, username: `u${userId}` },
      text,
      entities: [{ type: "bot_command", offset: 0, length: 6 }]
    }
  } as any);
  return calls;
}

test("tracks ?start=vc source for new user", async () => {
  await startAs(201, "vc");
  const p = await getProfileRaw("201");
  assert.equal(String((p as any).ref_source), "vc");
});

test("referral grants +5 days to inviter and new user once (after verified unique device)", async () => {
  const beforeInv = await getBillingStatus("100", "999");
  await startAs(202, "ref_100");
  // no bonus yet at /start (bonus moved to device bind)
  const midInv = await getBillingStatus("100", "999");
  const midNew = await getBillingStatus("202", "999");
  assert.equal(midNew.hasSubscription, false);
  assert.equal(midInv.hasSubscription, !!beforeInv.hasSubscription); // unchanged

  const bind = await bindDeviceAndCheckTrial("202", "device-hash-ref-202-unique");
  assert.equal(bind.isDuplicate, false);
  assert.equal(bind.bonusGranted, true);

  const afterInv = await getBillingStatus("100", "999");
  const afterNew = await getBillingStatus("202", "999");
  assert.equal(afterNew.hasSubscription, true);
  assert.equal(afterInv.hasSubscription, true);

  const invMs = Date.parse(String(afterInv.subscriptionUntil)) - (beforeInv.subscriptionUntil ? Date.parse(String(beforeInv.subscriptionUntil)) : Date.now());
  const newMs = Date.parse(String(afterNew.subscriptionUntil)) - Date.now();
  assert.ok(Math.round(invMs / 86400000) >= 4 && Math.round(invMs / 86400000) <= 6);
  assert.ok(Math.round(newMs / 86400000) >= 4 && Math.round(newMs / 86400000) <= 6);

  const p = await getProfileRaw("202");
  assert.equal(String((p as any).referred_by), "100");
  assert.equal(Number((p as any).referral_bonus_given), 1);
});

test("self-referral and duplicate bonus are blocked", async () => {
  await startAs(100, "ref_100");
  const self = await getProfileRaw("100");
  assert.notEqual(String((self as any).referred_by || ""), "100");

  const beforeInv = await getBillingStatus("100", "999");
  const beforeNew = await getBillingStatus("202", "999");
  await saveUserAttribution("202", "ref_100"); // duplicate attempt
  await bindDeviceAndCheckTrial("202", "device-hash-ref-202-unique"); // same device/user again
  const afterInv = await getBillingStatus("100", "999");
  const afterNew = await getBillingStatus("202", "999");

  const invDiff = Math.abs(Date.parse(String(afterInv.subscriptionUntil)) - Date.parse(String(beforeInv.subscriptionUntil)));
  const newDiff = Math.abs(Date.parse(String(afterNew.subscriptionUntil)) - Date.parse(String(beforeNew.subscriptionUntil)));
  assert.ok(invDiff < 5000);
  assert.ok(newDiff < 5000);
});

test("/stats returns admin summary", async () => {
  calls = [];
  await bot.handleUpdate({
    update_id: updateId++,
    message: {
      message_id: updateId,
      date: Math.floor(Date.now()/1000),
      chat: { id: 999, type: "private" },
      from: { id: 999, is_bot: false, first_name: "Admin" },
      text: "/stats",
      entities: [{ type: "bot_command", offset: 0, length: 6 }]
    }
  } as any);
  const msg = calls.find(c => c.method === "sendMessage" && String(c.payload?.chat_id) === "999");
  const text = String(msg?.payload?.text || "");
  assert.match(text, /Статистика FitBot/);
  assert.match(text, /Пользователей всего/);
  assert.match(text, /Источники/);
  assert.match(text, /vc/);
});
