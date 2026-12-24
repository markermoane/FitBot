import test from "node:test";
import assert from "node:assert/strict";
Object.assign(process.env, {
  FIT_BOT_TOKEN: process.env.FIT_BOT_TOKEN || "123456:TEST_TOKEN_TEST_TOKEN_TEST",
  ALLOWED_USER_ID: process.env.ALLOWED_USER_ID || "1",
  GEMINI_API_KEY: process.env.GEMINI_API_KEY || "test-gemini-key",
});
const { parseFoodJson, parseFoodAssessmentJson, assessmentToMeal, optionToItem } = await import("../src/vision.js");

test("parses Gemini JSON wrapped in markdown fences", () => {
  const food = parseFoodJson('```json\n{"name":"гречка","grams":200,"kcal":220,"protein":8,"fat":2,"carbs":42,"confidence":"medium"}\n```');
  assert.equal(food.name, "гречка");
  assert.equal(food.grams, 200);
  assert.equal(food.kcal, 220);
});
test("rejects missing nutrition fields", () => {
  assert.throws(() => parseFoodJson('{"name":"еда","kcal":100}'));
});

test("parses confident assessment in new format", () => {
  const a = parseFoodAssessmentJson('{"is_confident":true,"clarification_text":"","options":[{"name":"Гречка","weight_g":200,"kcal":220,"p":8,"f":2,"c":42}]}');
  assert.equal(a.isConfident, true);
  assert.equal(a.options.length, 1);
  assert.equal(a.options[0].name, "Гречка");
  assert.equal(a.options[0].weight_g, 200);
  const meal = assessmentToMeal(a);
  assert.equal(meal.items[0].grams, 200);
  assert.equal(meal.items[0].protein, 8);
});

test("parses not-confident assessment with 2-3 options", () => {
  const a = parseFoodAssessmentJson('{"is_confident":false,"clarification_text":"Какой суп и какой вес?","options":[{"name":"Куриный суп","weight_g":300,"kcal":120,"p":10,"f":4,"c":8},{"name":"Борщ","weight_g":300,"kcal":150,"p":6,"f":5,"c":18}]}');
  assert.equal(a.isConfident, false);
  assert.match(a.clarificationText, /суп/i);
  assert.equal(a.options.length, 2);
});

test("accepts legacy items format as confident", () => {
  const a = parseFoodAssessmentJson('{"items":[{"name":"Рис","grams":150,"kcal":195,"protein":4,"fat":0.5,"carbs":42}],"advice":"ок"}');
  assert.equal(a.isConfident, true);
  assert.equal(a.options[0].name, "Рис");
  assert.equal(a.options[0].p, 4);
});

test("optionToItem converts option to food item", () => {
  const item = optionToItem({ name: "Кофе латте", weight_g: 250, kcal: 150, p: 8, f: 6, c: 16 });
  assert.equal(item.grams, 250);
  assert.equal(item.kcal, 150);
  assert.equal(item.carbs, 16);
});
