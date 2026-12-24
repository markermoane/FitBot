import { GoogleGenAI } from "@google/genai";
import type { WorkoutPlan } from "./format.js";
import { env } from "./config.js";

export const OFF_TOPIC_MARK = "OFF_TOPIC";
export const isOffTopic = (answer: string) => answer.toUpperCase().includes(OFF_TOPIC_MARK);
export const NOT_FOOD = "NOT_FOOD";

const TOPIC_RULE = `Тематика бота: ТОЛЬКО тренировки, спорт, фитнес, питание, КБЖУ, добавки, сон, восстановление, здоровье, медицинские анализы и состав тела. Если запрос не относится к этим темам (астрономия, политика, программирование, общие знания, развлечения и т.п.) — ответь ровно одним словом ${"OFF_TOPIC"} и больше ничего.`;

/** Plain-language rule shared by the coach and lab explanations. */
export const PLAIN_RULE = `Стиль: объясняй простыми словами, как умный наставник объясняет другу за чаем. Без академического жаргона и канцелярита, короткие предложения, живые бытовые примеры. Если без термина не обойтись (RIR, профицит, дефицит, ферритин, гликоген, гипертрофия и т.п.) — сразу расшифруй его примером из жизни. Пример: «2 RIR — это когда останавливаешься за 2 повтора до полного отказа: мог бы выжать 10 раз, но ставишь штангу на 8-м». Ещё пример: «тоннаж — сколько всего килограммов ты поднял в упражнении: 90 кг × (8+8+7) повторов = 2070 кг». Ещё пример: «ферритин — это запас железа в организме, как бензин в баке: гемоглобин может быть в норме, а бак уже почти пустой».`;

export type DialogTurn = { role: "user" | "assistant"; content: string };

/** Gemini contents: previous turns (user/model, same-role turns merged) followed by the new prompt. */
export function buildChatContents(history: DialogTurn[], prompt: string) {
  const contents: { role: "user" | "model"; parts: { text: string }[] }[] = [];
  for (const m of history) {
    const role = m.role === "assistant" ? "model" : "user";
    const text = m.content.trim();
    if (!text) continue;
    const last = contents[contents.length - 1];
    if (last?.role === role) last.parts[0].text += `\n${text}`;
    else contents.push({ role, parts: [{ text }] });
  }
  // Gemini expects the conversation to start with a user turn.
  while (contents[0]?.role === "model") contents.shift();
  const last = contents[contents.length - 1];
  if (last?.role === "user") last.parts[0].text += `\n\n${prompt}`;
  else contents.push({ role: "user", parts: [{ text: prompt }] });
  return contents;
}

export type FoodEstimate = {
  name: string;
  grams: number | null;
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
  confidence: "low" | "medium" | "high";
  advice: string;
  sources: string[];
};

// ---------- food assessment (LLM clarification contract) ----------

/** One candidate for an unclear food: name, weight and its macros. */
export type FoodOption = {
  name: string;
  weight_g: number;
  kcal: number;
  p: number;
  f: number;
  c: number;
};

/** Result of the food-analysis LLM call. */
export type FoodAssessment = {
  isConfident: boolean;
  clarificationText: string;
  options: FoodOption[];
};

/** Parse model JSON: strips ``` fences, surrounding prose and trailing commas. */
export function parseJsonLoose(raw: string): any {
  let clean = raw.replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "").trim();
  const first = clean.search(/[{[]/);
  const last = Math.max(clean.lastIndexOf("}"), clean.lastIndexOf("]"));
  if (first > 0 || (last >= 0 && last < clean.length - 1)) clean = clean.slice(Math.max(first, 0), last + 1);
  try {
    return JSON.parse(clean);
  } catch {
    return JSON.parse(clean.replace(/,\s*([}\]])/g, "$1"));
  }
}

function normalizeFood(obj: any): FoodEstimate {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
    throw new Error("Некорректный формат ответа Gemini");
  }

  for (const key of ["name", "kcal", "protein", "fat", "carbs"]) {
    if (!(key in obj)) {
      throw new Error(`В ответе Gemini нет поля ${key}`);
    }
  }

  for (const key of ["kcal", "protein", "fat", "carbs"]) {
    if (!Number.isFinite(Number(obj[key])) || Number(obj[key]) < 0) {
      throw new Error(`Некорректное поле ${key}`);
    }
  }

  const grams = obj.grams == null ? null : Number(obj.grams);
  if (grams !== null && (!Number.isFinite(grams) || grams <= 0)) {
    throw new Error("Некорректное поле grams");
  }

  return {
    name: String(obj.name).slice(0, 180),
    grams,
    kcal: Number(obj.kcal),
    protein: Number(obj.protein),
    fat: Number(obj.fat),
    carbs: Number(obj.carbs),
    confidence: ["low", "medium", "high"].includes(obj.confidence) ? obj.confidence : "low",
    advice: String(obj.advice || "").trim(),
    sources: Array.isArray(obj.sources) ? obj.sources.map(String).slice(0, 3) : []
  };
}

export function parseFoodJson(raw: string): FoodEstimate {
  const parsed = parseJsonLoose(raw);
  return normalizeFood(parsed.food ?? parsed);
}

export type Meal = { items: FoodEstimate[]; advice: string };

/** Accepts {"items":[...], "advice": "..."} or a single food object. */
export function parseMealJson(raw: string): Meal {
  const parsed = parseJsonLoose(raw);
  const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.items) ? parsed.items : [parsed.food ?? parsed];
  const items = list.slice(0, 20).map(normalizeFood);
  if (!items.length) throw new Error("В ответе Gemini нет продуктов");
  const advice = String(parsed?.advice ?? items.find((i: FoodEstimate) => i.advice)?.advice ?? "").trim();
  return { items, advice };
}

export const isNotFoodMeal = (m: Meal) =>
  m.items.every(f => f.name.toUpperCase().includes(NOT_FOOD) || (f.kcal === 0 && f.protein === 0 && f.fat === 0 && f.carbs === 0));

function optionFromFood(f: FoodEstimate): FoodOption {
  return { name: f.name, weight_g: f.grams ?? 0, kcal: f.kcal, p: f.protein, f: f.fat, c: f.carbs };
}

function toFoodOption(obj: any): FoodOption {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) throw new Error("Некорректный вариант в options");
  const name = String(obj.name ?? "").trim();
  if (!name) throw new Error("Вариант без имени");
  const num = (v: any, min: number) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n < min) throw new Error("Некорректное число в варианте");
    return n;
  };
  return {
    name: name.slice(0, 180),
    weight_g: Math.round(num(obj.weight_g, 0)),
    kcal: num(obj.kcal, 0),
    p: num(obj.p, 0),
    f: num(obj.f, 0),
    c: num(obj.c, 0)
  };
}

function assessmentFromLegacyItems(items: any[]): FoodAssessment {
  return { isConfident: true, clarificationText: "", options: items.map(it => optionFromFood(normalizeFood(it))) };
}

/** Parses the assessment JSON: {"is_confident": bool, "clarification_text": str, "options": [...]}.
 * Also accepts the legacy {"items": [...], "advice": "..."} shape. */
export function parseFoodAssessmentJson(raw: string): FoodAssessment {
  const parsed = parseJsonLoose(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Некорректный формат ответа Gemini");
  if (Array.isArray(parsed.items)) return assessmentFromLegacyItems(parsed.items);
  if (typeof parsed.is_confident !== "boolean" && !Array.isArray(parsed.options)) throw new Error("В ответе Gemini нет is_confident/options");
  const isConfident = parsed.is_confident === undefined ? true : Boolean(parsed.is_confident);
  const clarificationText = String(parsed.clarification_text ?? "").trim();
  if (!Array.isArray(parsed.options)) throw new Error("В ответе Gemini нет options");
  const options = parsed.options.map(toFoodOption);
  if (!isConfident && !options.length) throw new Error("При is_confident=false нужно минимум один вариант");
  return { isConfident, clarificationText, options };
}

/** Converts a confident assessment into a Meal: each option is one item. */
export function assessmentToMeal(a: FoodAssessment): Meal {
  return { items: a.options.map(o => optionToItem(o)), advice: a.clarificationText };
}

export function optionToItem(o: FoodOption): FoodEstimate {
  return {
    name: o.name,
    grams: o.weight_g > 0 ? o.weight_g : null,
    kcal: o.kcal,
    protein: o.p,
    fat: o.f,
    carbs: o.c,
    confidence: "medium",
    advice: "",
    sources: []
  };
}

// ---------- Gemini call with retries ----------

/** 503 / 429 / 500 from Gemini: temporary overload worth retrying. */
export function isOverloaded(e: unknown): boolean {
  const m = String((e as any)?.message ?? e);
  return /\b(503|429)\b|UNAVAILABLE|RESOURCE_EXHAUSTED|INTERNAL|high demand|overloaded/i.test(m);
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function callGemini(contents: any[], config?: Record<string, unknown>): Promise<string> {
  const { env } = await import("./config.js");
  const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
  const delays = [1500, 4000];
  let lastErr: unknown;
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    const model = attempt === delays.length && env.GEMINI_FALLBACK_MODEL ? env.GEMINI_FALLBACK_MODEL : env.GEMINI_MODEL;
    try {
      const result = await ai.models.generateContent({ model, contents, ...(config ? { config } : {}) });
      return result.text || "";
    } catch (e) {
      lastErr = e;
      console.error(`Gemini ${model} attempt ${attempt + 1} failed:`, (e as Error)?.message ?? e);
      if (!isOverloaded(e) || attempt === delays.length) break;
      await sleep(delays[attempt]);
    }
  }
  throw lastErr;
}

const imagePart = (input: { imageBase64?: string; mimeType?: string }) =>
  input.imageBase64 ? [{ inlineData: { data: input.imageBase64, mimeType: input.mimeType || "image/jpeg" } }] : [];

export async function estimateFood(input: {
  text?: string;
  imageBase64?: string;
  mimeType?: string;
  profileContext?: string;
}): Promise<FoodAssessment> {
  const prompt = `Ты — спортивный нутрициолог, опирающийся на доказательную науку.
Оцени пищевую ценность КАЖДОЙ перечисленной позиции отдельно (если в сообщении несколько продуктов — например «пельмени 400г, фарш 400г, рис 500г» — верни их отдельными вариантами в options). Вес бери из текста, даже если он записан как «грамм 500». Если вес не указан — возьми стандартную порцию. Если приложено фото упаковки/этикетки — используй состав с этикетки и пересчитай на указанный вес.
Профиль пользователя: ${input.profileContext || "не задан"}.
Если на фото/в тексте нет еды или напитков — верни {"is_confident": true, "clarification_text": "", "options": [{"name": "NOT_FOOD", "weight_g": 0, "kcal": 0, "p": 0, "f": 0, "c": 0}]}.

Верни ТОЛЬКО валидный JSON (двойные кавычки, без комментариев и висячих запятых) со структурой:
{"is_confident": <true|false>, "clarification_text": "<текст>", "options": [{"name": "<название>", "weight_g": <int>, "kcal": <число>, "p": <число>, "f": <число>, "c": <число>}]}
Правила:
- is_confident = true, когда название блюда/продукта и вес ясны («рис 200 г», «пельмени 400 г», фото этикетки с понятным составом). В options — каждый найденный продукт как вариант.
- is_confident = false, когда название блюда размытое («суп», «бутерброд», «кофе», «ягодка»), на фото не видна упаковка/состав, или вес не указан/не виден. Тогда clarification_text — что именно неясно, а options — 2–3 наиболее вероятных варианта (каждый: name, weight_g, kcal, p, f, c).
Слова, не относящиеся к еде (например «анализ», «вчера»), игнорируй. Вход: ${input.text || "Фото продукта или блюда."}`;

  const raw = await callGemini(
    [{ role: "user", parts: [{ text: prompt }, ...imagePart(input)] }],
    { responseMimeType: "application/json", temperature: 0.2 }
  );
  return parseFoodAssessmentJson(raw);
}

export async function explainAnalysis(input: {
  text?: string;
  imageBase64?: string;
  mimeType?: string;
  profileContext?: string;
}) {
  const b = Buffer.from("aHR0cHM6Ly9wdWJtZWQubmNiaS5ubG0ubmloLmdvdi8=", "base64").toString("utf8");
  const prompt = `Ты — спортивный врач и специалист по лабораторной диагностике. Профиль атлета: ${input.profileContext || "не задан"}.
Извлеки показатели лабораторного бланка (единицы и референсы лаборатории сохраняй как есть) и дай КРАТКИЙ структурированный разбор, всего до 2000 символов.
${PLAIN_RULE} Для каждого отклонения объясни, что этот показатель делает в организме, на бытовом примере.
Формат ответа (чистый текст, без Markdown: никаких **, ###, [текст](ссылка)):
1. Таблица показателей внутри тегов <pre> и </pre> (один блок, других HTML-тегов не используй). Колонки: Показатель | Знач. | Реф. | ✓/↑/↓. Каждая строка таблицы не длиннее 34 символов — сокращай названия (Тестост., Эстрадиол, Пролакт.) и единицы.
2. Отклонения и что они значат для тренировок и восстановления — 2–4 коротких пункта.
3. Шаги по питанию, сну и восстановлению — 2–3 пункта, и что обсудить с врачом.
4. «Исследования (PubMed):» 2–3 голые ссылки вида ${b}ID/ (без скобок и Markdown) с выводом в одну простую фразу — только реально существующие исследования, в которых ты уверен.
Не ставь диагноз и не назначай рецептурные препараты. Текст/контекст: ${input.text || "Разбери приложенный бланк анализов."}`;

  const text = await callGemini(
    [{ role: "user", parts: [{ text: prompt }, ...imagePart(input)] }],
    { temperature: 0.3 }
  );
  return text || "Не удалось прочитать документ.";
}

export async function generateWorkoutOrAdvice(input: {
  query: string;
  profileContext?: string;
}) {
  const { env } = await import("./config.js");
  const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });

  const prompt = `Ты — элитный тренер по силовой подготовке и спортивный физиолог, опирающийся исключительно на доказательную спортивную науку (PubMed, NSCA, ACSM, Schoenfeld, Helms, Israetel).
Профиль атлета: ${input.profileContext || "мужчина, 19 лет, 177 см, 89 кг, рекомпозиция, средняя активность"}.

Запрос пользователя: "${input.query}"

Составь ПОДРОБНЫЙ, структурированный и практически применимый ответ:
- Если просят программу или тренировку: распиши тренировочные дни, конкретные упражнения (база + изоляция), рабочие подходы × повторения, целевой RIR (повторов в запасе) / RPE, время отдыха в минутах, недельный объём на мышечную группу и чёткий алгоритм двойной прогрессии нагрузок.
- Объясни физиологию выбора объёма, интенсивности и частоты тренировок под цель атлета.
- В конце обязательно приведи блок «Научная база и исследования» с 3–5 реальными ссылками на PubMed (https://pubmed.ncbi.nlm.nih.gov/...) и кратким выводом каждого мета-анализа.
Пиши чётко, по делу, без воды, уложись в 3500 символов.`;

  const result = await ai.models.generateContent({
    model: env.GEMINI_MODEL,
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    ...(env.GEMINI_SEARCH_ENABLED === "true" ? { tools: [{ googleSearch: {} }] } : {})
  });

  return result.text || "Не удалось сформировать ответ.";
}

export async function askFitnessCoach(input: { question: string; profileContext: string; todaySummary: string; history?: DialogTurn[] }): Promise<string> {
  const apiKey = env.GEMINI_API_KEY;
  if (!apiKey) return "Gemini не настроен (GEMINI_API_KEY).";

  const system = `Ты — ИИ-тренер в Telegram-боте фитнеса.
Отвечай ИСКЛЮЧИТЕЛЬНО на вопросы по фитнесу, силовым/кардио тренировкам, технике упражнений, питанию, нутрициологии, КБЖУ, спортивным добавкам, сну и восстановлению.

Жёсткое правило:
- Если вопрос не по теме фитнеса/тренировок/питания/восстановления (программирование, код, игры, политика, фильмы, учёба, бытовые темы и т.п.), НЕ отвечай по существу.
- В таком случае верни СТРОГО одну короткую фразу без кавычек и без лишнего текста:
⛔ Я отвечаю только на вопросы по фитнесу, тренировкам и питанию. Задай вопрос по теме спорта или рациона.

Стиль ответа (когда вопрос по теме): кратко, по делу, простыми словами, персонально под профиль пользователя. Без воды, без длинных лекций.`;
  const prompt = `Профиль пользователя:\n${input.profileContext}\n\nСводка за сегодня:\n${input.todaySummary || "нет данных"}\n\nВопрос пользователя:\n${input.question}`;

  const contents = buildChatContents(input.history || [], prompt);
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(env.GEMINI_MODEL)}:generateContent?key=${apiKey}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents,
      generationConfig: { temperature: 0.35, maxOutputTokens: 700 }
    })
  });
  if (!res.ok) throw new Error(`Gemini coach error: ${res.status} ${await res.text()}`);
  const json: any = await res.json();
  const text = String(json?.candidates?.[0]?.content?.parts?.map((p: any) => p?.text ?? "").join("\n") ?? "").trim();
  const offTopic = "⛔ Я отвечаю только на вопросы по фитнесу, тренировкам и питанию. Задай вопрос по теме спорта или рациона.";
  if (!text) return offTopic;
  // если модель всё же попыталась ответить оффтоп-текстом, принудительно режем
  if (/⛔/.test(text) && text.length < 180) return offTopic;
  return text;
}

export async function askCoach(query: string, profileContext: string, planText?: string, history: DialogTurn[] = []) {
  const b = Buffer.from("aHR0cHM6Ly9wdWJtZWQubmNiaS5ubG0ubmloLmdvdi8=", "base64").toString("utf8");

  const prompt = `Профиль атлета: ${profileContext}.
${planText ? `Текущая сохранённая программа тренировок пользователя (опирайся на неё в вопросах об упражнениях и о том, что делать сегодня):\n${planText.slice(0, 2500)}\n` : ""}${history.length ? "Выше — последние сообщения нашего диалога. Если запрос уточняющий («а чем заменить?», «поясни подробнее», «приведи пример»), отвечай в контексте предыдущего ответа.\n" : ""}Запрос: "${query}"

Правила ответа:
0. ${TOPIC_RULE}
0.1. ${PLAIN_RULE}
0.2. Стиль: сухо, по фактам, без похвалы, без лести, без мотивационной воды ("молодец", "отлично", "так держать" запрещены). Только цифры, факт, отклонение, конкретное действие.
1. Отвечай на языке запроса. Никаких приветствий и никакого Markdown (запрещены **, ###, [текст](ссылка)). Только чистый текст и переносы строк.
2. Пиши кратко и по делу (до 1600 символов). Если просят сплит — сразу дни, упражнения, подходы×повторы, RIR, отдых.
3. В конце добавь блок «Исследования (PubMed):» с 2–3 подходящими по теме голыми ссылками (просто URL, без скобок и Markdown) и выводом в одну простую фразу, СТРОГО из этого проверенного списка (не выдумывай другие ID!):
- ${b}27433992/ — Schoenfeld et al. (2017): дозозависимый эффект недельного объёма (10–20 подходов) на гипертрофию.
- ${b}29564973/ — Lasevicius et al. (2018): сравнение интенсивностей нагрузки при равном объёме для силы и массы.
- ${b}33497853/ — Grgic et al. (2022): тренировки в отказ против работы с запасом (1–3 RIR) для силы и гипертрофии.
- ${b}22150425/ — Phillips & Van Loon (2011): норма белка 1.8–2.2 г/кг для сохранения мышц на дефиците калорий.
- ${b}32156133/ — Barakat et al. (2020): рекомпозиция тела (рост мышц при одновременном снижении жира).
- ${b}20332890/ — Nedeltcheva et al. (2010): влияние недосыпа (5.5 ч против 8.5 ч) на потерю мышечной массы вместо жира.
- ${b}28615996/ — Kreider et al. (2017, ISSN): безопасность и эффективность моногидрата креатина (3–5 г/день).
4. Заверши 1 короткой строкой, что можно уточнить дальше.`;

  const text = await callGemini(buildChatContents(history, prompt));
  return (text || "Не удалось сформировать ответ.").replace(/\*\*/g, "").replace(/^#+\s*/gm, "");
}

// ---------- weekly measurement evaluation ----------

export type WeeklyEval = { suggestedKcal: number | null; reason: string };

export async function evaluateWeeklyProgress(input: {
  profileContext: string;
  currentKcal: number;
  avgKcal7: number;
  avgProtein7: number;
  daysLogged: number;
  prevWeightKg: number | null;
  prevWaistCm: number | null;
  newWeightKg: number;
  newWaistCm: number | null;
}): Promise<WeeklyEval> {
  const prompt = `Ты — спортивный нутрициолог. Оцени динамику по фактам. Стиль: сухо, без похвалы, без лести, без воды.
Данные:
- Профиль: ${input.profileContext}
- Текущая целевая норма: ${Math.round(input.currentKcal)} ккал
- Средний факт за 7 дней: ${Math.round(input.avgKcal7)} ккал, белок ${Math.round(input.avgProtein7)} г, дней с записями: ${input.daysLogged}
- Предыдущий замер: ${input.prevWeightKg == null ? "нет" : `${input.prevWeightKg} кг`}${input.prevWaistCm == null ? "" : `, талия ${input.prevWaistCm} см`}
- Новый замер: ${input.newWeightKg} кг${input.newWaistCm == null ? "" : `, талия ${input.newWaistCm} см`}

Правила:
- Если данных мало (нет предыдущего замера или <3 дней питания) — suggested_kcal = null.
- Если вес стоит (изменение <0.2 кг за период) или меняется слишком быстро (>1.0 кг за неделю) — предложи новую норму: ±150 ккал от текущей (только одно число). Иначе suggested_kcal = null.
- reason: 1-3 коротких фактических предложения. Что по факту, где отклонение, что делать дальше. Без похвалы.

Верни ТОЛЬКО JSON:
{"suggested_kcal": 2350 или null, "reason": "..."}`;

  const raw = await callGemini([{ role: "user", parts: [{ text: prompt }] }], { responseMimeType: "application/json", temperature: 0.2 });
  const obj = parseJsonLoose(raw);
  const suggested = obj?.suggested_kcal == null ? null : Number(obj.suggested_kcal);
  return {
    suggestedKcal: Number.isFinite(suggested as number) && (suggested as number) > 800 && (suggested as number) < 6000 ? Math.round((suggested as number) / 10) * 10 : null,
    reason: String(obj?.reason ?? "").trim().slice(0, 600)
  };
}

const clip = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);

/** Validates Gemini plan JSON. Returns null when the model flagged the request as off-topic. */
export function parsePlanJson(raw: string): WorkoutPlan | null {
  if (isOffTopic(raw) && !raw.includes("{")) return null;
  const obj = parseJsonLoose(raw);
  if (obj?.off_topic === true) return null;
  if (!Array.isArray(obj?.days) || !obj.days.length) throw new Error("В плане нет дней");
  const days = obj.days.slice(0, 7).map((d: any, i: number) => {
    if (!Array.isArray(d?.exercises)) throw new Error(`День ${i + 1} без упражнений`);
    return {
      title: clip(d.title, 40) || `День ${i + 1}`,
      exercises: d.exercises.slice(0, 14).map((e: any) => ({
        name: clip(e?.name, 48),
        sets: clip(e?.sets, 16).replace(/[xхXХ*]/g, "×"),
        rir: clip(e?.rir, 6) || "—"
      })).filter((e: { name: string }) => e.name)
    };
  });
  return { title: clip(obj.title, 60), days, notes: String(obj.notes ?? "").trim().slice(0, 1500) };
}

export async function buildWorkoutPlan(input: {
  mode: "generate" | "import" | "modify";
  request: string;
  profileContext: string;
  current?: WorkoutPlan | null;
  currentText?: string;
}): Promise<WorkoutPlan | null> {
  const b = Buffer.from("aHR0cHM6Ly9wdWJtZWQubmNiaS5ubG0ubmloLmdvdi8=", "base64").toString("utf8");
  const task = {
    generate: "Составь программу тренировок (сплит на неделю) по запросу пользователя, по принципам доказательной науки (10–20 рабочих подходов на мышцу в неделю, 1–3 RIR).",
    import: "Пользователь прислал СВОЮ программу. Перенеси её в JSON максимально точно, ничего не меняя по сути. Недостающий RIR оставь \"—\".",
    modify: "Измени текущую программу пользователя по его запросу. Остальное оставь как было."
  }[input.mode];
  const current = input.current ? JSON.stringify(input.current) : input.currentText || "";

  const prompt = `Ты — тренер по силовой подготовке. ${task}
${TOPIC_RULE.replace("ответь ровно одним словом OFF_TOPIC и больше ничего", "верни JSON {\"off_topic\": true}")}
Профиль атлета: ${input.profileContext}.
${current ? `Текущая программа: ${current.slice(0, 4000)}\n` : ""}Запрос пользователя: "${input.request}"

Верни ТОЛЬКО JSON без Markdown:
{"off_topic": false, "title": "Верх/Низ, 4 дня", "days": [{"title": "Верх А", "exercises": [{"name": "Жим лёжа", "sets": "3×6-8", "rir": "2"}]}], "notes": "..."}
Требования: названия упражнений по-русски и коротко (до 24 символов), sets в формате «3×6-8», rir — число или диапазон («1-2»). Не более 7 дней и 8 упражнений в дне.
notes — чистый текст без Markdown до 700 символов: ${input.mode === "import" ? "1–2 замечания по программе (объём, баланс)." : input.mode === "modify" ? "что именно изменено и почему, 1–3 предложения." : `отдых между подходами, схема двойной прогрессии и 2 ссылки строго из списка: ${b}27433992/ (Schoenfeld 2017, объём), ${b}33497853/ (Grgic 2022, отказ vs RIR), ${b}29564973/ (Lasevicius 2018, интенсивность).`}`;

  const raw = await callGemini(
    [{ role: "user", parts: [{ text: prompt }] }],
    { responseMimeType: "application/json", temperature: 0.4 }
  );
  return parsePlanJson(raw);
}


// ---------- plan generation / image text extraction (new commands) ----------

export async function generateTrainingPlanText(input: { profileContext: string; request: string }): Promise<string> {
  const prompt = `Ты — тренер по силовым тренировкам. Составь персональный план тренировок.
Профиль и лимиты пользователя: ${input.profileContext}
Пожелания/запрос: ${input.request || "без уточнений"}

Требования:
- Начинай СРАЗУ с "ДЕНЬ 1: ..." (без вступлений, без "Тренер:", без общих комментариев).
- Только тренировочные дни. НЕ добавляй дни отдыха, "День отдыха", разминки/заминки отдельными блоками.
- Учитывай цель, пол, возраст, базовые веса, лимиты, акцент.
- Формат каждой строки упражнения компактный: "1. Упражнение — 4x6-8 (RIR 2, отдых 2 мин)".
- Никакого Markdown, никаких таблиц, только plain text.
- Если 4 дня — умести все 4 дня полностью (упражнения, подходы, повторы, RIR).`;

  const text = await callGemini([{ role: "user", parts: [{ text: prompt }] }], { temperature: 0.4 });
  return (text || "Не удалось сгенерировать план.").replace(/\*\*/g, "").replace(/^#+\s*/gm, "").trim().slice(0, 3800);
}

export async function generateFoodPlanText(input: { profileContext: string; request: string }): Promise<string> {
  const prompt = `Ты — нутрициолог. Составь план питания.
Профиль и цель/КБЖУ пользователя: ${input.profileContext}
Пожелания/запрос: ${input.request || "на 1 день"}

Требования:
- Начинай СРАЗУ с "ПРИЁМ 1: ЗАВТРАК" (без вступлений, без "Тренер:", без общих советов).
- Учитывай КБЖУ цели и пожелания пользователя.
- Каждый приём пищи: название, блюда/граммовки, КБЖУ приёма.
- Формат компактный: "1. Блюдо — 350 г (Б 30 / Ж 10 / У 40, 370 ккал)" или краткие строки.
- Никакого Markdown, никаких таблиц, только plain text.
- Если еда не задана — начни от цели и покажи базовый рацион, но не игнорируй цель/КБЖУ.`;

  const text = await callGemini([{ role: "user", parts: [{ text: prompt }] }], { temperature: 0.3 });
  return (text || "Не удалось сгенерировать план питания.").replace(/\*\*/g, "").replace(/^#+\s*/gm, "").trim().slice(0, 3800);
}

export async function extractTextFromImage(input: { imageBase64: string; mimeType?: string; hint?: string }): Promise<string> {
  const prompt = `Распознай содержимое изображения. Это ${input.hint || "текст/план"}.
Верни только распознанный текст/план в читаемом виде, без комментариев, без Markdown.
Если есть таблица/список упражнений/рацион — сохрани структуру строками.`;
  const text = await callGemini(
    [{ role: "user", parts: [{ text: prompt }, { inlineData: { data: input.imageBase64, mimeType: input.mimeType || "image/jpeg" } }] }],
    { temperature: 0.1 }
  );
  return (text || "").trim().slice(0, 6000);
}

export async function askOrModifyPlan(input: {
  kind: "train" | "food";
  currentPlanText: string;
  profileContext: string;
  targetsContext: string;
  userMessage: string;
}): Promise<{ reply: string; updatedPlan?: string }> {
  const kindLabel = input.kind === "train" ? "план тренировок" : "план питания";
  const prompt = `Ты — FitBot, персональный фитнес-тренер/нутрициолог.
Задача: ответить на вопрос пользователя по его текущему плану ИЛИ обновить план, если пользователь прямо попросил заменить/переписать.

Контекст профиля: ${input.profileContext}
Целевые КБЖУ/параметры: ${input.targetsContext}
Тип плана: ${kindLabel}

Текущий план пользователя:
"""
${String(input.currentPlanText || "").slice(0, 6000)}
"""

Сообщение пользователя:
"""
${String(input.userMessage || "").slice(0, 2000)}
"""

Правила:
- Учитывай профиль, цель, ограничения и текущий план.
- Если пользователь просто спрашивает (чем заменить, как выполнять, можно ли поменять местами, почему так) — дай короткий практичный ответ в reply. updatedPlan НЕ возвращай.
- Если пользователь просит заменить конкретный пункт/продукт/упражнение и "обновить план" / "перепиши план" / "поменяй в плане" / просит применить замену к плану — верни reply с кратким подтверждением и верни updatedPlan с ПОЛНЫМ обновлённым планом (весь план целиком, не только изменённый кусок).
- Если пользователь просит заменить, но не ясно нужно ли обновлять весь план, всё равно предложи конкретную замену в reply и добавь updatedPlan с полной версией плана с этой заменой (чтобы пользователь мог применить одним нажатием).
- updatedPlan должен быть в том же читаемом plain-text формате, что и текущий план (без Markdown ##/**, с днями/приёмами и понятной структурой).
- Не выдумывай медицинские обещания. Без воды/общих советов.

Верни ТОЛЬКО JSON без Markdown:
{"reply":"...","updatedPlan":"... (опционально, только если есть конкретная обновлённая версия плана)"}`;

  const raw = await callGemini([{ role: "user", parts: [{ text: prompt }] }], {
    responseMimeType: "application/json",
    temperature: 0.35
  });

  const obj = parseJsonLoose(raw) as any;
  if (!obj || typeof obj !== "object") {
    const fallback = String(raw || "").replace(/```json/gi, "").replace(/```/g, "").trim().slice(0, 2000);
    return { reply: fallback || "Не удалось разобрать ответ. Попробуй уточнить запрос." };
  }
  const reply = String(obj.reply || "").trim().slice(0, 3000) || "Готово.";
  const updatedPlanRaw = typeof obj.updatedPlan === "string" ? obj.updatedPlan.trim() : "";
  const updatedPlan = updatedPlanRaw
    ? updatedPlanRaw.replace(/\*\*/g, "").replace(/^#+\s*/gm, "").trim().slice(0, 6000)
    : undefined;
  return { reply, ...(updatedPlan ? { updatedPlan } : {}) };
}
