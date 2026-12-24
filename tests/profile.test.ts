import test from "node:test";
import assert from "node:assert/strict";
import { MAX_LINE, isProfileRequest, profileCardHtml, weightTrend, type ProfileCard } from "../src/format.js";
Object.assign(process.env, {
  FIT_BOT_TOKEN: process.env.FIT_BOT_TOKEN || "123456:TEST_TOKEN_TEST_TOKEN_TEST",
  ALLOWED_USER_ID: process.env.ALLOWED_USER_ID || "1",
  GEMINI_API_KEY: process.env.GEMINI_API_KEY || "test-gemini-key",
});
const { buildChatContents, PLAIN_RULE } = await import("../src/vision.js");

test("recognises profile requests in any case", () => {
  for (const t of ["профиль", "Профиль", "МОЙ ПРОФИЛЬ", "мой профиль!", "кабинет", "  Кабинет?  ", "покажи профиль"]) {
    assert.equal(isProfileRequest(t), true, t);
  }
  for (const t of ["как улучшить профиль гормонов", "профиль 2", "гречка 200 г"]) {
    assert.equal(isProfileRequest(t), false, t);
  }
});

const card: ProfileCard = {
  sex: "male", age: 25, heightCm: 180, weightKg: 78.5, goal: "recomp", activity: "moderate",
  targets: { kcal: 2650, protein: 141, fat: 63, carbs: 380 },
  firstWeight: { kg: 81, at: "2026-12-01T08:00:00.000Z" },
  lastWeight: { kg: 78.5, at: "2026-12-18T08:00:00.000Z" },
  weighIns: 5, hasPlan: true, planDays: 4, foodEntries: 42, analyses: 2, offsetMin: 240
};

test("profile card shows targets, weight trend and status", () => {
  const html = profileCardHtml(card);
  assert.match(html, /<pre>[\s\S]*Рост     : 180 см[\s\S]*Норма    : 2650 ккал[\s\S]*<\/pre>/);
  assert.match(html, /Вес: 78\.5 кг \(−2\.5 кг с 01\.12, взвешиваний: 5\)/);
  assert.match(html, /Программа: сохранена \(4 дн\.\)/);
  assert.match(html, /еда — 42 зап\., анализы — 2/);
  const pre = html.match(/<pre>([\s\S]*)<\/pre>/)![1];
  assert.ok(pre.split("\n").every(l => l.length <= MAX_LINE));
});

test("weight trend needs two weigh-ins", () => {
  assert.equal(weightTrend({ ...card, weighIns: 1 }), null);
  assert.match(profileCardHtml({ ...card, weighIns: 1, hasPlan: false, planDays: null }), /появится после 2 взвешиваний[\s\S]*Программа: нет/);
});

test("dialogue history becomes alternating Gemini turns ending with the new prompt", () => {
  const contents = buildChatContents([
    { role: "assistant", content: "orphan answer" },
    { role: "user", content: "Чем заменить жим лёжа?" },
    { role: "assistant", content: "Отжимания на брусьях или жим гантелей." },
    { role: "user", content: "А первое упражнение?" },
    { role: "user", content: "уточню" }
  ], "PROMPT: а чем заменить?");
  assert.deepEqual(contents.map(c => c.role), ["user", "model", "user"]);
  assert.equal(contents[0].parts[0].text, "Чем заменить жим лёжа?");
  assert.match(contents[2].parts[0].text, /^А первое упражнение\?\nуточню\n\nPROMPT: а чем заменить\?$/);
  assert.deepEqual(buildChatContents([], "Q"), [{ role: "user", parts: [{ text: "Q" }] }]);
  const afterModel = buildChatContents([{ role: "user", content: "a" }, { role: "assistant", content: "b" }], "Q");
  assert.equal(afterModel[afterModel.length - 1].parts[0].text, "Q");
});

test("plain-language rule explains RIR with an example", () => {
  assert.match(PLAIN_RULE, /2 RIR/);
  assert.match(PLAIN_RULE, /простыми словами/);
});
