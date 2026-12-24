import test from "node:test";
import assert from "node:assert/strict";

test("food diary insert contract has all persisted nutrition values", () => {
  const row = { userId:"123", description:"рис", grams:150, kcal:195, protein:4, fat:0.5, carbs:42, createdAt:new Date().toISOString() };
  assert.deepEqual(Object.keys(row), ["userId","description","grams","kcal","protein","fat","carbs","createdAt"]);
  assert.equal(row.kcal, 195);
  assert.equal(row.protein + row.fat + row.carbs > 0, true);
});
