import test from "node:test";
import assert from "node:assert/strict";
import { calculateTargets } from "../src/nutrition.js";

test("calculates positive calorie and macro targets", () => {
  const t = calculateTargets({sex:"male",age:19,heightCm:177,weightKg:88,goal:"cut",activity:"moderate"});
  assert.ok(t.kcal > 1000 && t.kcal < 5000);
  assert.ok(t.protein > 0 && t.fat > 0 && t.carbs > 0);
  assert.ok(t.kcal < t.tdee);
});
test("rejects impossible anthropometry", () => {
  assert.throws(() => calculateTargets({sex:"male",age:8,heightCm:177,weightKg:88,goal:"cut",activity:"moderate"}));
});
