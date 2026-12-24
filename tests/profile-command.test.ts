import test from "node:test";
import assert from "node:assert/strict";

import { parseProfileCommand } from "../src/format.js";

test("parseProfileCommand supports multiline form", () => {
  const p = parseProfileCommand(`/profile
Имя: Иван
Возраст: 25
Рост: 180
Вес: 80
Цель: рекомпозиция
Программа: PPL 4 дня
КБЖУ: авто
Веса: жим 80, присед 100`);
  assert.ok(p);
  assert.equal(p?.name, "Иван");
  assert.equal(p?.age, 25);
  assert.equal(p?.heightCm, 180);
  assert.equal(p?.weightKg, 80);
  assert.equal(p?.goal, "recomp");
  assert.equal(p?.programName, "PPL 4 дня");
  assert.equal(p?.autoKbju, true);
  assert.equal(p?.baseWeights, "жим 80, присед 100");
});

test("parseProfileCommand supports partial multiline update and manual kbju", () => {
  const p = parseProfileCommand(`/profile
Цель: сушка
КБЖУ: 2600/180/75/300`);
  assert.ok(p);
  assert.equal(p?.goal, "cut");
  assert.equal(p?.targetKcal, 2600);
  assert.equal(p?.targetProtein, 180);
  assert.equal(p?.targetFat, 75);
  assert.equal(p?.targetCarbs, 300);
  assert.equal(p?.name, null);
  assert.equal(p?.autoKbju, false);
});

test("parseProfileCommand keeps legacy dash format compatible", () => {
  const p = parseProfileCommand("/profile Иван - 25 - 80 - 180 - PPL 4 дня - 2800/180/80/320 - жим 80 присед 100 тяга 120");
  assert.ok(p);
  assert.equal(p?.name, "Иван");
  assert.equal(p?.age, 25);
  assert.equal(p?.weightKg, 80);
  assert.equal(p?.heightCm, 180);
  assert.equal(p?.programName, "PPL 4 дня");
  assert.equal(p?.targetKcal, 2800);
  assert.equal(p?.targetProtein, 180);
  assert.equal(p?.targetFat, 80);
  assert.equal(p?.targetCarbs, 320);
  assert.equal(p?.baseWeights, "жим 80 присед 100 тяга 120");
});
