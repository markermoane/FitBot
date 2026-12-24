import test from "node:test";
import assert from "node:assert/strict";
import { renderMainBannerPng, renderMenuBannerPng, renderMainCardPng, renderCommandHintPng, renderTodayCardPng, renderProgressCardPng, trimCaption } from "../src/cards.js";

function isPng(buf: Buffer): boolean {
  return buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
}

test("main/menu banners render to PNG buffers with text rendered", async () => {
  const main = await renderMainBannerPng();
  const menu = await renderMenuBannerPng();
  assert.ok(isPng(main));
  assert.ok(isPng(menu));
  // With real fonts rendered, files should be much larger than an empty frame.
  assert.ok(main.length > 20000);
  assert.ok(menu.length > 20000);
});

test("today card renders to PNG buffer", async () => {
  const png = await renderTodayCardPng({
    dateLabel: "21.03",
    eaten: { kcal: 1850, protein: 120, fat: 60, carbs: 210 },
    target: { kcal: 2600, protein: 180, fat: 80, carbs: 300 },
    summary: "Ккал 1850/2600 (-750), Б 120/180",
    foods: ["Овсянка 80 г — 300 ккал", "Курица 150 г — 240 ккал"]
  });
  assert.ok(isPng(png));
  assert.ok(png.length > 20000);
});

test("progress card renders to PNG buffer", async () => {
  const png = await renderProgressCardPng({
    dateLabel: "21.03",
    weightKg: 88.4,
    prevWeightKg: 89.1,
    waistCm: 84,
    prevWaistCm: 85,
    exercises: [
      { name: "жим лёжа", weightKg: 80, reps: "8,8,7" },
      { name: "присед", weightKg: 100, reps: "6,6,6" }
    ],
    weightHistory: [
      { dateLabel: "01.03", weightKg: 91.0 },
      { dateLabel: "10.03", weightKg: 89.8 },
      { dateLabel: "21.03", weightKg: 88.4 }
    ]
  });
  assert.ok(isPng(png));
  assert.ok(png.length > 20000);
});

test("trimCaption keeps caption within Telegram limit", async () => {
  const short = "hello";
  assert.equal(trimCaption(short, 1024), short);
  const long = "a".repeat(2000);
  const trimmed = trimCaption(long, 1024);
  assert.ok(trimmed.length <= 1024);
  assert.ok(trimmed.endsWith("…"));
});

test("trimCaption avoids broken html tag ending", async () => {
  const s = "hello <b>bold";
  const t = trimCaption(s, 8); // cuts inside tag opening/unfinished tag
  assert.ok(t.length <= 8);
  assert.ok(!t.includes("<b"));
});

test("main profile card renders with user data", async () => {
  const png = await renderMainCardPng({
    name: "Иван", age: 25, heightCm: 180, weightKg: 80, goal: "recomp",
    programName: "PPL", kcal: 2800, protein: 180, fat: 80, carbs: 320,
    baseWeights: "жим 80 присед 100 тяга 120"
  });
  assert.ok(isPng(png));
  assert.ok(png.length > 20000);
});

test("command hint card renders", async () => {
  const png = await renderCommandHintPng("Профиль", "Заполни одной строкой", "/profile Иван - 25 - 80 - 180 - PPL - 2800 - жим 80");
  assert.ok(isPng(png));
  assert.ok(png.length > 20000);
});
