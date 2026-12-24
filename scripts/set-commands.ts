import "dotenv/config";
import { Api } from "grammy";

// Registers the command menu and bot descriptions in Telegram.
// Run: npm run commands:set

const token = process.env.FIT_BOT_TOKEN;
if (!token) throw new Error("Нужен FIT_BOT_TOKEN");

const api = new Api(token);

const commands = [
  { command: "start", description: "Главный экран" },
  { command: "profile", description: "Профиль: /profile имя - возраст - вес - рост - программа - кбжу - веса" },
  { command: "plan_train", description: "План тренировок (Gemini)" },
  { command: "plan_food", description: "План питания под КБЖУ (Gemini)" },
  { command: "save_train", description: "Сохранить план тренировки (текст/фото)" },
  { command: "save_food", description: "Сохранить рацион (текст/фото)" },
  { command: "del_food", description: "Удалить еду за сегодня" },
  { command: "today", description: "Сегодня: план/факт КБЖУ" },
  { command: "progress", description: "Прогресс: замеры и рабочие веса" },
  { command: "pings", description: "Пинки тренера: вкл/выкл" },
  { command: "sub", description: "Подписка и оплата" },
  { command: "clear", description: "Очистить чат и открыть главный экран" },
  { command: "support", description: "Поддержка: FAQ и связь" }
];

const description = [
  "FitBot — дневник питания и тренировок.",
  "Команды: /profile, /plan_train, /plan_food, /save_train, /save_food, /del_food, /today, /progress.",
  "Еда и замеры — обычным сообщением. Стиль: факты и цифры."
].join("\n");

const shortDescription = "КБЖУ, тренировки, прогресс. Факты и цифры.";

for (const language_code of [undefined, "ru"] as const) {
  const lang = language_code ? { language_code } : {};
  await api.setMyCommands(commands, lang);
  await api.setMyDescription(description, lang);
  await api.setMyShortDescription(shortDescription, lang);
}

const check = await api.getMyCommands({ language_code: "ru" });
console.log(`Команд в меню: ${check.length}`);
