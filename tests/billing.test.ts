import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

async function loadDb() {
  const dir = mkdtempSync(join(tmpdir(), "fitbot-billing-"));
  Object.assign(process.env, {
    FIT_BOT_TOKEN: "123456:TEST_TOKEN_TEST_TOKEN_TEST",
    ALLOWED_USER_ID: "999",
    GEMINI_API_KEY: "test-gemini-key",
    DATABASE_URL: `file:${join(dir, "test.db").replace(/\\/g, "/")}`,
    DATABASE_AUTH_TOKEN: "",
    BOT_TZ_OFFSET_MIN: "240",
  });
  const mod = await import("../src/db.js?" + Math.random());
  return mod;
}

test("trial gives 15 AI requests for 3 days then denies", async () => {
  const db = await loadDb();
  await db.upsertProfileCommand("1", { name:"T", age:25, weightKg:80, heightCm:180, goal:"recomp", activity:"moderate", targetKcal:2500, targetProtein:160, targetFat:70, targetCarbs:300, programName:"PPL", baseWeights:"" } as any);
  await db.activateTrial("1");
  for (let i = 0; i < 15; i++) {
    const r = await db.checkAndConsumeAiQuota("1", "999");
    assert.equal(r.allowed, true);
    assert.equal(r.status, "trial");
  }
  const denied = await db.checkAndConsumeAiQuota("1", "999");
  assert.equal(denied.allowed, false);
});

test("admin has unlimited access", async () => {
  const db = await loadDb();
  for (let i = 0; i < 40; i++) {
    const r = await db.checkAndConsumeAiQuota("999", "999");
    assert.equal(r.allowed, true);
    assert.equal(r.status, "admin");
  }
});

test("subscriber has daily anti-spam limit 30", async () => {
  const db = await loadDb();
  await db.upsertProfileCommand("2", { name:"S", age:25, weightKg:80, heightCm:180, goal:"recomp", activity:"moderate", targetKcal:2500, targetProtein:160, targetFat:70, targetCarbs:300, programName:"PPL", baseWeights:"" } as any);
  await db.extendSubscription("2", 30, { provider: "manual", amount: 0, currency: "RUB", payload: "test" });
  for (let i = 0; i < 30; i++) {
    const r = await db.checkAndConsumeAiQuota("2", "999");
    assert.equal(r.allowed, true);
    assert.equal(r.status, "subscription");
  }
  const denied = await db.checkAndConsumeAiQuota("2", "999");
  assert.equal(denied.allowed, false);
  assert.equal(denied.reason, "daily_limit");
});

test("extendSubscription writes payment and extends period", async () => {
  const db = await loadDb();
  await db.upsertProfileCommand("3", { name:"P", age:25, weightKg:80, heightCm:180, goal:"recomp", activity:"moderate", targetKcal:2500, targetProtein:160, targetFat:70, targetCarbs:300, programName:"PPL", baseWeights:"" } as any);
  const res = await db.extendSubscription("3", 30, { provider: "stars", amount: 250, currency: "XTR", payload: "sub:3:30:stars" });
  assert.ok(Date.parse(res.subscriptionUntil) > Date.now());
  const b = await db.getBillingStatus("3", "999");
  assert.equal(b.hasSubscription, true);
});
