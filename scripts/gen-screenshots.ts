// Генерирует скриншоты карточек FitBot с демо-данными для README.
// Запуск: npm run screenshots
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  renderMainCardPng,
  renderMenuBannerPng,
  renderTodayCardPng,
  renderProgressCardPng,
  renderPlanCardsPng,
  renderAiCoachCardPng,
  renderSubscriptionCardPng,
  renderPingsCardPng,
  renderSupportCardPng,
} from "../src/cards.js";

const outDir = resolve(import.meta.dirname, "..", "docs", "screenshots");
mkdirSync(outDir, { recursive: true });

function save(name: string, buf: Buffer) {
  const file = resolve(outDir, name);
  writeFileSync(file, buf);
  console.log("saved", name);
}

save(
  "01-profile.png",
  await renderMainCardPng({
    name: "Алексей",
    age: 28,
    heightCm: 180,
    weightKg: 82.4,
    goal: "cut",
    programName: "PPL 3 дня",
    kcal: 2400,
    protein: 180,
    fat: 75,
    carbs: 280,
    baseWeights: "Жим 90, присед 120, тяга 140",
  }),
);

save("02-menu.png", await renderMenuBannerPng());

save(
  "03-today.png",
  await renderTodayCardPng({
    dateLabel: "24 декабря",
    eaten: { kcal: 1720, protein: 142, fat: 52, carbs: 185 },
    target: { kcal: 2400, protein: 180, fat: 75, carbs: 280 },
    summary: "Демо-дневник",
    foods: [
      "Овсянка с ягодами — 320 ккал",
      "Куриная грудка с рисом — 540 ккал",
      "Творог 5% 200 г — 240 ккал",
      "Протеиновый коктейль — 160 ккал",
      "Яблоко и миндаль — 210 ккал",
    ],
  }),
);

save(
  "04-progress.png",
  await renderProgressCardPng({
    dateLabel: "24 декабря",
    weightKg: 82.4,
    prevWeightKg: 83.1,
    waistCm: 88,
    prevWaistCm: 90,
    exercises: [
      { name: "Жим лёжа", weightKg: 90, reps: "5×5" },
      { name: "Присед", weightKg: 120, reps: "5×5" },
      { name: "Становая тяга", weightKg: 140, reps: "3×5" },
      { name: "Подтягивания", weightKg: 10, reps: "4×8" },
    ],
    weightHistory: [
      { dateLabel: "03.11", weightKg: 86.2 },
      { dateLabel: "10.11", weightKg: 85.4 },
      { dateLabel: "17.11", weightKg: 84.8 },
      { dateLabel: "24.11", weightKg: 84.1 },
      { dateLabel: "01.12", weightKg: 83.6 },
      { dateLabel: "08.12", weightKg: 83.1 },
      { dateLabel: "15.12", weightKg: 82.7 },
      { dateLabel: "22.12", weightKg: 82.4 },
    ],
  }),
);

const trainPlan = [
  "День 1 - Верх",
  "1. Жим штанги лёжа 4x6-8",
  "Подходы: 4, повтор: 6-8, отдых 2-3 мин, RIR 2",
  "2. Тяга верхнего блока 4x8-10",
  "Подходы: 4, повтор: 8-10, отдых 2 мин, RIR 2",
  "3. Жим гантелей сидя 3x8-10",
  "Подходы: 3, повтор: 8-10, отдых 90 сек, RIR 2",
  "",
  "День 2 - Низ",
  "1. Присед со штангой 4x6-8",
  "Подходы: 4, повтор: 6-8, отдых 2-3 мин, RIR 2",
  "2. Румынская тяга 3x8-10",
  "Подходы: 3, повтор: 8-10, отдых 2 мин, RIR 2",
  "3. Выпады 3x10 на ногу",
  "Подходы: 3, повтор: 10, отдых 90 сек, RIR 2",
  "",
  "День 3 - Верх / руки",
  "1. Подтягивания 4x8-10",
  "Подходы: 4, повтор: 8-10, отдых 2 мин, RIR 2",
  "2. Жим гантелей на наклонной 4x8-10",
  "Подходы: 4, повтор: 8-10, отдых 2 мин, RIR 2",
  "3. Трицепс на блоке 3x12-15",
  "Подходы: 3, повтор: 12-15, отдых 60 сек, RIR 1-2",
].join("\n");

const foodPlan = [
  "Завтрак",
  "1. Овсянка на молоке 80 г — 320 ккал, Б 12 / Ж 7 / У 52",
  "2. Банан 120 г — 110 ккал, Б 1 / Ж 0 / У 27",
  "",
  "Обед",
  "1. Куриная грудка 200 г — 330 ккал, Б 62 / Ж 7 / У 0",
  "2. Рис 180 г — 230 ккал, Б 5 / Ж 1 / У 50",
  "3. Овощной салат — 90 ккал, Б 2 / Ж 6 / У 7",
  "",
  "Ужин",
  "1. Творог 5% 250 г — 300 ккал, Б 42 / Ж 12 / У 6",
  "2. Гречка 150 г — 170 ккал, Б 6 / Ж 1 / У 34",
  "3. Яблоко 180 г — 90 ккал, Б 0 / Ж 0 / У 22",
].join("\n");

const trainCards = await renderPlanCardsPng({ kind: "train", planText: trainPlan });
trainCards.forEach((buf, i) => save(`05-plan-train${i ? `-${i + 1}` : ""}.png`, buf));

const foodCards = await renderPlanCardsPng({ kind: "food", planText: foodPlan });
foodCards.forEach((buf, i) => save(`06-plan-food${i ? `-${i + 1}` : ""}.png`, buf));

save("07-ai-coach.png", await renderAiCoachCardPng());

save(
  "08-subscription.png",
  await renderSubscriptionCardPng({
    status: "PRO активен",
    line1: "AI-коуч без дневного лимита",
    line2: "Планы тренировок и питания",
    line3: "Осталось 24 дня",
    price: "250 ₽ / 390 ₽",
  }),
);

save("09-pings.png", await renderPingsCardPng({ enabled: true, timezone: "Europe/Samara" }));

save("10-support.png", await renderSupportCardPng());

console.log("Done →", outDir);
