// Pure helpers for Telegram HTML output: escaping, monospace tables, dates, intents.
// No imports of config/db here so the module stays testable.

/** Max characters per <pre> line so tables don't wrap on a phone screen. */
export const MAX_LINE = 34;
const RULE_CHAR = "─";

export const OFF_TOPIC_REPLY =
  "Я отвечаю только на вопросы о тренировках, питании, КБЖУ и восстановлении. Задай вопрос по спорту или скинь приём пищи.";

export function escapeHtml(s: string): string {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export const pre = (body: string) => `<pre>${escapeHtml(body)}</pre>`;
export const bold = (s: string) => `<b>${escapeHtml(s)}</b>`;

// ---------- tables ----------

type Align = "left" | "right" | "center";
export type Column = { header: string; width: number; align?: Align };

function pad(s: string, width: number, align: Align): string {
  const gap = Math.max(0, width - s.length);
  if (align === "right") return " ".repeat(gap) + s;
  if (align === "center") {
    const left = Math.floor(gap / 2);
    return " ".repeat(left) + s + " ".repeat(gap - left);
  }
  return s + " ".repeat(gap);
}

/** Split text into lines no longer than width, breaking on spaces when possible. */
export function wrapCell(text: string, width: number): string[] {
  const words = String(text).replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const lines: string[] = [];
  let cur = "";
  for (let w of words) {
    while (w.length > width) {
      if (cur) { lines.push(cur); cur = ""; }
      lines.push(w.slice(0, width));
      w = w.slice(width);
    }
    if (!w) continue;
    if (!cur) cur = w;
    else if (cur.length + 1 + w.length <= width) cur += " " + w;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [""];
}

/** Monospace table with wrapped cells, a ruled header and optional ruled footer rows. */
export function renderTable(
  cols: Column[],
  rows: string[][],
  opts: { sep?: string; footer?: string[][] } = {}
): string {
  const sep = opts.sep ?? " | ";
  const total = cols.reduce((s, c) => s + c.width, 0) + sep.length * (cols.length - 1);
  const rule = RULE_CHAR.repeat(total);
  const renderRow = (cells: string[]) => {
    const wrapped = cols.map((c, i) => wrapCell(cells[i] ?? "", c.width));
    const height = Math.max(...wrapped.map(w => w.length));
    const out: string[] = [];
    for (let l = 0; l < height; l++) {
      out.push(cols.map((c, i) => pad(wrapped[i][l] ?? "", c.width, c.align ?? "left")).join(sep).trimEnd());
    }
    return out;
  };
  const lines = [
    cols.map(c => pad(c.header, c.width, c.align === "left" ? "left" : "center")).join(sep).trimEnd(),
    rule,
    ...rows.flatMap(renderRow)
  ];
  if (opts.footer?.length) lines.push(rule, ...opts.footer.flatMap(renderRow));
  return lines.join("\n");
}

// ---------- nutrition ----------

export type Macros = { kcal: number; protein: number; fat: number; carbs: number };
export type FoodRow = Macros & { id?: number; description: string; grams: number | null; created_at?: string };

const r0 = (n: number) => Math.round(Number(n) || 0);

export function sumMacros(items: Macros[]): Macros {
  return items.reduce(
    (a, x) => ({ kcal: a.kcal + Number(x.kcal), protein: a.protein + Number(x.protein), fat: a.fat + Number(x.fat), carbs: a.carbs + Number(x.carbs) }),
    { kcal: 0, protein: 0, fat: 0, carbs: 0 }
  );
}

export function remainingMacros(eaten: Macros, target: Macros): Macros {
  return {
    kcal: Math.max(0, r0(target.kcal) - r0(eaten.kcal)),
    protein: Math.max(0, r0(target.protein) - r0(eaten.protein)),
    fat: Math.max(0, r0(target.fat) - r0(eaten.fat)),
    carbs: Math.max(0, r0(target.carbs) - r0(eaten.carbs))
  };
}

function macroLine(label: string, m: Macros | null, header = false): string {
  const g = (n: number) => `${r0(n)}г`;
  const [k, p, f, c] = header || !m ? ["Ккал", "Б", "Ж", "У"] : [String(r0(m.kcal)), g(m.protein), g(m.fat), g(m.carbs)];
  return `${label.padEnd(7)}${label && !header ? ":" : " "} ${k.padStart(4)} | ${p.padStart(4)} | ${f.padStart(4)} | ${c.padStart(4)}`;
}

/** Table: [dish row], rule, eaten today, remaining. Width = 34. */
export function foodSummaryTable(opts: { dish?: Macros; target?: Macros; eaten: Macros }): string {
  const lines = [macroLine("", null, true)];
  if (opts.dish) lines.push(macroLine("Блюдо", opts.dish));
  else if (opts.target) lines.push(macroLine("Норма", opts.target));
  lines.push(RULE_CHAR.repeat(MAX_LINE));
  lines.push(macroLine("За день", opts.eaten));
  if (opts.target) lines.push(macroLine("Остаток", remainingMacros(opts.eaten, opts.target)));
  return lines.join("\n");
}

export function foodItemLabel(f: { description: string; grams: number | null }): string {
  return `${f.description}${f.grams ? `, ${r0(f.grams)} г` : ""}`;
}

/** Numbered list (HTML-escaped) of foods. */
export function foodList(items: FoodRow[]): string {
  return items.map((f, i) => `${i + 1}. ${escapeHtml(foodItemLabel(f))} — ${r0(f.kcal)} ккал`).join("\n");
}

/** 1–2 short rule-based tips about the day's nutrients. */
export function nutrientTips(eaten: Macros, target: Macros): string[] {
  const tips: string[] = [];
  const left = remainingMacros(eaten, target);
  if (r0(eaten.kcal) > r0(target.kcal)) tips.push(`Калорий больше нормы на ${r0(eaten.kcal) - r0(target.kcal)} — дальше овощи и нежирный белок.`);
  if (left.protein >= 30) tips.push(`Добери белок: ещё ${left.protein} г (творог, курица, рыба, яйца).`);
  if (r0(eaten.fat) > r0(target.fat) * 1.1) tips.push(`Жиров уже ${r0(eaten.fat)} г при норме ${r0(target.fat)} — следующий приём без масла.`);
  if (!tips.length && left.carbs >= 80) tips.push(`Углеводов осталось ${left.carbs} г — удобно закрыть кашей или фруктами вокруг тренировки.`);
  if (!tips.length) tips.push("Баланс в норме — держи 25–40 г белка в каждом приёме.");
  return tips.slice(0, 2);
}

/** History table: one row per day. Width = 30. */
export function historyTable(days: { date: string; totals: Macros }[], target?: Macros): string {
  const cols: Column[] = [
    { header: "Дата", width: 5, align: "left" },
    { header: "Ккал", width: 4, align: "right" },
    { header: "Б", width: 3, align: "right" },
    { header: "Ж", width: 3, align: "right" },
    { header: "У", width: 3, align: "right" }
  ];
  const row = (label: string, m: Macros) => [label, String(r0(m.kcal)), String(r0(m.protein)), String(r0(m.fat)), String(r0(m.carbs))];
  const rows = days.map(d => row(shortDate(d.date), d.totals));
  const footer: string[][] = [];
  if (days.length > 1) {
    const s = sumMacros(days.map(d => d.totals));
    const n = days.length;
    footer.push(row("Сред.", { kcal: s.kcal / n, protein: s.protein / n, fat: s.fat / n, carbs: s.carbs / n }));
  }
  if (target) footer.push(row("Норма", target));
  return renderTable(cols, rows, { footer });
}

/** One day: each dish + total. Width = 33. */
export function dayTable(items: FoodRow[]): string {
  const cols: Column[] = [
    { header: "Блюдо", width: 12, align: "left" },
    { header: "Ккал", width: 4, align: "right" },
    { header: "Б", width: 3, align: "right" },
    { header: "Ж", width: 3, align: "right" },
    { header: "У", width: 3, align: "right" }
  ];
  const row = (label: string, m: Macros) => [label, String(r0(m.kcal)), String(r0(m.protein)), String(r0(m.fat)), String(r0(m.carbs))];
  return renderTable(cols, items.map(f => row(foodItemLabel(f), f)), { sep: " |", footer: [row("Итого", sumMacros(items))] });
}

// ---------- workout plans ----------

export type Exercise = { name: string; sets: string; rir: string };
export type WorkoutDay = { title: string; exercises: Exercise[] };
export type WorkoutPlan = { title: string; days: WorkoutDay[]; notes: string };

/** Table for one training day. Width = 33. */
export function planDayTable(day: WorkoutDay): string {
  const cols: Column[] = [
    { header: "Упражнение", width: 16, align: "left" },
    { header: "Сет×Повт", width: 8, align: "center" },
    { header: "RIR", width: 3, align: "center" }
  ];
  return renderTable(cols, day.exercises.map(e => [e.name, e.sets, e.rir]));
}

/** HTML blocks (one per day) ready to send with parse_mode HTML. */
export function planHtmlBlocks(plan: WorkoutPlan): string[] {
  const blocks: string[] = [];
  if (plan.title) blocks.push(bold(plan.title));
  plan.days.forEach((d, i) => blocks.push(`${bold(`День ${i + 1}: ${d.title}`)}\n${pre(planDayTable(d))}`));
  if (plan.notes) blocks.push(escapeHtml(plan.notes));
  return blocks;
}

/** Plain-text version stored in workout_plans.plan_text. */
export function planToText(plan: WorkoutPlan): string {
  const parts = [plan.title];
  plan.days.forEach((d, i) => {
    parts.push(`\nДень ${i + 1}: ${d.title}`);
    for (const e of d.exercises) parts.push(`- ${e.name}: ${e.sets}, RIR ${e.rir}`);
  });
  if (plan.notes) parts.push(`\n${plan.notes}`);
  return parts.filter(Boolean).join("\n").trim();
}

/** Join HTML blocks into messages below Telegram's 4096 limit, splitting only between blocks. */
export function chunkBlocks(blocks: string[], max = 3800): string[] {
  const out: string[] = [];
  let cur = "";
  for (const b of blocks) {
    const piece = b.length > max ? b.slice(0, max) : b;
    if (cur && cur.length + 2 + piece.length > max) { out.push(cur); cur = piece; }
    else cur = cur ? `${cur}\n\n${piece}` : piece;
  }
  if (cur) out.push(cur);
  return out;
}

// ---------- dates (local day = UTC + offset minutes) ----------

export function localDateStr(d: Date, offsetMin: number): string {
  return new Date(d.getTime() + offsetMin * 60000).toISOString().slice(0, 10);
}

export function shiftDate(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** UTC ISO bounds [from, to) of a local calendar day. */
export function dayRangeUtc(date: string, offsetMin: number): { from: string; to: string } {
  const [y, m, d] = date.split("-").map(Number);
  const start = Date.UTC(y, m - 1, d) - offsetMin * 60000;
  return { from: new Date(start).toISOString(), to: new Date(start + 86400000).toISOString() };
}

export function shortDate(date: string): string {
  return `${date.slice(8, 10)}.${date.slice(5, 7)}`;
}

const MONTHS: [RegExp, number][] = [
  [/январ/, 1], [/феврал/, 2], [/март/, 3], [/апрел/, 4], [/ма[яй]/, 5], [/июн/, 6],
  [/июл/, 7], [/август/, 8], [/сентябр/, 9], [/октябр/, 10], [/ноябр/, 11], [/декабр/, 12]
];

function makeDate(y: number, m: number, d: number): string | null {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}

/** Parse «сегодня/вчера/позавчера», «16 декабря», «16.12», «16.12.2026», «2026-12-16». Year-less dates never land in the future. */
export function parseRuDate(text: string, today: string): string | null {
  const t = text.toLowerCase();
  if (/позавчера/.test(t)) return shiftDate(today, -2);
  if (/вчера/.test(t)) return shiftDate(today, -1);
  if (/сегодня/.test(t)) return today;
  const ty = Number(today.slice(0, 4));
  const noYear = (m: number, d: number) => {
    const cur = makeDate(ty, m, d);
    if (!cur) return null;
    return cur > today ? makeDate(ty - 1, m, d) : cur;
  };
  let x = t.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (x) return makeDate(Number(x[1]), Number(x[2]), Number(x[3]));
  x = t.match(/(?:^|[^\d.,])(\d{1,2})\.(\d{1,2})(?:\.(\d{2,4}))?(?![\d.,])(?!\s*(?:кг|г|гр|л|мл|шт|%))/);
  if (x) {
    if (x[3]) { const y = Number(x[3]); return makeDate(y < 100 ? 2000 + y : y, Number(x[2]), Number(x[1])); }
    return noYear(Number(x[2]), Number(x[1]));
  }
  x = t.match(/(\d{1,2})\s+([а-яё]+)/);
  if (x) {
    const month = MONTHS.find(([re]) => re.test(x![2]));
    if (month) return noYear(month[1], Number(x[1]));
  }
  return null;
}

// ---------- intents ----------

export type Intent =
  | { kind: "history"; date: string | null }
  | { kind: "plan_show" }
  | { kind: "plan_set" }
  | { kind: "plan_modify" }
  | { kind: "plan_generate" }
  | { kind: "other" };

const PLAN_WORD = /(программ|сплит|план\s+тренир|тренировк|упражнен)/;

export function detectIntent(text: string, today: string): Intent {
  const t = text.toLowerCase().replace(/ё/g, "е");
  // A message listing foods with amounts is always a meal, even if it says «вчера» or «анализ».
  const meal = hasFoodAmount(t);
  if (/^(запомни|сохрани|записывай|вот)(?![а-я])/.test(t) && /(программ|сплит|план)/.test(t)) return { kind: "plan_set" };
  if (/(замени|поменяй|убери|удали|добавь|измени|перестрой|скорректируй|переделай)/.test(t) && PLAN_WORD.test(t)) return { kind: "plan_modify" };
  if (/(хочу|составь|сделай|подбери|нужен|нужна|распиши|придумай|дай)[^.?!]{0,30}(сплит|программ|план\s+тренир)/.test(t)) return { kind: "plan_generate" };
  if (/(какая у меня (программ|тренировк)|моя программа|мой сплит|моя тренировка|мой план тренир|покажи (мою |мой )?(программ|план|сплит))/.test(t)) return { kind: "plan_show" };
  if (meal) return { kind: "other" };
  if (/(истори[яю] питания|что я (ел|съел|кушал)|что (ел|съел)|дневник питания|рацион за)/.test(t) ||
      (/(вчера|позавчера)/.test(t) && /(ел|съел|кушал|питани|рацион|калори|ккал|кбжу)/.test(t))) {
    return { kind: "history", date: parseRuDate(t, today) };
  }
  return { kind: "other" };
}

// ---------- food vs lab analyses ----------

const UNIT = String.raw`(?:г|гр|грам+[а-яё]*|мл|кг|шт|ложк[а-яё]*|кус[а-яё]*|тарел[а-яё]*)(?![а-яё])`;
const AMOUNT_RE = new RegExp(String.raw`\d+(?:[.,]\d+)?\s*${UNIT}|(?:грам+[а-яё]*|гр)\.?\s*\d+`, "i");

/** True when the text names a food amount: «400г», «200 мл», «2 шт», «грамм 500». */
export function hasFoodAmount(text: string): boolean {
  return AMOUNT_RE.test(text.toLowerCase());
}

const MED_RE = /(анализ|гемоглобин|ферритин|витамин\s*[dд](?![а-яё])|(?<![а-яё])ттг(?![а-яё])|тестостерон|эстрадиол|пролактин|кортизол|(?<![а-яё])алт(?![а-яё])|(?<![а-яё])аст(?![а-яё])|холестерин)/i;

/** Lab-analysis text: medical markers and NO food amounts. */
export function isAnalysisText(text: string): boolean {
  const t = text.toLowerCase();
  return MED_RE.test(t) && !hasFoodAmount(t);
}

const QUESTION_OR_REQUEST_RE = /^(можно|сколько|как|что|какой|какая|какие|какую|почему|зачем|когда|куда|где|чем|расскажи|подскажи|дай|составь|сделай|покажи|нужн|стоит|объясни|посоветуй|хочу узнать|хочу понять|подбери|распиши|придумай|напиши)(?![а-яё])/i;
const NON_FOOD_SHORT_RE = /^(привет|здравствуй|здравствуйте|спасибо|ок|окей|ага|угу|да|нет|хорошо|понял|понятно|ясно|принял|йо|hi|hello|ok|thanks|спс)$/i;

/**
 * A short plain food/dish name without amount ("суп", "борщ", "кофе", "бутерброд", "банан").
 * Routed to food estimation so low-confidence clarification can trigger.
 * Questions/requests and obvious non-food chatter are excluded.
 */
export function isFoodMentionText(text: string): boolean {
  const raw = text.trim();
  if (!raw || raw.length > 60) return false;
  if (/[?？]/.test(raw)) return false;
  if (hasFoodAmount(raw)) return false;
  if (isAnalysisText(raw)) return false;
  const t = raw.toLowerCase().replace(/ё/g, "е");
  if (NON_FOOD_SHORT_RE.test(t)) return false;
  if (QUESTION_OR_REQUEST_RE.test(t)) return false;
  // 1-5 words, letters/numbers/spaces/hyphens (food names), no URL-like junk
  const words = t.split(/\s+/).filter(Boolean);
  if (words.length < 1 || words.length > 5) return false;
  if (!/^[a-zа-я0-9\s"«»'’\-]+$/i.test(raw)) return false;
  // must contain at least one letter
  if (!/[a-zа-я]/i.test(raw)) return false;
  return true;
}

/** Day a meal message refers to: «вчера», «позавчера», «16.12», «16 декабря»; otherwise today. Never in the future. */
export function mealDateFromText(text: string, today: string): string {
  const d = parseRuDate(text, today);
  return d && d <= today ? d : today;
}

// ---------- safe HTML ----------

/** Escape everything, then re-enable only balanced <pre>…</pre> blocks the model produced. */
export function safeHtml(text: string): string {
  const esc = escapeHtml(text.replace(/\*\*/g, "").replace(/^#+\s*/gm, ""));
  let depth = 0;
  let balanced = true;
  for (const m of esc.matchAll(/&lt;(\/?)pre&gt;/gi)) {
    depth += m[1] ? -1 : 1;
    if (depth < 0 || depth > 1) { balanced = false; break; }
  }
  if (depth !== 0) balanced = false;
  if (!balanced) return esc.replace(/&lt;\/?pre&gt;/gi, "");
  return esc.replace(/&lt;pre&gt;/gi, "<pre>").replace(/&lt;\/pre&gt;/gi, "</pre>");
}

/** Plain-text fallback: drop tags and unescape entities. */
export function htmlToPlain(html: string): string {
  return html.replace(/<\/?[a-z]+>/gi, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}

// ---------- body measurement input ----------

export type MeasurementInput = { weightKg: number; waistCm: number | null };

/** Parses: "вес 88.4", "вес 88.4 талия 84", "замер 88.4 84", "замер вес 88.4 талия 84". */
export function parseMeasurement(text: string): MeasurementInput | null {
  const t = text.toLowerCase().replace(/,/g, ".").trim();
  if (!/^(вес|замер)(?![а-яё])/i.test(t)) return null;
  // weight
  const wm = t.match(/(?:^|\s)(?:вес|замер)?\s*(\d{2,3}(?:\.\d{1,2})?)\s*(?:кг)?(?=\s|$|талия|пояс)/i) || t.match(/(\d{2,3}(?:\.\d{1,2})?)/);
  if (!wm) return null;
  const weightKg = Number(wm[1]);
  if (!Number.isFinite(weightKg) || weightKg < 30 || weightKg > 350) return null;
  // waist
  const tm = t.match(/(?:талия|пояс)\s*(\d{2,3}(?:\.\d{1,2})?)/i);
  let waistCm: number | null = null;
  if (tm) {
    const w = Number(tm[1]);
    if (Number.isFinite(w) && w >= 40 && w <= 200) waistCm = w;
  } else {
    // "замер 88.4 84" or "вес 88.4 84"
    const nums = [...t.matchAll(/\d{2,3}(?:\.\d{1,2})?/g)].map(m => Number(m[0]));
    if (nums.length >= 2) {
      const w = nums[1];
      if (w >= 40 && w <= 200 && Math.abs(w - weightKg) > 1) waistCm = w;
    }
  }
  return { weightKg, waistCm };
}

export function measurementReport(input: MeasurementInput, prev: { weightKg: number; waistCm: number | null; createdAt: string } | null, avg: { days: number; avgKcal: number; avgProtein: number }, target: Macros): { text: string; suggestedKcal: number | null } {
  const lines: string[] = [];
  lines.push(`Замер записан: вес ${fmtKg(input.weightKg)} кг${input.waistCm ? `, талия ${fmtKg(input.waistCm)} см` : ""}.`);
  if (prev) {
    const dw = Math.round((input.weightKg - prev.weightKg) * 10) / 10;
    const sign = dw > 0 ? "+" : dw < 0 ? "−" : "±";
    lines.push(`Предыдущий замер: ${fmtKg(prev.weightKg)} кг${prev.waistCm ? `, талия ${fmtKg(prev.waistCm)} см` : ""} (${shortDate(localDateStr(new Date(prev.createdAt), 0))}).`);
    lines.push(`Динамика веса: ${sign}${fmtKg(Math.abs(dw))} кг.`);
    if (input.waistCm && prev.waistCm) {
      const dt = Math.round((input.waistCm - prev.waistCm) * 10) / 10;
      const st = dt > 0 ? "+" : dt < 0 ? "−" : "±";
      lines.push(`Динамика талии: ${st}${fmtKg(Math.abs(dt))} см.`);
    }
  } else {
    lines.push("Предыдущего замера нет. Сравнение появится после следующего замера.");
  }
  lines.push(`Средний факт за 7 дней (${avg.days} дн. с записями): ${Math.round(avg.avgKcal)} ккал, белок ${Math.round(avg.avgProtein)} г.`);
  lines.push(`Текущая норма: ${Math.round(target.kcal)} ккал.`);

  let suggestedKcal: number | null = null;
  if (prev && avg.days >= 3) {
    const dw = input.weightKg - prev.weightKg;
    if (Math.abs(dw) < 0.2) {
      suggestedKcal = Math.round((target.kcal - 150) / 10) * 10;
      lines.push(`Факт: вес стоит (изменение ${fmtKg(Math.abs(dw))} кг). Предложение: снизить норму на 150 ккал до ${suggestedKcal} ккал.`);
    } else if (dw < -1.0) {
      suggestedKcal = Math.round((target.kcal + 150) / 10) * 10;
      lines.push(`Факт: вес снижается быстро (${fmtKg(dw)} кг за период). Предложение: повысить норму на 150 ккал до ${suggestedKcal} ккал.`);
    } else if (dw > 1.0) {
      suggestedKcal = Math.round((target.kcal - 150) / 10) * 10;
      lines.push(`Факт: вес растёт быстро (+${fmtKg(dw)} кг за период). Предложение: снизить норму на 150 ккал до ${suggestedKcal} ккал.`);
    } else {
      lines.push("Факт: динамика в рабочем диапазоне. Коррекция нормы сейчас не требуется.");
    }
  } else {
    lines.push("Факт: данных недостаточно для автоматической корректировки (нужен предыдущий замер и >=3 дней питания).");
  }
  return { text: lines.join("\n"), suggestedKcal };
}

export function dayCloseReport(eaten: Macros, target: Macros, dateLabel: string): string {
  const r = (n: number) => Math.round(n);
  const dk = r(eaten.kcal - target.kcal);
  const dp = r(eaten.protein - target.protein);
  const df = r(eaten.fat - target.fat);
  const dc = r(eaten.carbs - target.carbs);
  const pct = target.kcal ? Math.round((eaten.kcal / target.kcal) * 100) : 0;
  const lines: string[] = [];
  lines.push(`Итог дня (${dateLabel})`);
  lines.push(`Калории: ${r(eaten.kcal)} / ${r(target.kcal)} ккал (${pct}%, ${dk > 0 ? "+" : ""}${dk} ккал).`);
  lines.push(`Белок: ${r(eaten.protein)} / ${r(target.protein)} г (${dp > 0 ? "+" : ""}${dp} г).`);
  lines.push(`Жиры: ${r(eaten.fat)} / ${r(target.fat)} г (${df > 0 ? "+" : ""}${df} г).`);
  lines.push(`Углеводы: ${r(eaten.carbs)} / ${r(target.carbs)} г (${dc > 0 ? "+" : ""}${dc} г).`);

  const facts: string[] = [];
  if (Math.abs(dk) <= target.kcal * 0.05) facts.push("Калории: в пределах ±5% от нормы.");
  else if (dk < 0) facts.push(`Калории: недобор ${Math.abs(dk)} ккал.`);
  else facts.push(`Калории: перебор ${dk} ккал.`);

  if (dp >= -5) facts.push("Белок: выполнен или близко к норме.");
  else facts.push(`Белок: недобор ${Math.abs(dp)} г.`);

  if (df > Math.round(target.fat * 0.15)) facts.push(`Жиры: выше нормы на ${df} г.`);
  if (dc > Math.round(target.carbs * 0.2)) facts.push(`Углеводы: выше нормы на ${dc} г.`);
  if (dc < -Math.round(target.carbs * 0.2)) facts.push(`Углеводы: недобор ${Math.abs(dc)} г.`);

  lines.push("");
  lines.push("Факты:");
  for (const f of facts) lines.push(`- ${f}`);
  lines.push("");
  lines.push("Что поправить завтра:");
  if (dk > 0) lines.push("- Уменьши порции/высококалорийные добавки, чтобы закрыть день в норме по калориям.");
  else if (dk < -Math.round(target.kcal * 0.1)) lines.push("- Добавь 1 приём пищи, чтобы не уходить в большой недобор по калориям.");
  else lines.push("- Держи калории в том же диапазоне.");
  if (dp < -10) lines.push("- Добавь белковый продукт (творог/мясо/рыба/яйца/протеин) в 1-2 приёма.");
  if (df > Math.round(target.fat * 0.15)) lines.push("- Срежь жирные соусы/масло/жареное.");
  if (facts.length <= 2 && dp >= -5 && Math.abs(dk) <= target.kcal * 0.1) lines.push("- Существенных корректировок нет.");
  return lines.join("\n");
}

/** «профиль», «мой профиль», «кабинет» (any case, optional punctuation). */
export function isProfileRequest(text: string): boolean {
  return /^\s*(мой\s+|открой\s+|покажи\s+)?(профиль|кабинет)\s*[.!?]*\s*$/i.test(text.toLowerCase());
}

const GOAL_RU: Record<string, string> = { cut: "сушка", recomp: "рекомпозиция", bulk: "набор массы" };
const ACTIVITY_RU: Record<string, string> = { low: "низкая", light: "лёгкая", moderate: "средняя", high: "высокая" };

export type ProfileCard = {
  sex: string; age: number; heightCm: number; weightKg: number; goal: string; activity: string;
  targets: Macros;
  firstWeight: { kg: number; at: string } | null;
  lastWeight: { kg: number; at: string } | null;
  weighIns: number;
  planDays: number | null;
  hasPlan: boolean;
  foodEntries: number;
  analyses: number;
  offsetMin: number;
};

const fmtKg = (n: number) => `${Math.round(n * 10) / 10}`;

/** Weight trend line, only when there are at least two weigh-ins. */
export function weightTrend(c: Pick<ProfileCard, "firstWeight" | "lastWeight" | "weighIns" | "offsetMin">): string | null {
  if (c.weighIns < 2 || !c.firstWeight || !c.lastWeight) return null;
  const diff = Math.round((c.lastWeight.kg - c.firstWeight.kg) * 10) / 10;
  const sign = diff > 0 ? "+" : diff < 0 ? "−" : "±";
  const since = shortDate(localDateStr(new Date(c.firstWeight.at), c.offsetMin));
  return `Вес: ${fmtKg(c.lastWeight.kg)} кг (${sign}${fmtKg(Math.abs(diff))} кг с ${since}, взвешиваний: ${c.weighIns})`;
}

export function profileCardHtml(c: ProfileCard): string {
  const t = c.targets;
  const row = (k: string, v: string) => `${k.padEnd(9)}: ${v}`;
  const table = [
    row("Рост", `${c.heightCm} см`),
    row("Вес", `${fmtKg(c.weightKg)} кг`),
    row("Возраст", `${c.age}`),
    row("Цель", GOAL_RU[c.goal] ?? c.goal),
    row("Активн.", ACTIVITY_RU[c.activity] ?? c.activity),
    RULE_CHAR.repeat(MAX_LINE - 4),
    row("Норма", `${Math.round(t.kcal)} ккал`),
    row("Б / Ж / У", `${Math.round(t.protein)} / ${Math.round(t.fat)} / ${Math.round(t.carbs)} г`)
  ].join("\n");
  const lines = [bold("Мой профиль"), pre(table)];
  lines.push(escapeHtml(weightTrend(c) ?? "Динамика веса появится после 2 взвешиваний: /weight 80.5"));
  lines.push(escapeHtml(`Программа: ${c.hasPlan ? `сохранена${c.planDays ? ` (${c.planDays} дн.)` : ""}` : "нет — /workout или /setplan"}`));
  lines.push(escapeHtml(`В базе: еда — ${c.foodEntries} зап., анализы — ${c.analyses}`));
  return lines.join("\n");
}

// ---------- workout log: «жим 90 на 8, 8, 7» ----------

export type SetLog = { exercise: string; weightKg: number; reps: number[] };

const NOT_EXERCISE = /^(чек-?ин|самочувствие|вес|сон|энергия|рост|возраст|профиль|кабинет)$/;

/** Lower-case, ё→е, single spaces: the key used to find previous logs of the same exercise. */
export function normalizeExercise(name: string): string {
  return name.toLowerCase().replace(/ё/g, "е").replace(/[^a-zа-я0-9 \-]/g, " ").replace(/\s+/g, " ").trim();
}

/**
 * Parse a gym set line: exercise name, working weight (kg) and reps.
 * «жим 90 на 8, 8, 7», «присед 100 6 6 5», «тяга верхнего блока 65х10,10,9», «жим 92,5кг x 8 8 7».
 */
export function parseSetLog(text: string): SetLog | null {
  const t = text.toLowerCase().replace(/ё/g, "е").replace(/×/g, "х").trim();
  const m = t.match(/^([а-яa-z][а-яa-z\- ]*?)\s*[:\-–]?\s+(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:кг)?\s*(?:на|х|x|\*|по)?\s*((?:\d{1,2}\s*[,;/х x]?\s*){1,10})$/);
  if (!m) return null;
  const exercise = normalizeExercise(m[1]);
  if (exercise.length < 3 || NOT_EXERCISE.test(exercise)) return null;
  const weightKg = Number(m[2].replace(",", "."));
  const repsText = m[3].trim();
  // «6х3» after the weight = 6 reps × 3 sets; otherwise a list of reps per set.
  const sx = repsText.match(/^(\d{1,2})\s*[хx]\s*(\d{1,2})$/);
  const reps = sx && Number(sx[2]) <= 10
    ? Array.from({ length: Number(sx[2]) }, () => Number(sx[1]))
    : repsText.split(/[^\d]+/).filter(Boolean).map(Number);
  if (!(weightKg > 0 && weightKg <= 500) || !reps.length || reps.some(r => r < 1 || r > 50)) return null;
  return { exercise, weightKg, reps };
}

/**
 * Several exercises, one per line («жим 105 на 6\nтяга верхнего блока 80 на 6»).
 * Returns null unless at least one line is a set and the message has no food amounts.
 */
export function parseSetLines(text: string): { sets: SetLog[]; skipped: string[] } | null {
  if (hasFoodAmount(text.replace(/\d+(?:[.,]\d+)?\s*кг/gi, ""))) return null;
  const lines = text.split(/\r?\n|;/).map(l => l.trim()).filter(Boolean);
  const sets: SetLog[] = [];
  const skipped: string[] = [];
  for (const line of lines) {
    const set = parseSetLog(line.replace(/^[-•*\d]+[.)]\s+/, ""));
    if (set) sets.push(set);
    else skipped.push(line);
  }
  return sets.length ? { sets, skipped } : null;
}

export const tonnage = (s: Pick<SetLog, "weightKg" | "reps">) => Math.round(s.weightKg * s.reps.reduce((a, b) => a + b, 0) * 10) / 10;

const kg = (n: number) => `${Math.round(n * 100) / 100}`.replace(/\.0+$/, "");
const signed = (n: number, unit = "") => `${n > 0 ? "+" : n < 0 ? "−" : "±"}${kg(Math.abs(n))}${unit}`;
const setText = (s: Pick<SetLog, "weightKg" | "reps">) => `${kg(s.weightKg)} кг × ${s.reps.join(",")}`;

export type RepRange = { min: number; max: number };

/** «3×6-8» → {min: 6, max: 8}; «3×10» → {min: 10, max: 10}. */
export function parseRepRange(sets: string): RepRange | null {
  const m = sets.replace(/\s/g, "").match(/[×xх*](\d{1,2})(?:[-–](\d{1,2}))?/i);
  if (!m) return null;
  const a = Number(m[1]), b = m[2] ? Number(m[2]) : a;
  return { min: Math.min(a, b), max: Math.max(a, b) };
}

/** Rep range of the logged exercise in the saved plan (fuzzy name match). */
export function findRepRange(plan: WorkoutPlan | null | undefined, exercise: string): RepRange | null {
  if (!plan?.days) return null;
  const key = normalizeExercise(exercise);
  for (const d of plan.days) for (const e of d.exercises) {
    const n = normalizeExercise(e.name);
    if (n && (n.includes(key) || key.includes(n))) return parseRepRange(e.sets);
  }
  return null;
}

/** Weight step: 2.5 kg for barbell/machine loads, 1 kg for light (dumbbell-ish) weights. */
export const weightStep = (w: number) => (w < 20 ? 1 : 2.5);

/** Double progression: fill every set up to the top of the range, then add weight and drop to the bottom. */
export function nextTarget(cur: SetLog, range: RepRange | null): { weightKg: number; reps: number[]; text: string } {
  const top = range?.max ?? Math.max(...cur.reps);
  if (!range && cur.reps.length === 1) {
    // One set and no known rep range: add a rep first, weight later.
    const reps = [cur.reps[0] + 1];
    return { weightKg: cur.weightKg, reps, text: `${setText({ weightKg: cur.weightKg, reps })}, затем поднимай до ${kg(cur.weightKg + weightStep(cur.weightKg))} кг` };
  }
  const allTop = cur.reps.every(r => r >= top);
  if (allTop) {
    const w = cur.weightKg + weightStep(cur.weightKg);
    const low = range ? range.min : Math.max(1, top - 2);
    const reps = cur.reps.map(() => low);
    const rangeText = range && range.min !== range.max ? `${range.min}-${range.max}` : `${low}+`;
    return { weightKg: w, reps, text: `все подходы на ${top} — добавь вес: ${kg(w)} кг × ${rangeText} в каждом подходе` };
  }
  const reps = cur.reps.map(r => Math.min(top, Math.max(r, r < top ? r + 1 : r)));
  return { weightKg: cur.weightKg, reps, text: `${setText({ weightKg: cur.weightKg, reps })}, затем поднимай до ${kg(cur.weightKg + weightStep(cur.weightKg))} кг` };
}

/** Message lines comparing today's set with the previous one and giving the next target. */
export function progressReport(cur: SetLog, prev: Pick<SetLog, "weightKg" | "reps"> | null, range: RepRange | null): string[] {
  const t = tonnage(cur);
  const lines: string[] = [];
  if (prev) {
    const pt = tonnage(prev);
    lines.push(`Прошлый раз: ${setText(prev)} (${kg(pt)} кг)`);
    const dW = cur.weightKg - prev.weightKg;
    const dR = cur.reps.reduce((a, b) => a + b, 0) - prev.reps.reduce((a, b) => a + b, 0);
    lines.push(`Сегодня: ${setText(cur)} (${kg(t)} кг, ${signed(t - pt, " кг")})`);
    const verdict = t > pt || dW > 0 ? "Прогресс: объём/нагрузка выше." : t === pt ? "Без изменений: объём равен прошлому." : "Откат: объём ниже прошлого. Проверь сон, питание, восстановление.";
    lines.push(`Δ вес ${signed(dW, " кг")}, Δ повторы ${signed(dR)}. ${verdict}`);
  } else {
    lines.push(`Записал: ${setText(cur)} (тоннаж ${kg(t)} кг). Это первая запись по упражнению.`);
  }
  lines.push(`На следующую тренировку: цель ${nextTarget(cur, range).text}.`);
  return lines;
}

/** Recent logs table. Width = 33. */
export function workoutLogTable(rows: (SetLog & { createdAt: string })[], offsetMin: number): string {
  const cols: Column[] = [
    { header: "Дата", width: 5, align: "left" },
    { header: "Упражн.", width: 10, align: "left" },
    { header: "Кг", width: 5, align: "right" },
    { header: "Повт.", width: 7, align: "left" }
  ];
  return renderTable(cols, rows.map(r => [
    shortDate(localDateStr(new Date(r.createdAt), offsetMin)), r.exercise, kg(r.weightKg), r.reps.join(",")
  ]), { sep: " |" });
}

export function isProgressRequest(text: string): boolean {
  return /^(мои (рабочие )?веса|прогресс( в зале)?|мой прогресс|дневник (тренировок|весов))[.!?\s]*$/i.test(text.trim());
}

// ---------- check-in ----------

export type Checkin = { sleep: number; energy: number; soreness: number; notes: string; pain: boolean; fatigue: boolean; bodyPart: string | null };

export function isCheckinRequest(text: string): boolean {
  return /^(чек-?ин|чекин|самочувствие)(?![а-яё])/i.test(text.trim());
}

const clamp5 = (n: number) => Math.min(5, Math.max(1, Math.round(n)));
const BODY_PARTS: [RegExp, string][] = [
  [/плеч/, "плечо"], [/колен/, "колено"], [/спин|поясниц/, "спина"], [/локт/, "локоть"], [/запяст|кист/, "запястье"], [/шею|шея|шеи/, "шея"]
];

/**
 * «4 5 2» (сон энергия крепатура), «сон 4 энергия 5 крепатура 2», «самочувствие 3/5, не выспался, тянет плечо».
 * Scores 1–5; soreness 1 = ничего не болит, 5 = сильная крепатура. Returns null if nothing usable.
 */
export function parseCheckin(text: string): Checkin | null {
  const t = text.toLowerCase().replace(/ё/g, "е").replace(/^\s*(\/checkin\S*|чек-?ин|чекин|самочувствие)\s*[:\-]?/, " ");
  const pick = (re: RegExp) => { const m = t.match(re); return m ? clamp5(Number(m[1])) : null; };
  let sleep = pick(/сон\D{0,3}(\d)/);
  let energy = pick(/энерг[а-я]*\D{0,3}(\d)/);
  let soreness = pick(/(?:крепатур[а-я]*|крепа|мышцы|боль)\D{0,3}(\d)/);
  const bare = [...t.matchAll(/(?<![\d/])(\d)(?:\s*\/\s*5)?(?![\d])/g)].map(m => Number(m[1]));
  if (sleep == null && energy == null && soreness == null && bare.length >= 3) [sleep, energy, soreness] = bare.slice(0, 3).map(clamp5);
  else if (sleep == null && energy == null && bare.length >= 1) sleep = energy = clamp5(bare[0]);
  const pain = /(болит|боль(?!\s*\d)|тянет|травм|дискомфорт|защемил|ноет)/.test(t);
  const fatigue = /(не выспал|невыспал|устал|разбит|нет сил|вял|сонн|недосып)/.test(t);
  if (sleep == null && energy == null && soreness == null && !pain && !fatigue) return null;
  if (/(не выспал|невыспал|недосып)/.test(t)) sleep = Math.min(sleep ?? 2, 2);
  if (fatigue) energy = Math.min(energy ?? 2, 2);
  const bodyPart = BODY_PARTS.find(([re]) => re.test(t))?.[1] ?? null;
  const notes = t.replace(/(сон|энерг[а-я]*|крепатур[а-я]*)\D{0,3}\d/g, "").replace(/\d(\s*\/\s*5)?/g, "").replace(/[\s,.;]+/g, " ").trim();
  return { sleep: sleep ?? 3, energy: energy ?? 3, soreness: soreness ?? (pain ? 4 : 2), notes: notes.slice(0, 300), pain, fatigue, bodyPart };
}

export const needsLighterDay = (c: Checkin) => c.sleep <= 2 || c.energy <= 2 || c.pain || c.fatigue || c.soreness >= 5;

const BASE_LIFT = /(жим|присед|станов|тяга|выпад|подтяг|отжим|румынск)/;
const SWAPS: Record<string, { risky: RegExp; swap: string }> = {
  "плечо": { risky: /(жим|отжим|разводк|армейск|махи)/, swap: "жим гантелей нейтральным хватом в неполной амплитуде или тренажёр — только без боли" },
  "колено": { risky: /(присед|выпад|разгибан|жим ног|прыж)/, swap: "ягодичный мост или румынская тяга, присед в укороченной амплитуде без боли" },
  "спина": { risky: /(станов|тяга|присед|румынск|наклон)/, swap: "тяга в тренажёре с упором грудью, жим ногами, гиперэкстензия без веса" },
  "локоть": { risky: /(жим|сгибан|разгибан|французск|подтяг|тяга)/, swap: "нейтральный хват, лямки, вес на 20–30% меньше" },
  "запястье": { risky: /(жим|сгибан|отжим)/, swap: "нейтральный хват или кистевые бинты, гантели вместо штанги" },
  "шея": { risky: /(шраг|присед|жим над)/, swap: "убери осевую нагрузку на шею: присед → жим ногами, шраги → пропустить" }
};

/** Lighter version of a training day: −1 working set on base lifts, RIR 3 everywhere, flags exercises to swap. */
export function adjustDayForCheckin(day: WorkoutDay, c: Checkin): { day: WorkoutDay; notes: string[] } {
  const swap = c.bodyPart ? SWAPS[c.bodyPart] : null;
  const notes: string[] = [];
  const exercises = day.exercises.map(e => {
    const n = normalizeExercise(e.name);
    let sets = e.sets;
    if (BASE_LIFT.test(n)) {
      sets = sets.replace(/^(\d+)(?=\s*[×xх*])/i, d => String(Math.max(1, Number(d) - 1)));
    }
    let name = e.name;
    if (swap && swap.risky.test(n)) { name = `⚠ ${e.name}`; notes.push(`${e.name}: ${swap.swap}.`); }
    return { name, sets, rir: "3" };
  });
  if (c.pain && !swap) notes.push("Если что-то болит в движении — замени на тренажёрный вариант в неполной амплитуде. Острая боль = стоп.");
  return { day: { title: `${day.title} (облегчённо)`, exercises }, notes };
}

/** Which plan day is «today»: the day containing an exercise logged today, else the day after the last logged one. */
export function pickTodayDay(plan: WorkoutPlan, recent: { exercise: string; date: string }[], today: string): number {
  const dayOf = (ex: string) => plan.days.findIndex(d => d.exercises.some(e => {
    const n = normalizeExercise(e.name), k = normalizeExercise(ex);
    return n.includes(k) || k.includes(n);
  }));
  const todays = recent.filter(r => r.date === today).map(r => dayOf(r.exercise)).find(i => i >= 0);
  if (todays !== undefined) return todays;
  const last = recent.find(r => dayOf(r.exercise) >= 0);
  return last ? (dayOf(last.exercise) + 1) % plan.days.length : 0;
}

// ---------- evening protein reminder ----------

export const PROTEIN_REMINDER_THRESHOLD = 35;

/** Remind only users who logged food today and are short of protein by ≥ threshold grams. */
export function proteinShortfall(eatenProtein: number, targetProtein: number, entries: number, threshold = PROTEIN_REMINDER_THRESHOLD): number | null {
  if (entries < 1) return null;
  const left = Math.round(targetProtein - eatenProtein);
  return left >= threshold ? left : null;
}

const DINNERS = [
  { text: "творог 5% 250 г — около 40 г белка", g: 40 },
  { text: "куриная грудка 150 г + овощи — около 35 г белка", g: 35 },
  { text: "омлет из 3 яиц + 2 белков — около 26 г белка", g: 26 },
  { text: "протеиновый коктейль (1 скуп на молоке) — около 30 г белка", g: 30 }
];

export function proteinReminderText(left: number): string {
  const picks = left >= 60 ? [DINNERS[1], DINNERS[0]] : left >= 45 ? [DINNERS[0], DINNERS[2]] : [DINNERS[3], DINNERS[2]];
  return [
    `🍗 До цели по белку осталось ${left} г.`,
    "Быстрый белковый ужин, на выбор:",
    ...picks.map((d, i) => `${i + 1}. ${d.text}`),
    "Запиши, что съешь, — я пересчитаю остаток."
  ].map(escapeHtml).join("\n");
}

// ---------- app-style screens ----------

export const quote = (inner: string) => `<blockquote>${inner}</blockquote>`;

export function mainMenuHtml(firstName: string, hasProfile: boolean): string {
  const name = escapeHtml(firstName || "Атлет");
  if (!hasProfile) {
    return [
      `${bold("FitBot")}`,
      `Пользователь: ${name}.`,
      "",
      "Профиль не заполнен.",
      "Отправь: <code>/setprofile male 25 180 80 recomp moderate</code>",
      "",
      "Кнопки: 📊 Сегодня · 📈 Прогресс · ⚙️ Профиль"
    ].join("\n");
  }
  return [
    `${bold("FitBot")}`,
    `Пользователь: ${name}.`,
    "",
    "Действия:",
    "• еда: текст/фото (например «рис 200 г, курица 150 г»)",
    "• замер: «вес 88.4 талия 84»",
    "• тренировка: «жим 80 8 8 7»",
    "",
    "Кнопки: 📊 Сегодня · 📈 Прогресс · ⚙️ Профиль"
  ].join("\n");
}

export function helpHtml(): string {
  return [
    bold("Команды и формат"),
    quote([
      "Еда: «рис 200 г, курица 150 г» или фото.",
      "Замер: «вес 88.4» или «вес 88.4 талия 84».",
      "Тренировка: «жим 80 8 8 7».",
      "Профиль: /setprofile male 25 180 80 recomp moderate",
      "Вопрос тренеру: обычным текстом."
    ].map(escapeHtml).join("\n"))
  ].join("\n\n");
}

export type SplitKey = "upper_lower" | "full_body" | "ppl" | "bro";

export const SPLITS: Record<SplitKey, { label: string; button: string; request: string }> = {
  upper_lower: { label: "Верх / Низ", button: "🏋️ Верх / Низ", request: "Сплит Верх / Низ на 4 тренировки в неделю. Поле title: «Верх / Низ, 4 дня»." },
  full_body: { label: "Full Body", button: "🔥 Full Body", request: "Full Body — всё тело за тренировку, 3 дня в неделю. Поле title: «Full Body, 3 дня»." },
  ppl: { label: "PPL", button: "💪 Тяни / Толкай / Ноги", request: "Сплит Тяни / Толкай / Ноги (PPL), 3 дня в неделю (Толкай, Тяни, Ноги). Поле title: «PPL — Тяни / Толкай / Ноги»." },
  bro: { label: "Сплит 4–5 дней", button: "⚡ Сплит 4–5 дней", request: "Классический сплит по группам мышц на 5 дней (грудь, спина, ноги, плечи, руки). Поле title: «Сплит 4–5 дней»." }
};

export const isSplitKey = (k: string): k is SplitKey => Object.hasOwn(SPLITS, k);

/** Human name of the saved programme type, guessed from its title and day names. */
export function detectPlanType(plan: { title?: string; days?: { title: string }[] } | null | undefined, hasPlan = !!plan): string {
  if (!hasPlan) return "Не выбрана";
  const s = `${plan?.title ?? ""} ${(plan?.days ?? []).map(d => d.title).join(" ")}`.toLowerCase().replace(/ё/g, "е");
  if (/(ppl|тяни|толкай|push|pull)/.test(s)) return "PPL";
  if (/(верх|низ|upper|lower)/.test(s)) return "Верх / Низ";
  if (/(full\s*body|фулбоди|фулл\s*боди|все тело|всё тело)/.test(s)) return "Full Body";
  if (/(4[–-]5 дн|сплит 4|сплит 5|грудь|бицепс|дельт|плечи)/.test(s) && (plan?.days?.length ?? 0) >= 4) return "Сплит 4–5 дней";
  return "Свой сплит";
}

const GOAL_FULL: Record<string, string> = { cut: "сушка (cut)", recomp: "рекомпозиция (recomp)", bulk: "набор массы (bulk)" };

/** Today's macros: fact / target. Width ≤ 30. */
export function macrosFactTable(eaten: Macros, target: Macros, weight?: { kg: number; diff: number | null }): string {
  const r = (n: number) => String(Math.round(n));
  const row = (label: string, fact: string, norm: string) => `${label.padEnd(10)} | ${fact.padStart(4)} / ${norm}`;
  const lines = [
    `${"Показатель".padEnd(10)} | Факт / Норма`,
    RULE_CHAR.repeat(30),
    row("Калории", r(eaten.kcal), r(target.kcal)),
    row("Белки", r(eaten.protein), `${r(target.protein)} г`),
    row("Жиры", r(eaten.fat), `${r(target.fat)} г`),
    row("Углеводы", r(eaten.carbs), `${r(target.carbs)} г`)
  ];
  if (weight) {
    lines.push(RULE_CHAR.repeat(30));
    const d = weight.diff;
    lines.push(`${"Вес".padEnd(10)} | ${fmtKg(weight.kg)} кг${d == null ? "" : ` (${d > 0 ? "+" : d < 0 ? "−" : "±"}${fmtKg(Math.abs(d))})`}`);
  }
  return lines.join("\n");
}

export type ProfileScreen = {
  firstName: string;
  age: number; heightCm: number; weightKg: number; goal: string;
  targets: Macros;
  eaten: Macros;
  planType: string;
  firstWeight: { kg: number; at: string } | null;
  lastWeight: { kg: number; at: string } | null;
  weighIns: number;
  offsetMin: number;
};

export function profileScreenHtml(s: ProfileScreen): string {
  const trend = weightTrend(s);
  const diff = s.weighIns >= 2 && s.firstWeight && s.lastWeight ? Math.round((s.lastWeight.kg - s.firstWeight.kg) * 10) / 10 : null;
  const curWeight = s.lastWeight?.kg ?? s.weightKg;
  const info = [
    `Пользователь: ${escapeHtml(s.firstName || "Атлет")}`,
    `Возраст: ${s.age} · Рост: ${s.heightCm} см · Вес: ${fmtKg(curWeight)} кг`,
    `Цель: ${GOAL_FULL[s.goal] ?? s.goal}`,
    trend ? `Динамика веса: ${trend.replace(/^Вес:\s*/,'')}` : "Динамика веса: недостаточно данных."
  ].join("\n");
  const memo = [
    "Обновление данными (текстом в чат):",
    "«вес 88.4 талия 84» · «/setprofile male 25 180 80 recomp moderate»"
  ].join("\n");
  return [
    bold("Профиль"),
    pre(info),
    `${bold("Норма КБЖУ")}\n${pre(macrosFactTable({ kcal: 0, protein: 0, fat: 0, carbs: 0 }, s.targets, { kg: curWeight, diff }))}`,
    quote(escapeHtml(memo))
  ].join("\n");
}

// ---------- multi-exercise session report ----------

export type SessionRow = { set: SetLog; prevTonnage: number | null; range: RepRange | null };

/** Table: exercise | kg | reps | tonnage | Δ tonnage vs previous session. Width ≤ 34. */
export function sessionTable(rows: SessionRow[]): string {
  const cols: Column[] = [
    { header: "Упражн.", width: 9, align: "left" },
    { header: "Кг", width: 5, align: "right" },
    { header: "Повт.", width: 5, align: "left" },
    { header: "Тонн.", width: 5, align: "right" },
    { header: "Δ", width: 5, align: "right" }
  ];
  const body = rows.map(({ set, prevTonnage }) => {
    const t = tonnage(set);
    const delta = prevTonnage == null ? "нов." : signed(Math.round(t - prevTonnage));
    return [set.exercise, kg(set.weightKg), set.reps.join(","), kg(Math.round(t)), delta];
  });
  const total = rows.reduce((a, r) => a + tonnage(r.set), 0);
  return renderTable(cols, body, { sep: "|", footer: [["Итого", "", "", kg(Math.round(total)), ""]] });
}

/** One line with the next-session target for every exercise (double progression). */
export function sessionTargets(rows: SessionRow[]): string {
  const parts = rows.map(({ set, range }) => {
    const n = nextTarget(set, range);
    return `${set.exercise} ${kg(n.weightKg)}×${n.reps.join(",")}`;
  });
  return `Цель на следующую тренировку: ${parts.join(" · ")}. Когда все подходы дойдут до верха диапазона — добавляй 2.5 кг.`;
}


// ---------- /profile command parser ----------

export type ParsedProfileCommand = {
  name: string | null;
  age: number | null;
  weightKg: number | null;
  heightCm: number | null;
  goal: "cut" | "maintain" | "recomp" | "bulk" | null;
  programName: string | null;
  targetKcal: number | null;
  targetProtein: number | null;
  targetFat: number | null;
  targetCarbs: number | null;
  baseWeights: string | null;
  autoKbju: boolean;
};

function parseNum(s: string): number | null {
  const n = Number(s.replace(",", ".").trim());
  return Number.isFinite(n) ? n : null;
}

export function normGoal(raw: string): "cut" | "maintain" | "recomp" | "bulk" | null {
  const s = raw.toLowerCase().trim();
  if (!s) return null;
  if (/похуд|суш|cut|дефиц/.test(s)) return "cut";
  if (/набор|bulk|масс/.test(s)) return "bulk";
  if (/рекомп|recomp|поддерж/.test(s)) return "recomp";
  return null;
}

export function parseKbju(raw: string): { kcal: number | null; protein: number | null; fat: number | null; carbs: number | null; auto: boolean } {
  const v = raw.trim().toLowerCase();
  if (!v || v === "авто" || v === "auto") return { kcal: null, protein: null, fat: null, carbs: null, auto: v === "авто" || v === "auto" };
  const m = v.replace(/\s+/g, "").split("/").map(x => parseNum(x));
  if (m.length === 1 && m[0] != null) return { kcal: Math.round(m[0]), protein: null, fat: null, carbs: null, auto: false };
  if (m.length >= 4) {
    return {
      kcal: m[0] != null ? Math.round(m[0]) : null,
      protein: m[1] != null ? Math.round(m[1]) : null,
      fat: m[2] != null ? Math.round(m[2]) : null,
      carbs: m[3] != null ? Math.round(m[3]) : null,
      auto: false,
    };
  }
  return { kcal: null, protein: null, fat: null, carbs: null, auto: false };
}

/**
 * Parses /profile in two formats:
 * 1) multiline form (key: value)
 * 2) legacy one-line dash format
 */
export function parseProfileCommand(input: string): ParsedProfileCommand | null {
  const raw = input.trim().replace(/^\/profile(?:@\S+)?\s*/i, "").trim();
  if (!raw) return null;

  const lines = raw.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const hasColon = lines.some(l => /:/.test(l));

  if (hasColon) {
    const out: ParsedProfileCommand = { name: null, age: null, weightKg: null, heightCm: null, goal: null, programName: null, targetKcal: null, targetProtein: null, targetFat: null, targetCarbs: null, baseWeights: null, autoKbju: false };
    let seen = false;
    for (const line of lines) {
      const m = line.match(/^([^:]+):\s*(.*)$/);
      if (!m) continue;
      const key = m[1].trim().toLowerCase();
      const val = m[2].trim();
      if (!val) continue;
      seen = true;
      if (/^(имя|name)$/.test(key)) out.name = val;
      else if (/^(возраст|age)$/.test(key)) out.age = Math.round(parseNum(val) ?? NaN) || null;
      else if (/^(рост|height)$/.test(key)) out.heightCm = parseNum(val);
      else if (/^(вес|weight)$/.test(key)) out.weightKg = parseNum(val);
      else if (/^(цель|goal)$/.test(key)) out.goal = normGoal(val);
      else if (/^(программа|program)$/.test(key)) out.programName = val;
      else if (/^(кбжу|kbju|калори)/.test(key)) {
        const k = parseKbju(val);
        out.targetKcal = k.kcal; out.targetProtein = k.protein; out.targetFat = k.fat; out.targetCarbs = k.carbs; out.autoKbju = k.auto;
      } else if (/^(веса|базовые веса|weights)$/.test(key)) out.baseWeights = val;
    }
    const hasAny = [out.name, out.age, out.weightKg, out.heightCm, out.goal, out.programName, out.targetKcal, out.targetProtein, out.targetFat, out.targetCarbs, out.baseWeights].some(v => v !== null && v !== "") || out.autoKbju;
    return seen && hasAny ? out : null;
  }

  // legacy: /profile <имя - возраст - вес - рост - программа - кбжу - веса>
  const seg = raw.split("-").map(p => p.trim());
  if (seg.length < 2) return null;
  const name = seg[0] || "Атлет";
  const age = seg[1] ? Math.round(parseNum(seg[1]) ?? NaN) : null;
  const weightKg = seg[2] ? parseNum(seg[2]) : null;
  const heightCm = seg[3] ? parseNum(seg[3]) : null;
  const programName = seg[4] ?? "";
  const kbjuRaw = (seg[5] ?? "").replace(/\s+/g, "");
  const kb = parseKbju(kbjuRaw);
  const baseWeights = seg.slice(6).join("-").trim() || (seg[6] ?? "");
  const hasAny = [age, weightKg, heightCm, kb.kcal, programName, baseWeights].some(v => v !== null && v !== "" && !(typeof v === "number" && !Number.isFinite(v)));
  if (!hasAny && !name) return null;
  return { name, age: Number.isFinite(age as number) ? age : null, weightKg, heightCm, goal: null, programName, targetKcal: kb.kcal, targetProtein: kb.protein, targetFat: kb.fat, targetCarbs: kb.carbs, baseWeights, autoKbju: kb.auto };
}

// ---------- onboarding / targets ----------

export type OnboardingGoal = "cut" | "maintain" | "recomp" | "bulk";
export type OnboardingSex = "male" | "female";
export type OnboardingActivity = "low" | "medium" | "high";

export function calcOnboardingTargets(input: { sex: OnboardingSex; age: number; heightCm: number; weightKg: number; goal: OnboardingGoal; activity: OnboardingActivity }) {
  const { sex, age, heightCm, weightKg, goal, activity } = input;
  if (!(age >= 14 && age <= 100 && heightCm >= 120 && heightCm <= 230 && weightKg >= 35 && weightKg <= 250)) {
    throw new Error("Проверь параметры: возраст 14-100, рост 120-230, вес 35-250.");
  }
  const bmr = 10 * weightKg + 6.25 * heightCm - 5 * age + (sex === "male" ? 5 : -161);
  const activityFactor = activity === "low" ? 1.2 : activity === "medium" ? 1.55 : 1.725;
  const tdee = bmr * activityFactor;
  const kcalMultiplier = goal === "cut" ? 0.82 : (goal === "recomp" ? 0.93 : goal === "maintain" ? 1.0 : 1.12);
  const proteinPerKg = goal === "bulk" ? 1.9 : goal === "maintain" ? 1.7 : 2.0;
  const fatPerKg = goal === "cut" ? 0.85 : (goal === "recomp" || goal === "maintain") ? 0.9 : 1.0;
  const kcal = Math.round(tdee * kcalMultiplier);
  const protein = Math.round(weightKg * proteinPerKg);
  const fat = Math.round(weightKg * fatPerKg);
  const carbs = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4));
  return { kcal, protein, fat, carbs, bmr: Math.round(bmr), tdee: Math.round(tdee) };
}

export function parseOnboardingMetrics(text: string): { age: number; heightCm: number; weightKg: number } | null {
  const nums = String(text || "").replace(/,/g, ".").match(/\d+(?:\.\d+)?/g)?.map(Number) ?? [];
  if (nums.length < 3) return null;
  // common order: age height weight
  const age = Math.round(nums[0]);
  const heightCm = Math.round(nums[1]);
  const weightKg = Math.round(nums[2] * 10) / 10;
  if (!(age >= 14 && age <= 100 && heightCm >= 120 && heightCm <= 230 && weightKg >= 35 && weightKg <= 250)) return null;
  return { age, heightCm, weightKg };
}

export const ONBOARDING_TIMEZONES = [
  { label: "МСК-1 (Калининград)", tz: "Europe/Kaliningrad" },
  { label: "МСК (Москва)", tz: "Europe/Moscow" },
  { label: "МСК+1 (Ижевск/Самара)", tz: "Europe/Samara" },
  { label: "МСК+2 (Екатеринбург)", tz: "Asia/Yekaterinburg" },
  { label: "МСК+4 (Новосибирск)", tz: "Asia/Novosibirsk" },
  { label: "МСК+7 (Владивосток)", tz: "Asia/Vladivostok" },
] as const;
