import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_LINE, detectPlanType, helpHtml, macrosFactTable, mainMenuHtml, profileScreenHtml,
  parseMeasurement, dayCloseReport
} from "../src/format.js";

function assertValidTelegramHtml(html: string) {
  const stack: string[] = [];
  for (const m of html.matchAll(/<(\/?)([a-z]+)>/g)) {
    assert.ok(["b", "pre", "blockquote", "code"].includes(m[2]), `unexpected tag ${m[2]}`);
    if (m[1]) assert.equal(stack.pop(), m[2], `bad closing ${m[0]}`);
    else stack.push(m[2]);
  }
  assert.deepEqual(stack, []);
  assert.doesNotMatch(html.replace(/<\/?(b|pre|blockquote|code)>/g, ""), /[<>]/, "raw < or > left unescaped");
}

test("main menu is factual and shows 3 actions", () => {
  const html = mainMenuHtml("<Ivan & Co>", true);
  assert.match(html, /FitBot/);
  assert.match(html, /<b>&lt;Ivan &amp; Co&gt;<\/b>|&lt;Ivan &amp; Co&gt;/);
  assert.match(html, /📊 Сегодня/);
  assert.match(html, /📈 Прогресс/);
  assert.match(html, /⚙️ Профиль/);
  assert.doesNotMatch(html, /молодец|отлично|так держать/i);
  assertValidTelegramHtml(html);
  const noProfile = mainMenuHtml("", false);
  assert.match(noProfile, /Профиль не заполнен/);
  assert.match(noProfile, /\/setprofile/);
});

test("profile screen shows data, norm and 2-line memo", () => {
  const html = profileScreenHtml({
    firstName: "Иван", age: 25, heightCm: 180, weightKg: 78.5, goal: "recomp",
    targets: { kcal: 2955, protein: 160, fat: 71, carbs: 419 },
    eaten: { kcal: 1850, protein: 120, fat: 48, carbs: 210 },
    planType: "-",
    firstWeight: { kg: 81, at: "2026-12-01T08:00:00Z" }, lastWeight: { kg: 78.5, at: "2026-12-18T08:00:00Z" },
    weighIns: 3, offsetMin: 240
  });
  assertValidTelegramHtml(html);
  assert.match(html, /Профиль/);
  assert.match(html, /Иван/);
  assert.match(html, /2955/);
  assert.match(html, /вес 88\.4 талия 84/);
  assert.match(html, /\/setprofile/);
  assert.doesNotMatch(html, /молодец|отлично|так держать/i);
});

test("macros table fits phone width", () => {
  const t = macrosFactTable({ kcal: 1850, protein: 120, fat: 48, carbs: 210 }, { kcal: 2955, protein: 160, fat: 71, carbs: 419 });
  assert.ok(t.split("\n").every(l => l.length <= MAX_LINE));
  assert.match(t, /1850/);
  assert.match(t, /2955/);
});

test("parseMeasurement supports weight and waist", () => {
  assert.deepEqual(parseMeasurement("вес 88.4"), { weightKg: 88.4, waistCm: null });
  assert.deepEqual(parseMeasurement("вес 88.4 талия 84"), { weightKg: 88.4, waistCm: 84 });
  assert.deepEqual(parseMeasurement("замер 88,4 84"), { weightKg: 88.4, waistCm: 84 });
  assert.equal(parseMeasurement("сколько вес"), null);
  assert.equal(parseMeasurement("вес 2"), null);
});

test("dayCloseReport is factual with deviation and tomorrow action", () => {
  const r = dayCloseReport({ kcal: 2500, protein: 120, fat: 90, carbs: 260 }, { kcal: 2200, protein: 160, fat: 70, carbs: 250 }, "18.12");
  assert.match(r, /Итог дня/);
  assert.match(r, /2500 \/ 2200/);
  assert.match(r, /Факты/);
  assert.match(r, /Что поправить завтра/);
  assert.doesNotMatch(r, /молодец|отлично|так держать/i);
});

test("detectPlanType still works", () => {
  assert.equal(detectPlanType(null, false), "Не выбрана");
});
