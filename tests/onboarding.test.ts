import test from "node:test";
import assert from "node:assert/strict";

import { calcOnboardingTargets, parseOnboardingMetrics } from "../src/format.js";
import { getOffsetMin, localDateTime } from "../src/cron.js";

test("parseOnboardingMetrics parses common formats", () => {
  assert.deepEqual(parseOnboardingMetrics("25 178 82"), { age: 25, heightCm: 178, weightKg: 82 });
  assert.deepEqual(parseOnboardingMetrics("24, 180, 85"), { age: 24, heightCm: 180, weightKg: 85 });
  assert.deepEqual(parseOnboardingMetrics("24-180-85"), { age: 24, heightCm: 180, weightKg: 85 });
  assert.equal(parseOnboardingMetrics("1 2"), null);
  assert.equal(parseOnboardingMetrics("10 180 80"), null);
});

test("calcOnboardingTargets gives deficit/surplus and protein by goal", () => {
  const cut = calcOnboardingTargets({ sex: "male", age: 25, heightCm: 180, weightKg: 85, goal: "cut", activity: "medium" });
  const recomp = calcOnboardingTargets({ sex: "male", age: 25, heightCm: 180, weightKg: 85, goal: "recomp", activity: "medium" });
  const bulk = calcOnboardingTargets({ sex: "male", age: 25, heightCm: 180, weightKg: 85, goal: "bulk", activity: "medium" });

  assert.ok(cut.kcal < recomp.kcal);
  assert.ok(recomp.kcal < bulk.kcal);
  assert.ok(cut.protein >= 160); // ~2g/kg
  assert.ok(recomp.protein >= 160);
  assert.ok(bulk.protein >= 150);
  assert.ok(cut.fat > 0 && cut.carbs >= 0);
});

test("cron timezone mapping respects user timezone", () => {
  assert.equal(getOffsetMin("Europe/Samara"), 240);
  assert.equal(getOffsetMin("Europe/Moscow"), 180);
  assert.equal(getOffsetMin("Asia/Vladivostok"), 600);
  // 00:30 UTC in Moscow (UTC+3) is 03:30 local, in Vladivostok (UTC+10) is 10:30 local
  const d = new Date("2026-03-22T00:30:00Z");
  assert.equal(localDateTime(d, getOffsetMin("Europe/Moscow")).hour, 3);
  assert.equal(localDateTime(d, getOffsetMin("Asia/Vladivostok")).hour, 10);
});
