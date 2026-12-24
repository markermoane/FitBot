import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_LINE, chunkBlocks, dayRangeUtc, dayTable, detectIntent, escapeHtml, foodSummaryTable,
  historyTable, localDateStr, nutrientTips, parseRuDate, planDayTable, planHtmlBlocks, planToText
} from "../src/format.js";
Object.assign(process.env, {
  FIT_BOT_TOKEN: process.env.FIT_BOT_TOKEN || "123456:TEST_TOKEN_TEST_TOKEN_TEST",
  ALLOWED_USER_ID: process.env.ALLOWED_USER_ID || "1",
  GEMINI_API_KEY: process.env.GEMINI_API_KEY || "test-gemini-key",
});
const { parsePlanJson, isOffTopic } = await import("../src/vision.js");

const maxLen = (s: string) => Math.max(...s.split("\n").map(l => l.length));
const TODAY = "2026-12-18";

test("escapes HTML special chars", () => {
  assert.equal(escapeHtml("<b>a & b</b>"), "&lt;b&gt;a &amp; b&lt;/b&gt;");
});

test("food summary table fits phone width and has all rows", () => {
  const t = foodSummaryTable({
    dish: { kcal: 350, protein: 32, fat: 8, carbs: 38 },
    eaten: { kcal: 2450, protein: 165, fat: 68, carbs: 290 },
    target: { kcal: 2800, protein: 180, fat: 70, carbs: 330 }
  });
  assert.ok(maxLen(t) <= MAX_LINE, t);
  assert.match(t, /Блюдо  :  350 |  32г |   8г |  38г/);
  assert.match(t, /За день: 2450 \| 165г \|  68г \| 290г/);
  assert.match(t, /Остаток:  350 \|  15г \|   2г \|  40г/);
  const lines = t.split("\n");
  assert.equal(new Set(lines.filter(l => !l.startsWith("─")).map(l => l.indexOf("|"))).size, 1, "columns aligned");
});

test("history table matches the spec layout", () => {
  const t = historyTable([
    { date: "2026-12-17", totals: { kcal: 2450, protein: 165, fat: 68, carbs: 290 } },
    { date: "2026-12-16", totals: { kcal: 2810, protein: 172, fat: 75, carbs: 350 } }
  ]);
  const lines = t.split("\n");
  assert.equal(lines[0], "Дата  | Ккал |  Б  |  Ж  |  У");
  assert.equal(lines[1], "─".repeat(30));
  assert.equal(lines[2], "17.12 | 2450 | 165 |  68 | 290");
  assert.ok(maxLen(t) <= MAX_LINE);
});

test("day table wraps long dish names and stays narrow", () => {
  const t = dayTable([
    { description: "Куриная грудка запечённая с овощами", grams: 250, kcal: 410, protein: 52, fat: 12, carbs: 18 },
    { description: "Рис", grams: 150, kcal: 195, protein: 4, fat: 1, carbs: 42 }
  ]);
  assert.ok(maxLen(t) <= MAX_LINE, t);
  assert.match(t, /Итого/);
  assert.match(t, /605/);
});

test("plan table matches spec and wraps long exercise names", () => {
  const day = { title: "Верх А", exercises: [
    { name: "Жим лёжа", sets: "3×6-8", rir: "2" },
    { name: "Тяга верхнего блока широким хватом", sets: "3×8-10", rir: "2" }
  ] };
  const t = planDayTable(day);
  const lines = t.split("\n");
  assert.equal(lines[0], "Упражнение       | Сет×Повт | RIR");
  assert.equal(lines[2], "Жим лёжа         |  3×6-8   |  2");
  assert.ok(maxLen(t) <= MAX_LINE, t);
  const plan = { title: "Верх/Низ", days: [day], notes: "a < b" };
  assert.match(planHtmlBlocks(plan).join("\n"), /<pre>[\s\S]*<\/pre>/);
  assert.match(planHtmlBlocks(plan).join("\n"), /a &lt; b/);
  assert.match(planToText(plan), /День 1: Верх А\n- Жим лёжа: 3×6-8, RIR 2/);
});

test("chunkBlocks keeps messages under limit", () => {
  const parts = chunkBlocks(Array.from({ length: 10 }, () => "x".repeat(1000)), 3800);
  assert.ok(parts.every(p => p.length <= 3800));
  assert.equal(parts.join("\n\n").length, 10 * 1000 + 9 * 2);
});

test("dates use local offset", () => {
  assert.equal(localDateStr(new Date("2026-12-17T22:30:00Z"), 180), "2026-12-18");
  assert.deepEqual(dayRangeUtc("2026-12-18", 180), { from: "2026-12-17T21:00:00.000Z", to: "2026-12-18T21:00:00.000Z" });
  assert.equal(parseRuDate("что я ел вчера", TODAY), "2026-12-17");
  assert.equal(parseRuDate("позавчера", TODAY), "2026-12-16");
  assert.equal(parseRuDate("что я ел 16 декабря", TODAY), "2026-12-16");
  assert.equal(parseRuDate("16.12", TODAY), "2026-12-16");
  assert.equal(parseRuDate("25.12", TODAY), "2025-12-25");
  assert.equal(parseRuDate("2026-11-30", TODAY), "2026-11-30");
  assert.equal(parseRuDate("31.02", TODAY), null);
});

test("detects intents", () => {
  assert.deepEqual(detectIntent("Что я ел вчера?", TODAY), { kind: "history", date: "2026-12-17" });
  assert.deepEqual(detectIntent("история питания", TODAY), { kind: "history", date: null });
  assert.equal(detectIntent("какая у меня программа", TODAY).kind, "plan_show");
  assert.equal(detectIntent("моя тренировка", TODAY).kind, "plan_show");
  assert.equal(detectIntent("хочу сплит на неделю", TODAY).kind, "plan_generate");
  assert.equal(detectIntent("запомни мою программу: день 1 жим", TODAY).kind, "plan_set");
  assert.equal(detectIntent("замени жим в моей программе на отжимания", TODAY).kind, "plan_modify");
  assert.equal(detectIntent("гречка 200 г", TODAY).kind, "other");
});

test("nutrient tips are short and bounded", () => {
  const tips = nutrientTips({ kcal: 1000, protein: 50, fat: 30, carbs: 100 }, { kcal: 2800, protein: 180, fat: 70, carbs: 330 });
  assert.ok(tips.length >= 1 && tips.length <= 2);
  assert.match(tips[0], /белок/);
});

test("parsePlanJson validates and normalises", () => {
  const plan = parsePlanJson('```json\n{"title":"Фулбоди","days":[{"title":"A","exercises":[{"name":"Присед","sets":"3x5","rir":2}]}],"notes":"ok"}\n```');
  assert.ok(plan);
  assert.equal(plan!.days[0].exercises[0].sets, "3×5");
  assert.equal(plan!.days[0].exercises[0].rir, "2");
  assert.equal(parsePlanJson('{"off_topic": true}'), null);
  assert.throws(() => parsePlanJson('{"days":[]}'));
});

test("off-topic marker detection", () => {
  assert.equal(isOffTopic("OFF_TOPIC"), true);
  assert.equal(isOffTopic("Жим лёжа 3×8"), false);
});
