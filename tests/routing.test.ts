import test from "node:test";
import assert from "node:assert/strict";
import {
  detectIntent, escapeHtml, hasFoodAmount, htmlToPlain, isAnalysisText, isFoodMentionText, mealDateFromText, safeHtml
} from "../src/format.js";
Object.assign(process.env, {
  FIT_BOT_TOKEN: process.env.FIT_BOT_TOKEN || "123456:TEST_TOKEN_TEST_TOKEN_TEST",
  ALLOWED_USER_ID: process.env.ALLOWED_USER_ID || "1",
  GEMINI_API_KEY: process.env.GEMINI_API_KEY || "test-gemini-key",
});
const { isNotFoodMeal, isOverloaded, parseFoodJson, parseMealJson } = await import("../src/vision.js");

const TODAY = "2026-12-18";
const MEAL_TEXT = "я за вчера съел пельмени 400г Фарш 400г И макароны грам 500 было рис грамм 500 анализи";

test("escapes lab reference «< 161»", () => {
  assert.equal(escapeHtml("Эстрадиол 101 пмоль/л (< 161)"), "Эстрадиол 101 пмоль/л (&lt; 161)");
  const out = safeHtml("Итог:\n<pre>Эстрадиол | 101 | < 161 | ✓\nТестост. | 24.14 | 8-29 | ✓</pre>\n**Вывод** & шаги > 2");
  assert.match(out, /^Итог:\n<pre>Эстрадиол \| 101 \| &lt; 161 \| ✓/);
  assert.match(out, /<\/pre>\nВывод &amp; шаги &gt; 2$/);
  assert.equal((out.match(/</g) ?? []).length, 2, "only <pre> and </pre> stay as raw tags");
});

test("safeHtml drops unbalanced or foreign tags", () => {
  assert.equal(safeHtml("<pre>a < b"), "a &lt; b");
  assert.equal(safeHtml("<b>x</b>"), "&lt;b&gt;x&lt;/b&gt;");
  assert.equal(htmlToPlain("<pre>&lt; 161 &amp;</pre>"), "< 161 &");
});

test("food with grams plus «анализ» is a meal, not an analysis", () => {
  assert.equal(hasFoodAmount(MEAL_TEXT), true);
  assert.equal(isAnalysisText(MEAL_TEXT), false);
  assert.equal(isAnalysisText("гречка 200 г, мой анализ крови позже"), false);
  assert.equal(detectIntent(MEAL_TEXT, TODAY).kind, "other", "must not become a history request");
});

test("single dish name without grams is a food mention, not a coach question", () => {
  assert.equal(isFoodMentionText("СУП"), true);
  assert.equal(isFoodMentionText("борщ"), true);
  assert.equal(isFoodMentionText("кофе"), true);
  assert.equal(isFoodMentionText("бутерброд"), true);
  assert.equal(isFoodMentionText("банан"), true);
  assert.equal(isFoodMentionText("можно ли суп?"), false);
  assert.equal(isFoodMentionText("сколько калорий в супе?"), false);
  assert.equal(isFoodMentionText("что лучше на ужин?"), false);
  assert.equal(isFoodMentionText("расскажи про белок"), false);
  assert.equal(isFoodMentionText("привет"), false);
});

test("medical text without amounts is an analysis", () => {
  assert.equal(isAnalysisText("Тестостерон 24.14 нмоль/л, эстрадиол 101, пролактин 232"), true);
  assert.equal(isAnalysisText("разбери мои анализы"), true);
  assert.equal(isAnalysisText("АЛТ 35, АСТ 28"), true);
  assert.equal(isAnalysisText("пластырь"), false, "«аст» inside a word does not count");
});

test("meal date: вчера / DD.MM / default today", () => {
  assert.equal(mealDateFromText(MEAL_TEXT, TODAY), "2026-12-17");
  assert.equal(mealDateFromText("16.12 съел рис 200г", TODAY), "2026-12-16");
  assert.equal(mealDateFromText("рис 1.5 кг", TODAY), TODAY, "decimal weight is not a date");
  assert.equal(mealDateFromText("гречка 200 г", TODAY), TODAY);
});

test("parseMealJson handles several items and sloppy JSON", () => {
  const meal = parseMealJson('Вот ответ:\n```json\n{"items":[{"name":"Пельмени","grams":400,"kcal":1100,"protein":48,"fat":56,"carbs":104},{"name":"Рис","grams":500,"kcal":650,"protein":13,"fat":2,"carbs":143,},],"advice":"Добавь овощи"}\n```');
  assert.equal(meal.items.length, 2);
  assert.equal(meal.items[1].name, "Рис");
  assert.equal(meal.advice, "Добавь овощи");
  assert.equal(parseMealJson('{"name":"гречка","grams":200,"kcal":220,"protein":8,"fat":2,"carbs":42}').items.length, 1);
  assert.equal(isNotFoodMeal(parseMealJson('{"items":[{"name":"NOT_FOOD","grams":null,"kcal":0,"protein":0,"fat":0,"carbs":0}]}')), true);
  assert.equal(parseFoodJson('{"name":"x","kcal":1,"protein":1,"fat":1,"carbs":1,}').kcal, 1);
});

test("detects Gemini overload errors", () => {
  assert.equal(isOverloaded(new Error('{"error":{"code":503,"message":"This model is currently experiencing high demand.","status":"UNAVAILABLE"}}')), true);
  assert.equal(isOverloaded(new Error("Expected double-quoted property name in JSON at position 111")), false);
});
