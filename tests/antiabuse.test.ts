import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "fitbot-antiabuse-"));
Object.assign(process.env, {
  FIT_BOT_TOKEN: "123456:TEST_TOKEN_TEST_TOKEN_TEST",
  ALLOWED_USER_ID: "999",
  GEMINI_API_KEY: "test-gemini-key",
  DATABASE_URL: `file:${join(dir, "test.db").replace(/\\/g, "/")}`,
  DATABASE_AUTH_TOKEN: "",
  BOT_TZ_OFFSET_MIN: "240"
});

const { initDb, bindDeviceAndCheckTrial, getBillingStatus, upsertProfileCommand, saveUserAttribution, checkAiRateLimit } = await import("../src/db.js");
const { validateTelegramInitData } = await import("../api/verify-device.js");

function makeInitData(botToken: string, userId: number, extra: Record<string, string> = {}) {
  const data: Record<string, string> = {
    auth_date: String(Math.floor(Date.now() / 1000)),
    query_id: "AAHdF6IQAAAAAN0XohDhrOrc",
    user: JSON.stringify({ id: userId, first_name: "Test", username: `u${userId}` }),
    ...extra
  };
  const checkString = Object.keys(data).sort().map(k => `${k}=${data[k]}`).join("\n");
  const secretKey = crypto.createHmac("sha256", "WebAppData").update(botToken).digest();
  const hash = crypto.createHmac("sha256", secretKey).update(checkString).digest("hex");
  const params = new URLSearchParams({ ...data, hash });
  return params.toString();
}

await initDb();
await upsertProfileCommand("100", { name:"Inviter", age:30, weightKg:80, heightCm:180, goal:"recomp", activity:"moderate", targetKcal:2500, targetProtein:160, targetFat:70, targetCarbs:300, programName:"PPL", baseWeights:"" } as any);

test("HMAC initData validation accepts valid and rejects tampered", async () => {
  const token = process.env.FIT_BOT_TOKEN!;
  const initData = makeInitData(token, 7001);
  const ok = validateTelegramInitData(initData, token);
  assert.equal(ok.ok, true);
  assert.equal(ok.userId, "7001");

  // tampered user id
  const params = new URLSearchParams(initData);
  params.set("user", JSON.stringify({ id: 9999, first_name: "Evil" }));
  const bad = validateTelegramInitData(params.toString(), token);
  assert.equal(bad.ok, false);
  assert.equal(bad.reason, "bad signature");

  // wrong token
  const bad2 = validateTelegramInitData(initData, "wrong-token");
  assert.equal(bad2.ok, false);
});

test("same deviceHash: first account gets trial, twin is blocked", async () => {
  const hash = "a".repeat(64);
  const first = await bindDeviceAndCheckTrial("7002", hash);
  assert.equal(first.ok, true);
  assert.equal(first.isDuplicate, false);

  const st1 = await getBillingStatus("7002", "999");
  assert.equal(st1.hasSubscription, false);
  assert.equal(!!st1.trialUntil, true);

  const second = await bindDeviceAndCheckTrial("7003", hash);
  assert.equal(second.ok, true);
  assert.equal(second.isDuplicate, true);

  const st2 = await getBillingStatus("7003", "999");
  assert.equal(st2.hasSubscription, false);
  assert.equal(st2.trialUntil, null); // no trial for twin

  // same user same device is idempotent
  const again = await bindDeviceAndCheckTrial("7002", hash);
  assert.equal(again.isDuplicate, false);
});

test("referral bonus is blocked when invited user verifies from duplicate device", async () => {
  // inviter 100 exists
  await saveUserAttribution("7010", "ref_100");
  const res = await bindDeviceAndCheckTrial("7010", "b".repeat(64)); // unique device
  assert.equal(res.isDuplicate, false);
  assert.equal(res.bonusGranted, true);
  const invAfter = await getBillingStatus("100", "999");
  assert.equal(invAfter.hasSubscription, true);

  // second invited user tries from same device as 7010 (twin device)
  const beforeInv = await getBillingStatus("100", "999");
  await saveUserAttribution("7011", "ref_100");
  const twin = await bindDeviceAndCheckTrial("7011", "b".repeat(64)); // same device hash
  assert.equal(twin.isDuplicate, true);
  assert.equal(twin.bonusGranted, false);

  const afterInv = await getBillingStatus("100", "999");
  const twinStatus = await getBillingStatus("7011", "999");
  assert.equal(twinStatus.hasSubscription, false);
  assert.equal(twinStatus.trialUntil, null);
  // inviter should not get extra +5 days
  assert.equal(Date.parse(String(afterInv.subscriptionUntil)), Date.parse(String(beforeInv.subscriptionUntil)));
});

test("AI rate limit blocks requests within 4 seconds", async () => {
  const uid = "7099";
  // ensure profile row exists
  await saveUserAttribution(uid, "vc");

  const a = await checkAiRateLimit(uid, 4000);
  assert.equal(a.allowed, true);

  const b = await checkAiRateLimit(uid, 4000);
  assert.equal(b.allowed, false);
  assert.ok((b.retryAfterMs ?? 0) > 0);
  assert.ok((b.retryAfterMs ?? 0) <= 4000);
});
