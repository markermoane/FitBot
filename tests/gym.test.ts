import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_LINE, adjustDayForCheckin, findRepRange, isCheckinRequest, isProgressRequest, needsLighterDay,
  nextTarget, parseCheckin, parseSetLog, pickTodayDay, progressReport, proteinReminderText,
  proteinShortfall, tonnage, workoutLogTable, type WorkoutPlan
} from "../src/format.js";

test("parses gym set lines", () => {
  assert.deepEqual(parseSetLog("жим 90 на 8, 8, 7"), { exercise: "жим", weightKg: 90, reps: [8, 8, 7] });
  assert.deepEqual(parseSetLog("присед 100 6 6 5"), { exercise: "присед", weightKg: 100, reps: [6, 6, 5] });
  assert.deepEqual(parseSetLog("Тяга верхнего блока 65х10,10,9"), { exercise: "тяга верхнего блока", weightKg: 65, reps: [10, 10, 9] });
  assert.deepEqual(parseSetLog("жим 92,5кг x 8 8 7"), { exercise: "жим", weightKg: 92.5, reps: [8, 8, 7] });
});

test("does not treat food, check-ins or questions as sets", () => {
  for (const t of ["гречка 200 г", "рис 150г 2", "самочувствие 3/5", "вес 80 5", "как жать 100?", "жим лёжа"]) {
    assert.equal(parseSetLog(t), null, t);
  }
});

test("tonnage and progress vs previous log", () => {
  const cur = { exercise: "жим", weightKg: 90, reps: [8, 8, 7] };
  assert.equal(tonnage(cur), 2070);
  const lines = progressReport(cur, { weightKg: 90, reps: [8, 8, 6] }, null);
  assert.equal(lines[0], "Прошлый раз: 90 кг × 8,8,6 (1980 кг)");
  assert.equal(lines[1], "Сегодня: 90 кг × 8,8,7 (2070 кг, +90 кг)");
  assert.match(lines[2], /Δ вес ±0 кг, Δ повторы \+1/);
  assert.equal(lines[3], "На следующую тренировку: цель 90 кг × 8,8,8, затем поднимай до 92.5 кг.");
  assert.match(progressReport(cur, null, null)[0], /первая запись/);
});

test("double progression adds weight when every set hits the top of the range", () => {
  const t = nextTarget({ exercise: "жим", weightKg: 90, reps: [8, 8, 8] }, { min: 6, max: 8 });
  assert.equal(t.weightKg, 92.5);
  assert.deepEqual(t.reps, [6, 6, 6]);
  assert.equal(nextTarget({ exercise: "сгибания", weightKg: 12, reps: [12, 12] }, null).weightKg, 13);
  const plan: WorkoutPlan = { title: "", notes: "", days: [{ title: "Верх", exercises: [{ name: "Жим лёжа", sets: "3×6-8", rir: "2" }] }] };
  assert.deepEqual(findRepRange(plan, "жим"), { min: 6, max: 8 });
});

test("progress request and log table width", () => {
  assert.equal(isProgressRequest("мои веса"), true);
  assert.equal(isProgressRequest("Прогресс в зале"), true);
  assert.equal(isProgressRequest("прогресс в похудении какой?"), false);
  const t = workoutLogTable([{ exercise: "тяга верхнего блока", weightKg: 65, reps: [10, 10, 9], createdAt: "2026-12-18T10:00:00Z" }], 240);
  assert.ok(t.split("\n").every(l => l.length <= MAX_LINE), t);
  assert.match(t, /18\.12/);
});

test("check-in parsing", () => {
  assert.equal(isCheckinRequest("чек-ин сон 4"), true);
  assert.equal(isCheckinRequest("Самочувствие 3/5"), true);
  assert.equal(isCheckinRequest("чекинь"), false);
  const a = parseCheckin("4 5 2")!;
  assert.deepEqual([a.sleep, a.energy, a.soreness, a.pain], [4, 5, 2, false]);
  assert.equal(needsLighterDay(a), false);
  const b = parseCheckin("чекин сон 4 энергия 5 крепатура 2")!;
  assert.deepEqual([b.sleep, b.energy, b.soreness], [4, 5, 2]);
  const c = parseCheckin("самочувствие 3/5, не выспался, тянет плечо")!;
  assert.equal(c.sleep, 2);
  assert.equal(c.pain, true);
  assert.equal(c.bodyPart, "плечо");
  assert.equal(needsLighterDay(c), true);
  assert.equal(parseCheckin("чекин"), null);
});

test("lighter day: −1 set on base lifts, RIR 3, shoulder swap", () => {
  const day = { title: "Верх А", exercises: [
    { name: "Жим лёжа", sets: "3×6-8", rir: "2" },
    { name: "Тяга верхнего блока", sets: "3×8-10", rir: "2" },
    { name: "Сгибания на бицепс", sets: "2×10-12", rir: "1" }
  ] };
  const { day: d, notes } = adjustDayForCheckin(day, parseCheckin("самочувствие 3/5, тянет плечо")!);
  assert.equal(d.exercises[0].sets, "2×6-8");
  assert.equal(d.exercises[0].name, "⚠ Жим лёжа");
  assert.equal(d.exercises[1].sets, "2×8-10");
  assert.equal(d.exercises[2].sets, "2×10-12", "isolation keeps its sets");
  assert.ok(d.exercises.every(e => e.rir === "3"));
  assert.equal(notes.length, 1);
  assert.match(notes[0], /нейтральным хватом/);
});

test("picks today's plan day from recent logs", () => {
  const plan: WorkoutPlan = { title: "", notes: "", days: [
    { title: "Верх", exercises: [{ name: "Жим лёжа", sets: "3×8", rir: "2" }] },
    { title: "Низ", exercises: [{ name: "Присед", sets: "3×6", rir: "2" }] }
  ] };
  assert.equal(pickTodayDay(plan, [], "2026-12-18"), 0);
  assert.equal(pickTodayDay(plan, [{ exercise: "жим", date: "2026-12-16" }], "2026-12-18"), 1);
  assert.equal(pickTodayDay(plan, [{ exercise: "присед", date: "2026-12-18" }, { exercise: "жим", date: "2026-12-16" }], "2026-12-18"), 1);
});

test("cron: remind only active users short by ≥35 g protein", () => {
  assert.equal(proteinShortfall(100, 160, 3), 60);
  assert.equal(proteinShortfall(130, 160, 3), null, "30 g short is below threshold");
  assert.equal(proteinShortfall(0, 160, 0), null, "no food logged today → no reminder");
  assert.equal(proteinShortfall(125, 160, 1), 35);
  const msg = proteinReminderText(60);
  assert.match(msg, /осталось 60 г/);
  assert.equal(msg.split("\n").filter(l => /^\d\./.test(l)).length, 2);
});

import { parseSetLines, sessionTable, sessionTargets } from "../src/format.js";

test("parses a multi-line gym message", () => {
  const r = parseSetLines("жим 105 на 6\nтяга верхнего блока 80 на 6\r\nжим в хамере 160 на 6")!;
  assert.deepEqual(r.sets, [
    { exercise: "жим", weightKg: 105, reps: [6] },
    { exercise: "тяга верхнего блока", weightKg: 80, reps: [6] },
    { exercise: "жим в хамере", weightKg: 160, reps: [6] }
  ]);
  assert.deepEqual(r.skipped, []);
  assert.deepEqual(parseSetLines("жим 105 на 6, 6, 5")!.sets[0].reps, [6, 6, 5]);
  assert.deepEqual(parseSetLines("жим 105 6х3")!.sets[0].reps, [6, 6, 6]);
  assert.deepEqual(parseSetLines("Грудь сегодня\nжим 92,5 кг на 8")!, { sets: [{ exercise: "жим", weightKg: 92.5, reps: [8] }], skipped: ["Грудь сегодня"] });
  assert.equal(parseSetLines("гречка 200 г\nжим 100 на 5"), null, "food grams → not a gym log");
  assert.equal(parseSetLines("как прогрессировать в жиме?"), null);
});

test("session table and targets", () => {
  const rows = [
    { set: { exercise: "жим", weightKg: 105, reps: [7] }, prevTonnage: 630, range: null },
    { set: { exercise: "тяга верхнего блока", weightKg: 80, reps: [6, 6, 6] }, prevTonnage: null, range: { min: 6, max: 8 } }
  ];
  const t = sessionTable(rows);
  assert.ok(t.split("\n").every(l => l.length <= MAX_LINE), t);
  assert.match(t, /жим\s*\|  105\|7\s*\|  735\| \+105/);
  assert.match(t, /нов\./);
  assert.match(t, /Итого.*2175/);
  assert.match(sessionTargets(rows), /жим 105×8 · тяга верхнего блока 80×7,7,7/);
});
