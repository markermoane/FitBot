import { Bot, GrammyError, InlineKeyboard, InputFile, type Context } from "grammy";
import { addTelegramApiMs, getPerfSnapshot } from "./perf.js";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { getCustomEmojiMap, saveCustomEmojiMap } from "./db.js";
import { generateCustomEmojiMap } from "./custom-emojis.js";
import { createSbpPayment } from "./yookassa-api.js";

const require = createRequire(import.meta.url);
let EMOJI_IDS: Record<string, string> = {};
try { EMOJI_IDS = require("./emoji-ids.json"); } catch { EMOJI_IDS = {}; }
let emojiIdsLoaded = false;
async function ensureEmojiIdsLoaded() {
  if (emojiIdsLoaded) return EMOJI_IDS;
  try {
    EMOJI_IDS = { ...EMOJI_IDS, ...(await getCustomEmojiMap()) };
    emojiIdsLoaded = true;
  } catch {
    // keep bundled fallback
  }
  return EMOJI_IDS;
}

const ICON_FALLBACK: Record<string, string> = {
  menu: "📋",
  today: "📊",
  progress: "📈",
  coach: "🧠",
  profile: "👤",
  train: "🏋️",
  food: "🥗",
  sub: "💎",
  gift: "🎁",
  pings: "⏰",
  support: "🆘",
  home: "🏠",
  close: "🌙",
  del: "🗑",
  delete: "🗑",
  pay: "⭐",
  card: "💳",
  back: "⬅️",
  clear: "🧹",
  save: "💾",
  ai: "⚡",
  goal: "🎯",
  gender: "👤",
  activity: "⚡",
  edit: "✏️",
  nav: "↔️",
  check: "✅",
};

function withEmojiPrefix(text: string, iconKey?: string) {
  const cleanText = String(text).replace(/^[\p{Extended_Pictographic}\uFE0F\u200D#*0-9]+\s*/u, "").trim();
  const fallback = iconKey ? (ICON_FALLBACK[iconKey] || "") : "";
  // Keep unicode emoji in text for non-Premium users even when custom emoji is present.
  const prefixMatch = String(text).match(/^[\p{Extended_Pictographic}\uFE0F\u200D#*0-9]+/u);
  const prefix = prefixMatch?.[0] || fallback;
  return prefix ? `${prefix} ${cleanText}`.trim() : cleanText;
}

function btn(kb: InlineKeyboard, text: string, callbackData: string, iconKey?: string, style?: "success" | "danger" | "primary") {
  const iconId = iconKey ? String((EMOJI_IDS as any)[iconKey] || "").trim() : "";
  const label = withEmojiPrefix(text, iconKey);
  kb.text(label, callbackData);
  if (iconId) (kb as any).icon(iconId);
  if (style) (kb as any).style(style);
  return kb;
}
function btnUrl(kb: InlineKeyboard, text: string, url: string, iconKey?: string, style?: "success" | "danger" | "primary") {
  const iconId = iconKey ? String((EMOJI_IDS as any)[iconKey] || "").trim() : "";
  const label = withEmojiPrefix(text, iconKey);
  kb.url(label, url);
  if (iconId) (kb as any).icon(iconId);
  if (style) (kb as any).style(style);
  return kb;
}
import { env } from "./config.js";
import {
  addFoodEntries, db, getFoodEntriesByDate, getFoodEntriesRange,
  addChatMessages, addWorkoutLog, getLastWorkoutLog, getRecentWorkoutLogs, getProfileStats, getRecentChat,
  initDb, deleteFoodEntry, getPendingFoodRequest, deletePendingFoodRequest, savePendingFoodRequest,
  addBodyMetric, getLatestBodyMetric, getBodyMetricWeekAgo, getRecentBodyMetrics, getWeeklyNutritionAvg, updateProfileTargets,
  savePlan, getLatestPlan, deleteFoodEntryByNameToday, upsertProfileCommand, getProfileRaw,
  markDayClosed, setPingsEnabled, getPingsStatus,
  trackMessageId, getRecentMessageIds, getAndClearRecentMessageIds, getLastScreenMessageId, setLastScreenMessageId,
  ensureOnboardingProfile, getOnboardingState, setOnboardingState, completeOnboarding, clearOnboarding,
  activateTrial, checkAndConsumeAiQuota, getBillingStatus, extendSubscription, getCoachDailyUsage, incrementCoachDailyUsage, getUserDateKey, saveUserAttribution, getAdminStats, checkAiRateLimit, setPendingAction, getPendingAction,
  rememberTelegramUser,
  getPlanDraft, setPlanDraft, clearPlanDraft,
  createAppLinkCode
} from "./db.js";
import {
  OFF_TOPIC_REPLY, bold, chunkBlocks, dayRangeUtc, dayTable, detectIntent, escapeHtml, foodList,
  foodSummaryTable, hasFoodAmount, isFoodMentionText, historyTable, htmlToPlain, isAnalysisText, localDateStr,
  mealDateFromText, planHtmlBlocks, planToText, pre, safeHtml, shiftDate, shortDate,
  sumMacros, type Macros, type WorkoutPlan,
  helpHtml, quote,
  parseSetLines, sessionTable, sessionTargets, type SessionRow, progressReport, tonnage, workoutLogTable, type SetLog,
  parseMeasurement, measurementReport, dayCloseReport, parseProfileCommand
} from "./format.js";

import { calcOnboardingTargets, parseOnboardingMetrics, ONBOARDING_TIMEZONES, normGoal, parseKbju } from "./format.js";
import { calculateTargets, type Profile } from "./nutrition.js";
import {
  askCoach, askFitnessCoach, estimateFood, explainAnalysis, isNotFoodMeal, isOffTopic,
  isOverloaded, type Meal, type FoodAssessment, assessmentToMeal, evaluateWeeklyProgress,
  generateTrainingPlanText, generateFoodPlanText, extractTextFromImage, askOrModifyPlan
} from "./vision.js";
import { renderMainCardPng, renderMainBannerPng, renderMenuBannerPng, renderCommandHintPng, renderTodayCardPng, renderProgressCardPng, renderPingsCardPng, renderSupportCardPng, renderPlanCardPng, renderPlanCardsPng, renderAiCoachCardPng, renderGuideCardPng, splitPlanIntoPages, trimCaption } from "./cards.js";
import { showPhotoScreen, safeDeleteMessage } from "./ui.js";

void ensureEmojiIdsLoaded().catch(() => undefined);
export const bot = new Bot(env.FIT_BOT_TOKEN, {
  botInfo: {
    id: 0,
    is_bot: true,
    first_name: "FIT_BOT",
    username: "FitBotPersonalBot",
    can_join_groups: true,
    can_read_all_group_messages: false,
    supports_inline_queries: false,
    can_connect_to_business: false,
    has_main_web_app: false
  } as any
});

bot.api.config.use(async (prev, method, payload, signal) => {
  const t0 = performance.now();
  try {
    return await prev(method, payload, signal as any);
  } finally {
    addTelegramApiMs(performance.now() - t0);
  }
});

bot.use(async (ctx, next) => {
  try {
    const uid = ctx.from?.id ? String(ctx.from.id) : "";
    if (uid && !ctx.callbackQuery) {
      const text = String((ctx.message as any)?.text || "");
      const isCommand = text.startsWith("/");
      const isStart = /^\/start(?:@\S+)?(\s|$)/i.test(text);
      // На callback_query и обычных командах не пишем в БД (экономим Turso round-trip). /start обновит профиль сам.
      if (!isCommand || isStart) {
        void rememberTelegramUser(uid, ctx.from?.username, ctx.from?.first_name).catch(() => undefined);
      }
    }
  } catch {}
  return await next();
});
const now = () => new Date().toISOString();
const getUid = (ctx: Context) => String(ctx.from?.id ?? "");

function commandArg(ctx: Context): string {
  const raw = String((ctx.message as any)?.text ?? (ctx.message as any)?.caption ?? "");
  return raw.replace(/^\/[a-zA-Z0-9_]+(?:@[a-zA-Z0-9_]+)?\s*/i, "").trim();
}
const TZ = env.BOT_TZ_OFFSET_MIN;
const today = () => localDateStr(new Date(), TZ);

let _menuBanner: Promise<Buffer> | null = null;
const menuBanner = () => (_menuBanner ??= renderMenuBannerPng());


type ProfileRow = { profile: Profile; targets: Macros & { bmr: number; tdee: number }; raw: any };

async function getProfile(uid: string): Promise<ProfileRow | null> {
  await initDb();
  const x: any = await getProfileRaw(uid);
  if (!x) return null;
  const profile: Profile = { sex: x.sex ?? "male", age: Number(x.age ?? 25), heightCm: Number(x.height_cm ?? 175), weightKg: Number(x.weight_kg ?? 75), goal: (x.goal ?? "recomp"), activity: (x.activity ?? "moderate") };
  let base: any;
  try {
    base = calculateTargets(profile);
  } catch {
    // incomplete/stub profile (e.g. attribution created row before onboarding)
    return null;
  }
  const overrideKcal = Number(x.target_kcal);
  const targets = Number.isFinite(overrideKcal) && overrideKcal > 0
    ? {
        ...base,
        kcal: Math.round(overrideKcal),
        protein: Number(x.target_protein) > 0 ? Math.round(Number(x.target_protein)) : base.protein,
        fat: Number(x.target_fat) > 0 ? Math.round(Number(x.target_fat)) : base.fat,
        carbs: Number(x.target_carbs) > 0 ? Math.round(Number(x.target_carbs)) : base.carbs
      }
    : base;
  return { profile, targets, raw: x };
}

function profileText(p: ProfileRow) {
  const { profile: x, targets: t, raw } = p;
  const name = raw?.name ? `${raw.name}, ` : "";
  const prog = raw?.program_name ? `, программа: ${raw.program_name}` : "";
  const base = raw?.base_weights ? `, базовые веса: ${raw.base_weights}` : "";
  return `${name}${x.age} лет, ${x.heightCm} см, ${x.weightKg} кг, цель ${x.goal}, норма ${t.kcal} ккал (Б ${t.protein}г, Ж ${t.fat}г, У ${t.carbs}г)${prog}${base}`;
}

async function cleanupTrackedMessages(uid: string, chatId: number | string, api: any, keepLastScreen = true) {
  const [ids, lastScreen] = await Promise.all([
    getAndClearRecentMessageIds(uid).catch(() => [] as number[]),
    keepLastScreen ? getLastScreenMessageId(uid).catch(() => null) : Promise.resolve(null),
  ]);
  const toDelete = ids.filter(id => !(keepLastScreen && lastScreen && id === lastScreen));
  if (!keepLastScreen && lastScreen) toDelete.push(lastScreen);
  if (toDelete.length) await Promise.allSettled(toDelete.map(id => safeDeleteMessage(api, chatId, id)));
  if (!keepLastScreen && lastScreen) {
    await setLastScreenMessageId(uid, null).catch(() => undefined);
  }
}

async function trackCtxMessage(ctx: Context, uid: string) {
  const msgId = ctx.message?.message_id;
  const chatId = ctx.chat?.id;
  if (msgId && chatId) {
    await trackMessageId(uid, msgId).catch(() => undefined);
  }
}

async function maybeDeleteUserMessage(ctx: Context) {
  const chatId = ctx.chat?.id;
  const msgId = ctx.message?.message_id;
  if (chatId && msgId) await safeDeleteMessage(ctx.api, chatId, msgId);
}

async function html(ctx: Context, text: string, extra: any = {}, opts: { cleanup?: boolean } = {}) {
  const uid = getUid(ctx);
  const chatId = ctx.chat?.id;
  if (chatId && opts.cleanup !== false) await cleanupTrackedMessages(uid, chatId, ctx.api, true);
  let sent: any;
  try { sent = await ctx.reply(text, { parse_mode: "HTML", link_preview_options: { is_disabled: true }, ...extra }); }
  catch (e) { console.error("HTML reply failed:", (e as Error)?.message ?? e); sent = await ctx.reply(htmlToPlain(text).slice(0, 4000), extra); }
  if (sent?.message_id) await trackMessageId(uid, sent.message_id).catch(() => undefined);
  return sent;
}

const OVERLOADED_REPLY = "Gemini сейчас перегружен (ошибка 503). Повтори через минуту.";

async function sendBlocks(ctx: Context, blocks: string[], extra: any = {}) {
  const uid = getUid(ctx);
  const chatId = ctx.chat?.id;
  if (chatId) await cleanupTrackedMessages(uid, chatId, ctx.api, true);
  const msgs = chunkBlocks(blocks);
  for (let i = 0; i < msgs.length; i++) await html(ctx, msgs[i], i === msgs.length - 1 ? extra : {}, { cleanup: false });
}

async function coachReply(ctx: Context, uid: string, text: string, p: ProfileRow) {
  if (!(await ensureAiAllowed(ctx))) return;
  await ctx.replyWithChatAction("typing");
  const [savedTrain, history] = await Promise.all([getLatestPlan(uid, "train"), getRecentChat(uid, 6)]);
  let ans: string;
  try { ans = await askCoach(text, profileText(p), savedTrain?.content, history); }
  catch (e) { console.error("coach failed:", e); const sent = await html(ctx, escapeHtml(isOverloaded(e) ? OVERLOADED_REPLY : "Не получилось ответить. Попробуй ещё раз.")); return sent; }
  if (isOffTopic(ans)) { return html(ctx, escapeHtml(OFF_TOPIC_REPLY)); }
  const clean = ans.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, "$1 $2").slice(0, 3800);
  const chatId = ctx.chat?.id;
  if (chatId) await cleanupTrackedMessages(uid, chatId, ctx.api, true);
  const sent = await ctx.reply(clean, { link_preview_options: { is_disabled: true }, reply_markup: homeKeyboard() });
  if (sent?.message_id) await trackMessageId(uid, sent.message_id).catch(() => undefined);
  await addChatMessages(uid, [{ role: "user", content: text }, { role: "assistant", content: clean }]).catch(() => undefined);
  return sent;
}

// ---------- screens / keyboards ----------

function mainScreenText(p: ProfileRow | null) {
  if (!p) {
    return [bold("FitBot"), "", "Профиль не заполнен.", "Команда: <code>/profile Имя - возраст - вес - рост - программа - кбжу - веса</code>"].join("\n");
  }
  const x = p.raw ?? {};
  const name = escapeHtml(x.name || "Атлет");
  const prog = x.program_name ? `\nПрограмма: ${escapeHtml(String(x.program_name))}` : "";
  return [
    bold("FitBot — сводка"),
    `Пользователь: ${name}`,
    `Параметры: ${p.profile.age} лет, ${p.profile.heightCm} см, ${p.profile.weightKg} кг${prog}`,
    `Цель КБЖУ: ${p.targets.kcal} ккал (Б ${p.targets.protein} / Ж ${p.targets.fat} / У ${p.targets.carbs})`,
    x.base_weights ? `Базовые веса: ${escapeHtml(String(x.base_weights))}` : "Базовые веса: не заданы"
  ].join("\n");
}


async function aiCoachReply(ctx: Context, uid: string, text: string, p: ProfileRow) {
  const isAdmin = String(uid) === String(env.ALLOWED_USER_ID);
  const billing = await getBillingStatus(uid, env.ALLOWED_USER_ID).catch(() => null as any);
  const isPro = !!billing?.hasSubscription;
  if (!isAdmin && !isPro) {
    const dateKey = getUserDateKey(p as any);
    const usage = await getCoachDailyUsage(uid, dateKey).catch(() => ({ used: 0, limit: 2, remaining: 2, isLimited: false }));
    if (usage.isLimited) {
      const kb = new InlineKeyboard();
      btn(kb, "💎 Подписка PRO", "cmd:sub", "sub", "success"); kb.row();
      btn(kb, "🏠 Главное меню", "nav:home", "home", "primary");
      await html(ctx, "⏳ Дневной лимит вопросов ИИ-тренеру исчерпан (2 из 2 на сегодня). Новые вопросы откроются завтра, или оформи FitBot PRO для снятия ограничений.", { reply_markup: kb });
      return;
    }
    await incrementCoachDailyUsage(uid, dateKey).catch(() => undefined);
  }
  if (!(await ensureAiAllowed(ctx))) return;
  await ctx.replyWithChatAction("typing");
  const date = today();
  const [todayItems, history] = await Promise.all([getFoodEntriesByDate(uid, date, TZ).catch(() => [] as any[]), getRecentChat(uid, 6)]);
  const eaten = sumMacros(todayItems as any[]);
  const todaySummary = `Дата: ${date}. Съедено: ${Math.round(eaten.kcal)} ккал, Б ${Math.round(eaten.protein)} / Ж ${Math.round(eaten.fat)} / У ${Math.round(eaten.carbs)}. Цель: ${p.targets.kcal} ккал, Б ${p.targets.protein} / Ж ${p.targets.fat} / У ${p.targets.carbs}.`;
  let ans: string;
  try {
    ans = await askFitnessCoach({ question: text, profileContext: await eatenContext(uid, p, date), todaySummary, history });
  } catch (e) {
    console.error("ai_coach failed:", e);
    return html(ctx, escapeHtml(isOverloaded(e) ? OVERLOADED_REPLY : "Не получилось ответить. Попробуй ещё раз."), { reply_markup: homeKeyboard() });
  }
  const clean = ans.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, "$1: $2").replace(/\[([^\]]+)\]\([^\)]+\)/g, "$1").trim();
  await addChatMessages(uid, [{ role: "user", content: text }, { role: "assistant", content: clean }]).catch(() => undefined);
  return html(ctx, escapeHtml(clean), { reply_markup: homeKeyboard() });
}

function looksLikeTrackerText(text: string) {
  const t = String(text || "").trim();
  if (!t) return false;
  if (/^#support\b/i.test(t)) return true;
  if (parseMeasurement(t)) return true;
  if (isWorkoutText(t)) return true;
  if (looksLikeProfileForm(t)) return true;
  if (isFoodMentionText(t) || (hasFoodAmount(t) && !isAnalysisText(t))) return true;
  if (isAnalysisText(t)) return true;
  return false;
}

function mainInlineKeyboard() {
  const kb = new InlineKeyboard();
  btn(kb, "Команды и управление", "nav:menu", "menu", "success"); kb.row();
  btn(kb, "Сегодня", "nav:today", "today"); btn(kb, "Прогресс", "nav:progress", "progress"); kb.row();
  btn(kb, "ИИ-тренер", "nav:ai_chat", "coach");
  return kb;
}

function commandsInlineKeyboard() {
  const kb = new InlineKeyboard();
  btn(kb, "📖 Как пользоваться", "nav:guide", "guide", "success"); kb.row();
  btn(kb, "👤 Профиль", "cmd:profile", "profile"); btn(kb, "📊 Сегодня", "nav:today", "today"); kb.row();
  btn(kb, "🏋️ План тренировок", "cmd:plan_train", "train"); btn(kb, "🥗 План питания", "cmd:plan_food", "food"); kb.row();
  btn(kb, "🗑 Удалить еду", "cmd:del_food", "delete"); btn(kb, "📈 Прогресс", "nav:progress", "progress"); kb.row();
  btn(kb, "🔔 Пинги", "cmd:pings", "pings"); btn(kb, "💎 Подписка", "cmd:sub", "sub"); kb.row();
  btn(kb, "🧹 Очистить", "cmd:clear", "clear"); btn(kb, "🆘 Поддержка", "cmd:support", "support"); kb.row();
  btn(kb, "🏠 Главное меню", "nav:home", "home", "primary");
  return kb;
}

function fmtNum(v: any){ const n=Number(v); return Number.isFinite(n)? (Math.round(n*10)/10).toString().replace(/\.0$/, '') : String(v ?? ''); }
function formatDateShort(iso?: string | null) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString("ru-RU");
}

function homeKeyboard() {
  const kb = new InlineKeyboard();
  btn(kb, "Главное меню", "nav:home", "home");
  return kb;
}

function backToMenuKeyboard() {
  const kb = new InlineKeyboard();
  btn(kb, "Меню", "nav:menu", "menu");
  return kb;
}

function cacheKeyHash(parts: unknown[]): string {
  return createHash("sha1").update(JSON.stringify(parts)).digest("hex").slice(0, 16);
}


function todayInlineKeyboard() {
  const kb = new InlineKeyboard();
  btn(kb, "Закрыть день", "day_close", "close", "success");
  btn(kb, "Удалить еду", "cmd:del_food", "delete"); kb.row();
  btn(kb, "Прогресс", "nav:progress", "progress");
  btn(kb, "Главное меню", "nav:home", "home");
  return kb;
}

function progressKeyboard() {
  const kb = new InlineKeyboard();
  btn(kb, "Сегодня", "nav:today", "today");
  btn(kb, "Главное меню", "nav:home", "home");
  return kb;
}

async function showProgress(ctx: Context, _edit: boolean) {
  const uid = getUid(ctx);
  const endDate = today();
  const weekAgoIso = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const [p, latest, weekAgo, metrics7, workouts7, avg7] = await Promise.all([
    getProfile(uid),
    getLatestBodyMetric(uid),
    getBodyMetricWeekAgo(uid, weekAgoIso),
    getRecentBodyMetrics(uid, 7),
    getRecentWorkoutLogs(uid, 200),
    getWeeklyNutritionAvg(uid, endDate, TZ),
  ]);
  if (!p) { await html(ctx, "Сначала заполни профиль через кнопку <👤 Профиль>.", { reply_markup: backToMenuKeyboard() }); return; }

  const lastW = latest?.weightKg ?? p.profile.weightKg;
  const prevW = weekAgo?.weightKg ?? null;
  const deltaW = (lastW != null && prevW != null) ? Number((lastW - prevW).toFixed(1)) : null;
  const waist = latest?.waistCm ?? null;
  const a7: any = avg7 as any;
  const kcalAvg = a7?.avgKcal ? Math.round(a7.avgKcal) : (a7?.kcal ? Math.round(a7.kcal) : 0);
  const pAvg = a7?.avgProtein ? Math.round(a7.avgProtein) : (a7?.protein ? Math.round(a7.protein) : 0);
  const fAvg = a7?.avgFat ? Math.round(a7.avgFat) : (a7?.fat ? Math.round(a7.fat) : 0);
  const cAvg = a7?.avgCarbs ? Math.round(a7.avgCarbs) : (a7?.carbs ? Math.round(a7.carbs) : 0);

  const workoutLines = (workouts7 || []).slice(0, 6).map((w: any) => {
    const d = String(w.created_at || w.createdAt || "").slice(0,10);
    return `${d}: ${w.exercise} ${w.weight_kg ?? w.weightKg ?? ""}кг ${w.reps_text ?? w.repsText ?? ""}`.trim();
  });

  const cacheKey = `progress:${uid}:${cacheKeyHash([lastW, prevW, waist, kcalAvg, pAvg, fAvg, cAvg, p.targets.kcal, p.targets.protein, p.targets.fat, p.targets.carbs, workoutLines])}`;
  const photo = () => renderProgressCardPng({
    currentWeightKg: lastW ?? 0,
    startWeightKg: prevW ?? lastW ?? 0,
    targetKcal: p.targets.kcal,
    avgKcal7: kcalAvg,
    avgProtein7: pAvg,
    avgFat7: fAvg,
    avgCarbs7: cAvg,
    weightSeries: (metrics7 || []).map((m: any) => ({ date: String(m.created_at || m.date || "").slice(5,10), weightKg: Number(m.weight_kg ?? m.weightKg ?? 0) })).filter((x:any)=>x.weightKg>0).reverse(),
    topExercises: workoutLines.map((s: string) => ({ name: s, value: "" })),
    recommendation: "Держи план: белок, шаги и прогрессия в тренировках."
  } as any);
  const caption = [bold("📈 Прогресс"), deltaW != null ? `Вес: ${fmtNum(lastW)} кг (${deltaW > 0 ? "+" : ""}${fmtNum(deltaW)} кг за неделю)` : `Вес: ${fmtNum(lastW)} кг`].join("\n");
  await showPhotoScreen(ctx, { photo, caption, keyboard: progressKeyboard(), filename: "progress.png", cacheKey });
}

async function showSubscription(ctx: Context) {
  const uid = getUid(ctx);
  const [st] = await Promise.all([
    getBillingStatus(uid, env.ALLOWED_USER_ID).catch(() => ({ active: false, trialActive: false, subscriptionActive: false, trialUsed: 0, trialRemaining: 0, requestsUsed: 0, requestsLeft: 0 } as any))
  ]);

  const status = st as any;
  const lines: string[] = [];
  lines.push(bold("💎 Подписка FitBot"));
  if (status.subscriptionActive) lines.push(`Статус: PRO до ${formatDateShort(String(status.subscriptionUntil || ""))}`);
  else if (status.trialActive) lines.push(`Статус: триал (осталось ${Number(status.trialRemaining ?? 0)} из 15 AI-запросов)`);
  else lines.push("Статус: без активного доступа");
  lines.push(`Лимиты: ${Number(status.requestsUsed ?? 0)}/15 AI-запросов использовано`);
  lines.push("");
  lines.push("PRO даёт: разбор еды по фото/тексту, генерацию планов, AI-коучинг и аналитику.");
  lines.push("Цена: ⭐ 250 Stars / 390 ₽ за 30 дней.");

    const kb = new InlineKeyboard();
  btn(kb, "⭐ Оплатить 250 Stars (30 дн.)", "pay:stars", "pay", "success"); kb.row();
  if (process.env.YOOKASSA_SHOP_ID?.trim() && process.env.YOOKASSA_SECRET_KEY?.trim()) { btn(kb, "⚡ Оплатить по СБП — 390 ₽", "pay:yookassa_sbp", "pay", "success"); kb.row(); }
  if (process.env.YOOKASSA_SHOP_ID?.trim() && process.env.YOOKASSA_SECRET_KEY?.trim() && String(uid) === String(process.env.ALLOWED_USER_ID || "").trim()) { btn(kb, "🧪 Тест СБП — 1 ₽ (только админ)", "pay:yookassa_sbp_test", "pay", "primary"); kb.row(); }
  if (process.env.YOOKASSA_PROVIDER_TOKEN?.trim()) { btn(kb, "💳 Карта РФ — 390 ₽ (30 дн.)", "pay:yookassa", "pay", "success"); kb.row(); }
  if ((env as any).YOOKASSA_LINK) { btnUrl(kb, "🔗 Оплата по ссылке", String((env as any).YOOKASSA_LINK), "card", "primary"); kb.row(); }
  btn(kb, "🎁 Пригласить друга (+5 дней)", "sub:invite", "gift"); kb.row();
  btn(kb, "🏠 Главное меню", "nav:home", "home", "primary");

  const photo = () => renderMainBannerPng();
  const caption = lines.join("\n").slice(0, 1000);
  await showPhotoScreen(ctx, { photo, caption, keyboard: kb, filename: "sub.png", cacheKey: "banner:main" });
}

async function showPlanScreen(ctx: Context, kind: "train" | "food", pageIndex = 0, _edit = false, notice?: string) {
  const uid = getUid(ctx);
  const [, plan] = await Promise.all([
    getProfile(uid),
    getLatestPlan(uid, kind)
  ]);
  const planText = String((plan as any)?.content || (plan as any)?.plan_text || (plan as any)?.planText || "").trim();
  if (!planText) {
    const kb = new InlineKeyboard();
    btn(kb, "⚡ Сгенерировать ИИ", `plan_gen:${kind}`, "ai", "success"); kb.row();
    btn(kb, "💾 Запомнить свой план", `plan_save_mode:${kind}`, "save"); kb.row();
    btn(kb, "🏠 Главное меню", "nav:home", "home", "primary");
    const title = kind === "train" ? "🏋️ План тренировок" : "🥗 План питания";
    const msg = notice ? `${escapeHtml(notice)}\n\n` : "";
    await html(ctx, `${msg}<b>${title}</b>\nПлана пока нет. Можно сгенерировать ИИ или сохранить свой.`, { reply_markup: kb });
    return;
  }

  const title = kind === "train" ? "План тренировок" : "План питания";
  const caption = [notice ? escapeHtml(notice) : "", `<b>${title}</b>`].filter(Boolean).join("\n").slice(0, 1000);
  const cards = await renderPlanCardsPng({ kind, planText });

  const kb = new InlineKeyboard();
  btn(kb, "🧠 Спросить / Заменить в плане", `plan_ask:${kind}`, "ai"); kb.row();
  btn(kb, "💾 Запомнить свой план", `plan_save_mode:${kind}`, "save");
  btn(kb, "⚡ Сгенерировать ИИ", `plan_gen:${kind}`, "ai", "success"); kb.row();
  btn(kb, "🏠 Главное меню", "nav:home", "home", "primary");

  if (cards.length <= 1) {
    const cacheKey = `plan:${kind}:${uid}:${String((plan as any)?.id ?? "0")}:${cacheKeyHash([planText])}:1`;
    const photo = () => cards[0];
    await showPhotoScreen(ctx, { photo, caption, keyboard: kb, filename: `plan_${kind}.png`, cacheKey });
    return;
  }

  // 2 fullscreen cards: send as one album + separate controls message.
  const chatId = (ctx.chat as any)?.id;
  if (chatId) {
    const screenId = await getLastScreenMessageId(uid).catch(() => null);
    if (screenId) {
      try { await ctx.api.deleteMessage(chatId, screenId); } catch {}
      await setLastScreenMessageId(uid, null).catch(() => undefined);
    }
    await cleanupTrackedMessages(uid, chatId, ctx.api, true).catch(() => undefined);
  }

  const media = cards.map((buf, idx) => ({
    type: "photo" as const,
    media: new InputFile(buf, `plan_${kind}_${idx + 1}.png`),
    ...(idx === 0 ? { caption, parse_mode: "HTML" as const } : {}),
  }));
  const sentGroup = await ctx.api.sendMediaGroup(chatId || ctx.chat!.id, media as any);
  for (const m of (sentGroup as any[]) || []) {
    if (m?.message_id) await trackMessageId(uid, Number(m.message_id)).catch(() => undefined);
  }

  const controls = await ctx.reply("Управление планом:", { reply_markup: kb } as any);
  if ((controls as any)?.message_id) {
    const mid = Number((controls as any).message_id);
    await trackMessageId(uid, mid).catch(() => undefined);
    await setLastScreenMessageId(uid, mid).catch(() => undefined);
  }
}
function buildTrainPlanRequest(days: number, split: string, accent: string, p: Awaited<ReturnType<typeof getProfile>>): string {
  const splitLabel: Record<string,string> = { fullbody:"фулбоди", upper_lower:"верх/низ", ppl:"PPL (тяни/толкай/ноги)", auto:"выбери лучший сплит сам" };
  const accentLabel: Record<string,string> = { back:"акцент на толщину и ширину спины", chest_shoulders:"акцент на грудь и плечи", arms:"акцент на руки (бицепс/трицепс)", legs_glutes:"акцент на ноги и ягодицы", balanced:"равномерно на всё тело" };
  const parts = [
    `Составь план тренировок на ${days} дня в неделю.`,
    `Формат/сплит: ${splitLabel[split] || split}.`,
    `Акцент: ${accentLabel[accent] || accent}.`,
  ];
  const goal = (p as any)?.profile?.goal || (p as any)?.raw?.goal;
  if (goal) parts.push(`Цель: ${String(goal)}.`);
  const t: any = (p as any)?.targets || {};
  if (t?.kcal) parts.push(`КБЖУ ориентира: ${Math.round(Number(t.kcal))} ккал, Б ${Math.round(Number(t.protein||0))} / Ж ${Math.round(Number(t.fat||0))} / У ${Math.round(Number(t.carbs||0))}.`);
  const bw = String((p as any)?.raw?.base_weights || "").trim();
  if (bw) parts.push(`Базовые веса/ориентиры: ${bw}.`);
  parts.push("Сделай конкретный план по дням с упражнениями, подходами и повторениями.");
  return parts.join(" ");
}

function buildFoodPlanRequest(meals: number, notes: string, p: Awaited<ReturnType<typeof getProfile>>): string {
  const notesLabel: Record<string,string> = { regular:"обычный рацион (гречка/курица/яйца и похожие простые продукты)", no_dairy:"без молочки", fast:"быстрая готовка, минимум времени" };
  const parts = [
    `Составь план питания на ${meals} приёма пищи в день.`,
    `Пожелания: ${notesLabel[notes] || notes}.`,
  ];
  const t: any = (p as any)?.targets || {};
  if (t?.kcal) parts.push(`Строго под КБЖУ: ${Math.round(Number(t.kcal))} ккал, Б ${Math.round(Number(t.protein||0))} г, Ж ${Math.round(Number(t.fat||0))} г, У ${Math.round(Number(t.carbs||0))} г.`);
  const goal = (p as any)?.profile?.goal || (p as any)?.raw?.goal;
  if (goal) parts.push(`Цель: ${String(goal)}.`);
  parts.push("Распиши по приёмам пищи с граммовками и примерным КБЖУ.");
  return parts.join(" ");
}

async function runPlanGeneration(ctx: Context, type: "train" | "food", req: string) {
  const uid = getUid(ctx); const p = await getProfile(uid);
  if (!p) { await html(ctx, "Сначала заполни профиль через кнопку <👤 Профиль>.", { reply_markup: backToMenuKeyboard() }); await maybeDeleteUserMessage(ctx); return; }
  if (!(await ensureAiAllowed(ctx))) { await maybeDeleteUserMessage(ctx); return; }
  await ctx.replyWithChatAction("typing");
  try {
    const plan = type === "train"
      ? await generateTrainingPlanText({ profileContext: profileText(p), request: req })
      : await generateFoodPlanText({ profileContext: profileText(p), request: req });
    await savePlan(uid, type, plan);
    await clearPending(uid);
    await showPlanScreen(ctx, type, 0, false, type === "train" ? "План тренировок сохранён." : "План питания сохранён.");
  } catch (e) {
    console.error(e);
    await html(ctx, `Ошибка генерации плана: ${escapeHtml(String((e as Error)?.message || e).slice(0,180))}`, { reply_markup: homeKeyboard() });
  }
  await clearPending(uid);
  await maybeDeleteUserMessage(ctx);
}

async function handleSavePlan(ctx: Context, type: "train" | "food", text: string) {
  const uid = getUid(ctx);
  const arg = String(text || "").replace(/^\/save_(train|food)(@\S+)?\s*/i, "").trim();
  if (!arg) {
    await setPendingAction(uid, type === "train" ? "save_train" : "save_food");
    const title = type === "train" ? "💾 Сохранить свой план тренировок" : "💾 Сохранить свой план питания";
    const hint = type === "train"
      ? "Пришли текст плана одним сообщением или фото/файл. Я сохраню его в разделе плана тренировок."
      : "Пришли текст рациона одним сообщением или фото/файл. Я сохраню его в разделе плана питания.";
    const tmpl = type === "train" ? "День 1:\nЖим 4x6-8\nТяга 4x8-10" : "Завтрак: творог 200 г + банан\nОбед: рис 200 г + курица 150 г";
    await showCommandHint(ctx, title, hint, tmpl);
    await maybeDeleteUserMessage(ctx);
    return;
  }
  try {
    await savePlan(uid, type, arg);
    await clearPending(uid);
    await showPlanScreen(ctx, type, 0, false, type === "train" ? "План тренировок сохранён." : "План питания сохранён.");
  } catch (e) {
    console.error("save plan failed:", e);
    await html(ctx, `Ошибка сохранения: ${escapeHtml(String((e as Error)?.message || e).slice(0, 180))}`, { reply_markup: homeKeyboard() });
  }
  await maybeDeleteUserMessage(ctx);
}

async function showMain(ctx: Context, _edit = false) {
  const uid = getUid(ctx);
  const p = await getProfile(uid);
  const name = String(p?.raw?.name || ctx.from?.first_name || "Атлет");
  const cacheKey = p
    ? `main:${uid}:${cacheKeyHash([name, p.profile.age, p.profile.heightCm, p.profile.weightKg, p.profile.goal, p.raw?.program_name, p.targets.kcal, p.targets.protein, p.targets.fat, p.targets.carbs, p.raw?.base_weights])}`
    : `main:${uid}:empty:${cacheKeyHash([name])}`;
  const photo = () => renderMainCardPng(p ? {
    name,
    age: p.profile.age,
    heightCm: p.profile.heightCm,
    weightKg: p.profile.weightKg,
    goal: p.profile.goal,
    programName: p.raw?.program_name ?? null,
    kcal: p.targets.kcal,
    protein: p.targets.protein,
    fat: p.targets.fat,
    carbs: p.targets.carbs,
    baseWeights: p.raw?.base_weights ?? null
  } : {
    name,
    age: null, heightCm: null, weightKg: null,
    goal: "не задана", programName: null,
    kcal: 0, protein: 0, fat: 0, carbs: 0, baseWeights: null
  });
  await showPhotoScreen(ctx, { photo, caption: "Выбери действие:", keyboard: mainInlineKeyboard(), filename: "main.png", cacheKey });
}

async function showCommandsMenu(ctx: Context) {
  await showPhotoScreen(ctx, { photo: () => menuBanner(), caption: "Нажми на команду для получения шаблона:", keyboard: commandsInlineKeyboard(), filename: "menu.png", cacheKey: "menu" });
}

async function showCommandHint(ctx: Context, title: string, instruction: string, template: string, keyboard?: InlineKeyboard, cacheKeyExtra = "") {
  const caption = `<b>${escapeHtml(title)}</b>\n${escapeHtml(instruction)}\n\n<code>${escapeHtml(template)}</code>`;
  await showPhotoScreen(ctx, { photo: () => renderCommandHintPng(title, instruction, template), caption, keyboard: keyboard ?? backToMenuKeyboard(), filename: "hint.png", cacheKey: `hint:${cacheKeyHash([title,instruction,template,cacheKeyExtra])}` });
}

const PROFILE_TEMPLATE_TEXT = `Имя: Иван
Возраст: 25
Рост: 180
Вес: 80
Цель: рекомпозиция
Программа: PPL 4 дня
КБЖУ: авто
Веса: жим 80, присед 100`;

function looksLikeProfileForm(text: string): boolean {
  const lines = String(text || "").split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (lines.length < 2) return false;
  let hits = 0;
  for (const line of lines) {
    const m = line.match(/^([A-Za-zА-Яа-яЁё _]+):\s*(.+)$/);
    if (!m) continue;
    const key = m[1].toLowerCase().replace(/ё/g, "е").trim();
    if (/(имя|возраст|рост|вес|цель|программа|кбжу|калор|веса|базы)/.test(key)) hits++;
  }
  return hits >= 2;
}

async function clearPending(uid: string) {
  await setPendingAction(uid, null).catch(() => undefined);
}

function parseGoalText(text: string): "cut" | "maintain" | "recomp" | "bulk" | null {
  const t = text.toLowerCase();
  if (/суш|похуд|дефицит|cut/.test(t)) return "cut";
  if (/поддерж|maintain|удерж/.test(t)) return "maintain";
  if (/набор|масс|bulk/.test(t)) return "bulk";
  if (/рекомп|тонус|композ|recomp/.test(t)) return "recomp";
  return null;
}

function parseWeightLine(text: string): { weightKg: number; waistCm?: number | null } | null {
  const m = parseMeasurement(text);
  if (!m) return null;
  return { weightKg: m.weightKg, waistCm: m.waistCm ?? null };
}

function parseWaistLine(text: string): { waistCm: number } | null {
  const t = text.toLowerCase().replace(/,/g, ".");
  const m = t.match(/(?:талия|пояс)\s*(\d{2,3}(?:\.\d{1,2})?)/i);
  if (!m) return null;
  const waistCm = Number(m[1]);
  if (!Number.isFinite(waistCm) || waistCm < 40 || waistCm > 200) return null;
  return { waistCm };
}

function isWorkoutText(text: string): boolean {
  const t = text.toLowerCase();
  if (/(^|\n)\s*(вес|талия)\b/.test(t)) return false;
  // plan/program requests should never be parsed as workout logs
  if (/(\bплан\b|программ|составь|найди|сделай|сплит|акцент)/i.test(t)) return false;
  if (/\d/.test(t) && /(кг|kg|х|x|подход|повтор|раз)/i.test(t) && /[a-zа-яё]{3,}/i.test(t)) return true;
  try {
    const parsed = parseSetLines(text);
    return !!(parsed && (parsed as any).sets && (parsed as any).sets.length > 0);
  } catch { return false; }
}

async function handleWorkout(uid: string, text: string): Promise<string> {
  const lines = text.split(/\n/).map(s => s.trim()).filter(Boolean);
  const saved: string[] = [];
  const skipped: string[] = [];
  for (const line of lines) {
    const parsed = parseSetLines(line);
    const sets = (parsed as any)?.sets ?? [];
    if (!sets.length) { skipped.push(line); continue; }
    for (const st of sets as any[]) {
      const weight = Number(st.weightKg ?? st.weight ?? 0) || 0;
      const reps = Number(st.reps ?? 0) || 0;
      const setsCount = Number(st.setsCount ?? st.sets ?? 1) || 1;
      const tng = weight * reps * setsCount;
      // delta vs previous
      let delta = "";
      try {
        const prev = await db.execute({ sql: "SELECT weight_kg, reps_text, tonnage FROM workout_logs WHERE user_id=? AND lower(exercise)=lower(?) ORDER BY created_at DESC LIMIT 1", args: [uid, String(st.exercise || "")] });
        const pr: any = prev.rows?.[0];
        if (pr) {
          const dw = weight - Number(pr.weight_kg || 0);
          const dt = tng - Number(pr.tonnage || 0);
          if (dw !== 0) delta = ` (${dw > 0 ? "+" : ""}${dw} кг)`;
          else if (dt !== 0) delta = ` (${dt > 0 ? "+" : ""}${dt})`;
        }
      } catch {}
      await addWorkoutLog(uid, st as any, tng);
      saved.push(`${st.exercise} ${weight ? weight + " кг" : ""} ${st.repsText || ""}${delta}`.trim());
    }
  }
  if (!saved.length) return "Не смог разобрать тренировку. Пример: <code>Жим 80 кг 5x5</code>";
  const out = ["<b>Тренировка записана</b>", ...saved.slice(0, 12).map(x => `• ${escapeHtml(x)}`)];
  if (skipped.length) out.push("", `Не разобрал: ${escapeHtml(skipped.slice(0,3).join("; "))}`);
  out.push("", "Цель на следующую тренировку: сохрани прогрессию и добавь +1 повтор или +2.5 кг, если подходы были уверенными.");
  return out.join("\n");
}

function looksLikeLabOrReport(text: string): boolean {
  return /анализ|кров|холест|витамин|феррит|гормон|оак|биохим/i.test(text);
}


bot.command("start", async ctx => {
  // remove old reply keyboard for users who still have it
  try {
    const tmp = await ctx.reply("Меню обновлено.", { reply_markup: { remove_keyboard: true } });
    await ctx.api.deleteMessage(tmp.chat.id, tmp.message_id).catch(() => undefined);
  } catch {}
  const uid = getUid(ctx);
  const seen = await rememberTelegramUser(uid, ctx.from?.username, ctx.from?.first_name).catch(() => ({ isNew: false }));
  const payload = commandArg(ctx);
  const attr = await saveUserAttribution(uid, payload).catch(() => null);
  // keep username fresh (saveUserAttribution creates row too)
  await rememberTelegramUser(uid, ctx.from?.username, ctx.from?.first_name).catch(() => undefined);

  if (seen.isNew && String(uid) !== String(env.ALLOWED_USER_ID)) {
    const uname = ctx.from?.username ? `@${ctx.from.username}` : "(без username)";
    const name = ctx.from?.first_name || "Без имени";
    const source = (attr as any)?.source || payload || "direct";
    const msg = `🆕 Новый пользователь: ${name} (${uname} | id: ${uid}), источник: ${source || "direct"}`;
    const sentNotice = await ctx.api.sendMessage(String(env.ALLOWED_USER_ID), msg).catch(() => null);
    if ((sentNotice as any)?.message_id) await trackMessageId(String(env.ALLOWED_USER_ID), Number((sentNotice as any).message_id)).catch(() => undefined);
  }

  if (attr?.bonusGranted && attr.inviterUserId) {
    const sentInv = await ctx.api.sendMessage(String(attr.inviterUserId), "🎁 По твоей ссылке зарегистрировался друг! Тебе начислено +5 дней FitBot PRO.").catch(() => null);
    if ((sentInv as any)?.message_id) await trackMessageId(String(attr.inviterUserId), Number((sentInv as any).message_id)).catch(() => undefined);
  }
  const ob = await getOnboardingState(uid).catch(() => ({ step: null, draft: {} as any }));
  const p = await getProfile(uid);
  if (ob.step) {
    await showOnboardingStep(ctx, ob.step, ob.draft || {});
  } else if (!profileIsReady(p)) {
    await startOnboarding(ctx);
  } else {
    await showMain(ctx, false);
  }
  await maybeDeleteUserMessage(ctx);
});
async function handleProfileText(ctx: Context, rawText: string) {
  const uid = getUid(ctx);
  const arg = String(rawText || "").replace(/^\/profile(?:@\S+)?\s*/i, "").trim();
  if (!arg) {
    await showCommandHint(ctx, "👤 Профиль", "Скопируй шаблон, заполни нужные строки и отправь обычным сообщением. Можно заполнить только часть полей. КБЖУ: авто или 2800/180/80/320.", PROFILE_TEMPLATE_TEXT);
    return;
  }
  try {
    const parsed = parseProfileCommand("/profile\n" + arg);
    if (!parsed) { await html(ctx, "Не удалось разобрать анкету. Нажми «👤 Профиль» в меню и отправь шаблон.", { reply_markup: homeKeyboard() }); await maybeDeleteUserMessage(ctx); return; }

    const existingRaw = await getProfileRaw(uid);
    const sex = (String(existingRaw?.sex ?? "male") === "female" ? "female" : "male") as "male"|"female";
    const age = parsed.age ?? (existingRaw?.age != null ? Number(existingRaw.age) : null);
    const heightCm = parsed.heightCm ?? (existingRaw?.height_cm != null ? Number(existingRaw.height_cm) : null);
    const weightKg = parsed.weightKg ?? (existingRaw?.weight_kg != null ? Number(existingRaw.weight_kg) : null);
    const goal = parsed.goal ?? ((String(existingRaw?.goal ?? "recomp") as any) || "recomp");
    const activity = (String(existingRaw?.activity_level ?? "medium") === "low" ? "low" : String(existingRaw?.activity_level ?? "medium") === "high" ? "high" : "medium") as "low"|"medium"|"high";
    const shouldAutoKbju = parsed.autoKbju || (parsed.targetKcal == null && (parsed.age != null || parsed.heightCm != null || parsed.weightKg != null || parsed.goal != null));
    let targets = { kcal: parsed.targetKcal, protein: parsed.targetProtein, fat: parsed.targetFat, carbs: parsed.targetCarbs };
    if (shouldAutoKbju && age && heightCm && weightKg) {
      try {
        const t = calcOnboardingTargets({ sex, age, heightCm, weightKg, goal, activity });
        targets = { kcal: t.kcal, protein: t.protein, fat: t.fat, carbs: t.carbs };
      } catch {}
    }

    await upsertProfileCommand(uid, {
      name: parsed.name,
      age: parsed.age,
      weightKg: parsed.weightKg,
      heightCm: parsed.heightCm,
      goal: parsed.goal,
      programName: parsed.programName,
      baseWeights: parsed.baseWeights,
      targetKcal: targets.kcal,
      targetProtein: targets.protein,
      targetFat: targets.fat,
      targetCarbs: targets.carbs,
    } as any);
    const p = await getProfile(uid);
    if (p) {
      const raw = p.raw as any;
      const photo = () => renderMainCardPng({
        name: raw.name ?? ctx.from?.first_name ?? "Атлет",
        age: Number(raw.age ?? 0),
        heightCm: Number(raw.height_cm ?? 0),
        weightKg: Number(raw.weight_kg ?? 0),
        goal: String(raw.goal ?? "recomp"),
        programName: raw.program_name ?? null,
        kcal: p.targets.kcal,
        protein: p.targets.protein,
        fat: p.targets.fat,
        carbs: p.targets.carbs,
        baseWeights: raw.base_weights ?? null
      });
      await showPhotoScreen(ctx, { photo, caption: `Профиль сохранён.\n${profileText(p)}`, keyboard: mainInlineKeyboard(), filename: "main.png" });
    } else {
      await html(ctx, "Профиль сохранён, но не удалось собрать карточку. Открой /start.", { reply_markup: homeKeyboard() });
    }
  } catch (e) {
    console.error("profile save failed:", e);
    await html(ctx, `Ошибка сохранения профиля: ${escapeHtml(String((e as Error)?.message || e).slice(0,180))}`, { reply_markup: homeKeyboard() });
  }
  await clearPending(uid);
  await maybeDeleteUserMessage(ctx);
}

bot.command("profile", async ctx => {
  const arg = commandArg(ctx);
  if (!arg) {
    await setPendingAction(getUid(ctx), "profile");
    await showCommandHint(ctx, "👤 Профиль", "Скопируй шаблон, заполни нужные строки и отправь обычным сообщением. Можно заполнить только часть полей. КБЖУ: авто или 2800/180/80/320.", PROFILE_TEMPLATE_TEXT);
    await maybeDeleteUserMessage(ctx);
    return;
  }
  await handleProfileText(ctx, ctx.message?.text ?? ctx.message?.caption ?? arg);
});

bot.command("today", async ctx => { await showToday(ctx, false); await maybeDeleteUserMessage(ctx); });
bot.command("progress", async ctx => { await showProgress(ctx, false); await maybeDeleteUserMessage(ctx); });


async function ensureAiAllowed(ctx: Context): Promise<boolean> {
  const uid = getUid(ctx);
  const rl = await checkAiRateLimit(uid);
  if (!rl.allowed) {
    const sec = Math.max(1, Math.ceil((rl.retryAfterMs ?? 4000) / 1000));
    await html(ctx, `⏳ Слишком часто. Подожди ${sec} сек и попробуй ещё раз.`, { reply_markup: homeKeyboard() });
    return false;
  }
  const q = await checkAndConsumeAiQuota(uid, env.ALLOWED_USER_ID);
  if (q.allowed) return true;
  const reason = q.reason === "daily_limit"
    ? "Дневной лимит AI на сегодня исчерпан (30 запросов). Лимит обновится завтра."
    : "Пробный период завершён (3 дня или 15 AI-запросов). Оформи подписку, чтобы продолжить.";
  await html(ctx, escapeHtml(reason));
  await showSubscription(ctx);
  return false;
}

async function showToday(ctx: Context, edit: boolean) {
  const uid = getUid(ctx);
  const date = today();
  const [p, items] = await Promise.all([getProfile(uid), getFoodEntriesByDate(uid, date, TZ)]);
  if (!p) { await html(ctx, "Сначала заполни профиль через кнопку <👤 Профиль>.", { reply_markup: backToMenuKeyboard() }); return; }
  const eaten = sumMacros(items);
  const lines = items.slice(0, 12).map((x: any) => `${x.description} — ${Math.round(Number(x.kcal || 0))} ккал`);
  const totalsLine = `Итого: ${Math.round(eaten.kcal)} / ${p.targets.kcal} ккал • Б ${Math.round(eaten.protein)}/${p.targets.protein} • Ж ${Math.round(eaten.fat)}/${p.targets.fat} • У ${Math.round(eaten.carbs)}/${p.targets.carbs}`;
  const cacheKey = `today:${uid}:${date}:${cacheKeyHash([p.targets.kcal,p.targets.protein,p.targets.fat,p.targets.carbs,items.map((x:any)=>[x.id,x.description,x.kcal,x.protein,x.fat,x.carbs])])}`;
  const photo = () => renderTodayCardPng({
    dateLabel: formatDateShort(date),
    eaten: { kcal: Math.round(eaten.kcal), protein: Math.round(eaten.protein), fat: Math.round(eaten.fat), carbs: Math.round(eaten.carbs) },
    target: { kcal: p.targets.kcal, protein: p.targets.protein, fat: p.targets.fat, carbs: p.targets.carbs },
    summary: totalsLine,
    foods: lines
  });
  const caption = [bold(`Сегодня • ${formatDateShort(date)}`), escapeHtml(totalsLine)].join("\n");
  await showPhotoScreen(ctx, { photo, caption, keyboard: todayInlineKeyboard(), filename: "today.png", cacheKey });
}

bot.callbackQuery(/^del_food:(\d+)$/, async ctx => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  const id = Number(ctx.match?.[1] ?? ""); const uid = getUid(ctx);
  const row = await deleteFoodEntry(uid, id);
  if (!row) { await html(ctx, "Запись не найдена.", { reply_markup: homeKeyboard() }); return; }
  const p = await getProfile(uid); if (!p) return;
  const items = await getFoodEntriesByDate(uid, today(), TZ);
  const eaten = sumMacros(items);
  await html(ctx, `Удалено: ${escapeHtml(row.description)}.\nИтого за сегодня: ${Math.round(eaten.kcal)} ккал (Б ${Math.round(eaten.protein)} / Ж ${Math.round(eaten.fat)} / У ${Math.round(eaten.carbs)}).`);
});

// ---------- text ----------



const ONBOARDING_SKIP = (() => { const kb = new InlineKeyboard(); btn(kb, "⏭ Пропустить и начать позже", "ob:skip", "nav"); return kb; })();

function profileIsReady(p: Awaited<ReturnType<typeof getProfile>>) {
  if (!p) return false;
  const t = (p as any).targets;
  const kcal = Number(t?.kcal ?? 0);
  const age = Number((p as any).profile?.age ?? (p as any).raw?.age ?? 0);
  const weight = Number((p as any).profile?.weightKg ?? (p as any).raw?.weight_kg ?? 0);
  return kcal > 0 && age > 0 && weight > 0;
}

async function startOnboarding(ctx: Context) {
  const uid = getUid(ctx);
  await ensureOnboardingProfile(uid);
  await showOnboardingStep(ctx, "goal", {});
}

async function showOnboardingStep(ctx: Context, step: string, draft: any) {
  const kb = new InlineKeyboard();
  if (step === "goal") {
    btn(kb, "🔥 Похудение / Сушка", "ob:goal:cut", "goal", "primary"); btn(kb, "⚖️ Поддержание формы", "ob:goal:maintain", "goal", "primary"); kb.row();
    btn(kb, "🔄 Тонус / Рекомпозиция", "ob:goal:recomp", "goal", "primary"); btn(kb, "💪 Набор массы", "ob:goal:bulk", "goal", "primary"); kb.row();
    btn(kb, "⏭ Пропустить и начать позже", "ob:skip", "nav");
    await html(ctx, `${bold("Быстрый старт (1/5)")}\nВыбери цель — под неё я рассчитаю КБЖУ:`, { reply_markup: kb });
    return;
  }
  if (step === "sex") {
    btn(kb, "👨 Мужской", "ob:sex:male", "gender", "primary"); btn(kb, "👩 Женский", "ob:sex:female", "gender", "primary"); kb.row();
    btn(kb, "⬅️ Назад", "ob:back:goal", "nav"); btn(kb, "⏭ Пропустить", "ob:skip", "nav");
    await html(ctx, `${bold("Быстрый старт (2/5)")}\nПол:`, { reply_markup: kb });
    return;
  }
  if (step === "activity") {
    btn(kb, "🚶 Низкая", "ob:act:low", "activity", "primary"); btn(kb, "🏃 Средняя", "ob:act:medium", "activity", "primary"); kb.row();
    btn(kb, "🔥 Высокая", "ob:act:high", "activity", "primary"); kb.row();
    btn(kb, "⬅️ Назад", "ob:back:sex", "nav"); btn(kb, "⏭ Пропустить", "ob:skip", "nav");
    await html(ctx, `${bold("Быстрый старт (3/5)")}\nУровень активности:`, { reply_markup: kb });
    return;
  }
  if (step === "metrics") {
    btn(kb, "⏭ Пропустить и начать позже", "ob:skip", "nav");
    await html(ctx, `${bold("Быстрый старт (4/5)")}\nНапиши через пробел: <code>возраст рост вес</code>\nПример: <code>25 178 82</code>`, { reply_markup: kb });
    return;
  }
  if (step === "tz") {
    for (const z of ONBOARDING_TIMEZONES.slice(0, 6) as any[]) {
      btn(kb, `🕒 ${String((z as any).label)}`, `ob:tz:${String((z as any).tz)}`, "nav"); kb.row();
    }
    btn(kb, "⏭ Пропустить и начать позже", "ob:skip", "nav");
    await html(ctx, `${bold("Быстрый старт (5/5)")}\nВыбери часовой пояс:`, { reply_markup: kb });
    return;
  }
  await html(ctx, "Продолжим настройку профиля.", { reply_markup: mainInlineKeyboard() });
}

function extractSupportUserId(text?: string | null): string | null {
  const m = String(text || "").match(/\buser_id:\s*(\d+)\b/i);
  return m?.[1] ?? null;
}

async function sendSupportReplyToUser(ctx: Context, targetUserId: string, replyText: string) {
  const clean = String(replyText || "").trim();
  if (!clean) { await html(ctx, "Пустой ответ. Напиши текст после команды или реплаем.", { reply_markup: homeKeyboard() }); return; }
  const msg = `💬 <b>Ответ поддержки:</b>\n\n${escapeHtml(clean)}`;
  const sent = await ctx.api.sendMessage(String(targetUserId), msg, { parse_mode: "HTML", reply_markup: homeKeyboard() });
  if (sent?.message_id) await trackMessageId(String(targetUserId), Number(sent.message_id)).catch(() => undefined);
  const adminUid = getUid(ctx);
  const adminChatId = ctx.chat?.id;
  if (adminChatId) await cleanupTrackedMessages(adminUid, adminChatId, ctx.api, true).catch(() => undefined);
  const confirm = await ctx.reply(`✅ Ответ отправлен пользователю ${targetUserId}`);
  if (confirm?.message_id) await trackMessageId(adminUid, Number(confirm.message_id)).catch(() => undefined);
}

async function handleSupportMessage(ctx: Context, text: string) {
  const uid = getUid(ctx);
  const clean = String(text || "").replace(/^\/support(?:@\S+)?\s*/i, "").replace(/^#support\b\s*/i, "").trim();
  if (!clean) { await showSupportScreen(ctx); return; }
  const adminId = env.ALLOWED_USER_ID;
  const from = ctx.from;
  const uname = from?.username ? `@${from.username}` : "(без username)";
  const name = [from?.first_name, from?.last_name].filter(Boolean).join(" ") || "(без имени)";
  const adminText = ["🆘 Обращение в поддержку", `user_id: ${uid}`, `Имя: ${name}`, `username: ${uname}`, "", clean].join("\n");
  try {
    const fwd = await ctx.api.sendMessage(String(adminId), adminText);
    if ((fwd as any)?.message_id) await trackMessageId(String(adminId), Number((fwd as any).message_id)).catch(() => undefined);
  } catch (e) { console.error("support forward failed:", (e as Error)?.message ?? e); }
  await html(ctx, "Обращение передано в поддержку. Ответим в ближайшее время.", { reply_markup: homeKeyboard() });
}

async function showSupportScreen(ctx: Context) {
  const caption = "🆘 <b>Поддержка FitBot</b>\nНапиши одним сообщением вопрос или проблему. Можно прикрепить фото.\nКоманда тоже работает: <code>/support текст</code>";
  const photo = () => renderSupportCardPng();
  await showPhotoScreen(ctx, { photo, caption, keyboard: homeKeyboard(), filename: "support.png", cacheKey: "support:v1" });
}

async function showPingsScreen(ctx: Context, status: any) {
  const enabled = !!(status?.enabled ?? status?.pings_enabled ?? status?.pingsEnabled);
  const caption = enabled
    ? "🔔 <b>Пинги включены</b>\n\nНапоминаю про еду, белок и контроль веса в удобное время."
    : "🔕 <b>Пинги выключены</b>\n\nМогу напоминать про еду, белок и контроль веса.";
  const kb = new InlineKeyboard();
  if (enabled) btn(kb, "🔕 Выключить пинги", "pings:off", "pings", "danger");
  else btn(kb, "🔔 Включить пинги", "pings:on", "pings", "success");
  kb.row();
  btn(kb, "🏠 Главное меню", "nav:home", "home", "primary");
  const photo = () => renderPingsCardPng({ enabled, timezone: String((status as any)?.timezone || "Europe/Moscow") });
  await showPhotoScreen(ctx, { photo, caption, keyboard: kb, filename: "pings.png", cacheKey: `pings:${enabled ? "on" : "off"}` });
}

async function togglePings(ctx: Context, enable: boolean) {
  const uid = getUid(ctx);
  await setPingsEnabled(uid, enable);
  await showPingsScreen(ctx, enable);
  await maybeDeleteUserMessage(ctx);
}

async function eatenContext(uid: string, p: ProfileRow, date: string): Promise<string> {
  const items = await getFoodEntriesByDate(uid, date, TZ).catch(() => [] as any[]);
  const eaten = sumMacros(items as any[]);
  const target = p.targets;
  return [
    `Профиль: ${profileText(p)}`,
    `Сегодня (${date}) уже съедено: ${Math.round(eaten.kcal)} ккал, Б ${Math.round(eaten.protein)} / Ж ${Math.round(eaten.fat)} / У ${Math.round(eaten.carbs)}`,
    `Цель: ${target.kcal} ккал, Б ${target.protein} / Ж ${target.fat} / У ${target.carbs}`,
  ].join("\n");
}

async function sendFoodClarification(ctx: Context, uid: string, assessment: any, date: string) {
  const options = Array.isArray(assessment?.options) ? assessment.options.slice(0, 4) : [];
  const draftId = await savePendingFoodRequest(uid, { date, clarification_text: String(assessment?.clarificationText || assessment?.clarification_text || "Уточни блюдо"), options: options as any });
  const kb = new InlineKeyboard();
  options.forEach((opt: any, idx: number) => {
    const name = String(opt.description || opt.name || "Вариант");
    const kcal = Math.round(Number(opt?.macros?.kcal ?? opt?.kcal ?? 0));
    const grams = opt?.grams ?? opt?.weight_g;
    const label = grams ? `${name} (${Math.round(Number(grams))} г) — ${kcal} ккал` : `${name} — ${kcal} ккал`;
    kb.text(`🍽 ${label.slice(0, 60)}`, `food_opt:${draftId}:${idx}`); if ((EMOJI_IDS as any).food) (kb as any).icon((EMOJI_IDS as any).food); (kb as any).style("primary"); kb.row();
  });
  btn(kb, "✏️ Ввести точнее", `food_edit:${draftId}`, "edit", "primary"); kb.row(); btn(kb, "🏠 Главное меню", "nav:home", "home", "primary");
  await html(ctx, `${bold("Нужно уточнить блюдо")}\n${escapeHtml(String(assessment?.clarificationText || assessment?.clarification_text || "Уточни порцию/состав, чтобы посчитать точнее."))}`, { reply_markup: kb });
}

async function logMeal(ctx: Context, uid: string, p: ProfileRow, meal: any, date: string) {
  const m: any = meal as any;
  const macros = {
    kcal: Number(m?.macros?.kcal ?? m?.kcal ?? 0),
    protein: Number(m?.macros?.protein ?? m?.protein ?? 0),
    fat: Number(m?.macros?.fat ?? m?.fat ?? 0),
    carbs: Number(m?.macros?.carbs ?? m?.carbs ?? 0),
  };
  await addFoodEntries(uid, [{
    description: String(m?.name || m?.description || "Еда"),
    grams: m?.grams != null ? Number(m.grams) : null,
    kcal: macros.kcal,
    protein: macros.protein,
    fat: macros.fat,
    carbs: macros.carbs
  } as any], now());
  const items = await getFoodEntriesByDate(uid, date, TZ);
  const eaten = sumMacros(items);
  const lines = [
    `✅ <b>Записал:</b> ${escapeHtml(String(m?.name || m?.description || "Еда"))} — ${Math.round(macros.kcal)} ккал (Б ${Math.round(macros.protein)} / Ж ${Math.round(macros.fat)} / У ${Math.round(macros.carbs)})`,
    `Итого за день: ${Math.round(eaten.kcal)} / ${p.targets.kcal} ккал (Б ${Math.round(eaten.protein)}/${p.targets.protein} • Ж ${Math.round(eaten.fat)}/${p.targets.fat} • У ${Math.round(eaten.carbs)}/${p.targets.carbs})`
  ];
  if (m?.note) lines.push(escapeHtml(String(m.note)));
  await html(ctx, lines.join("\n"), { reply_markup: todayInlineKeyboard() });
}

bot.command("pings", async ctx => {
  const uid = getUid(ctx);
  const status = await getPingsStatus(uid);
  await showPingsScreen(ctx, !!(status?.enabled ?? true));
  await maybeDeleteUserMessage(ctx);
});

async function clearChat(ctx: Context) {
  const uid = getUid(ctx);
  const chatId = ctx.chat?.id;
  if (!chatId) return;
  const triggerId = ctx.callbackQuery?.message?.message_id ?? ctx.message?.message_id;
  const recent = await getRecentMessageIds(uid).catch(() => [] as number[]);
  const lastScreen = await getLastScreenMessageId(uid).catch(() => null);
  const ids = new Set<number>([...recent, ...(lastScreen ? [lastScreen] : []), ...(triggerId ? [triggerId] : [])]);
  for (const id of ids) await safeDeleteMessage(ctx.api, chatId, id);
  await getAndClearRecentMessageIds(uid).catch(() => undefined);
  await setLastScreenMessageId(uid, null).catch(() => undefined);
  await showMain(ctx, false);
}

bot.command("clear", async ctx => { await clearPending(getUid(ctx)); await maybeDeleteUserMessage(ctx); await clearChat(ctx); });

bot.command("support", async ctx => {
  const text = commandArg(ctx);
  if (!text) {
    await setPendingAction(getUid(ctx), "support");
    await showSupportScreen(ctx);
  } else {
    await handleSupportMessage(ctx, `/support ${text}`);
  }
  await maybeDeleteUserMessage(ctx);
});

bot.command("reply", async ctx => {
  if (String(ctx.from?.id) !== String(env.ALLOWED_USER_ID)) { await maybeDeleteUserMessage(ctx); return; }
  await maybeDeleteUserMessage(ctx);
  const m = commandArg(ctx).match(/^(\d+)\s+([\s\S]+)$/);
  if (!m) { await html(ctx, "Формат: <code>/reply user_id текст</code>", { reply_markup: homeKeyboard() }); return; }
  await sendSupportReplyToUser(ctx, m[1], m[2]);
});

bot.command("ping", async ctx => {
  if (String(ctx.from?.id) !== String(env.ALLOWED_USER_ID)) { await maybeDeleteUserMessage(ctx); return; }
  const p = getPerfSnapshot();
  const nowMs = p.requestStartedAtMs ? Math.round(performance.now() - p.requestStartedAtMs) : 0;
  const region = process.env.VERCEL_REGION || "unknown";
  const line = `⚡ Pong! Всего: ${nowMs} мс | initDb: ${Math.round(p.lastInitDbMs)} мс | БД: ${Math.round(p.lastDbQueryMs)} мс (${p.lastDbQueryCount} запр.) | TG API: ${Math.round(p.lastTelegramApiMs)} мс (${p.lastTelegramApiCalls} вызов.) | Регион: ${region}`;
  console.log("[perf]", line);
  await ctx.reply(line);
  await maybeDeleteUserMessage(ctx).catch(() => undefined);
});

bot.command("gen_emojis", async ctx => {
  if (String(ctx.from?.id) !== String(env.ALLOWED_USER_ID)) { await maybeDeleteUserMessage(ctx); return; }
  await maybeDeleteUserMessage(ctx);
  await ctx.reply("⏳ Генерирую фирменные лаймовые иконки и загружаю в Telegram...");
  try {
    const map = await generateCustomEmojiMap({
      token: env.FIT_BOT_TOKEN,
      ownerUserId: env.ALLOWED_USER_ID,
      botUsername: (bot.botInfo as any)?.username || undefined,
    });
    await saveCustomEmojiMap(map);
    EMOJI_IDS = { ...EMOJI_IDS, ...map };
    emojiIdsLoaded = true;
    await html(ctx, "✅ Фирменные лаймовые иконки сгенерированы и активированы! Нажми «🏠 Главное меню», чтобы увидеть обновлённые кнопки.", { reply_markup: homeKeyboard() });
  } catch (e) {
    console.error("gen_emojis failed", e);
    await html(ctx, `❌ Не удалось сгенерировать иконки: <code>${escapeHtml(String((e as Error)?.message || e).slice(0, 400))}</code>`, { reply_markup: homeKeyboard() });
  }
});

bot.command("stats", async ctx => {
  if (String(ctx.from?.id) !== String(env.ALLOWED_USER_ID)) { await maybeDeleteUserMessage(ctx); return; }
  await maybeDeleteUserMessage(ctx);
  const st = await getAdminStats();
  const now = Date.now();
  const fmtDate = (iso?: string | null) => {
    if (!iso) return "—";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "—";
    return d.toLocaleDateString("ru-RU", { timeZone: "Europe/Moscow" });
  };

  type RecentUser = {
    userId: string; name: string | null; username: string | null; refSource: string | null;
    trialUntil: string | null; trialUsed: number; subscriptionUntil: string | null;
    weightKg: number | null; goal: string | null; onboardingStep: string | null;
  };
  const recent: RecentUser[] = (((st as any).recentUsers) || []).map((u: any) => ({ ...u }));

  const needLookup = recent.filter(u => (!u.username || !u.name));
  if (needLookup.length) {
    const results = await Promise.allSettled(needLookup.map(async (u) => {
      const chat = await ctx.api.getChat(Number(u.userId));
      const uname = (chat as any)?.username ? String((chat as any).username) : null;
      const fname = (chat as any)?.first_name ? String((chat as any).first_name) : null;
      const lname = (chat as any)?.last_name ? String((chat as any).last_name) : null;
      const fullName = [fname, lname].filter(Boolean).join(" ").trim() || null;
      return { userId: u.userId, username: uname, name: fullName || fname };
    }));
    for (const r of results) {
      if (r.status !== "fulfilled") continue;
      const v = r.value;
      const target = recent.find(x => x.userId === v.userId);
      if (!target) continue;
      if (!target.username && v.username) target.username = v.username;
      if (!target.name && v.name) target.name = v.name;
      if (v.username || v.name) {
        await rememberTelegramUser(v.userId, v.username ?? target.username, v.name ?? target.name).catch(() => undefined);
      }
    }
  }

  const statusInfo = (u: RecentUser) => {
    const subUntil = u.subscriptionUntil ? Date.parse(u.subscriptionUntil) : 0;
    if (subUntil > now) return { group: "pro" as const, label: `PRO до ${fmtDate(u.subscriptionUntil)}` };
    const trialUntil = u.trialUntil ? Date.parse(u.trialUntil) : 0;
    if (trialUntil > now) {
      const left = Math.max(0, 15 - Number(u.trialUsed || 0));
      return { group: "trial" as const, label: `Триал (ост. ${left}/15)` };
    }
    if (u.onboardingStep) return { group: "other" as const, label: `Онбординг (${u.onboardingStep})` };
    if (u.trialUntil || u.subscriptionUntil || Number(u.trialUsed || 0) > 0) return { group: "other" as const, label: "Доступ истёк" };
    return { group: "other" as const, label: "Новый / без доступа" };
  };

  const groups: Array<{ key: "pro"|"trial"|"other"; title: string; items: RecentUser[] }> = [
    { key: "pro", title: "💎 Активные PRO", items: [] },
    { key: "trial", title: "🎁 На триале", items: [] },
    { key: "other", title: "⏳ Онбординг / Без доступа", items: [] },
  ];
  for (const u of recent) {
    const g = statusInfo(u).group;
    (groups.find(x => x.key === g) || groups[2]).items.push(u);
  }

  const renderUser = (u: RecentUser, n: number) => {
    const name = escapeHtml(u.name || "Без имени");
    const id = escapeHtml(u.userId);
    const who = u.username
      ? `${name} (@${escapeHtml(u.username)} | <code>${id}</code>)`
      : `<a href="tg://user?id=${id}">${name}</a> (<code>${id}</code>)`;
    const source = escapeHtml(u.refSource || "direct");
    const status = escapeHtml(statusInfo(u).label);
    return `${n}. <b>${who}</b> · <i>${source}</i> — ${status}`;
  };

  const lines: string[] = [
    "📊 <b>Статистика FitBot</b>",
    `Пользователей всего: ${st.totalUsers}`,
    `Активных триалов: ${st.activeTrials}`,
    `Активных подписок: ${st.activeSubscriptions}`,
    `Платежей: ${st.paymentsCount}`,
    `Сумма Stars (XTR): ${st.starsSum}`,
    `Сумма RUB: ${st.rubSum}`,
    "",
    "<b>Источники (ref_source):</b>",
    ...(st.bySource.length ? st.bySource.map((x: any) => `• ${escapeHtml(x.source)}: ${x.count}`) : ["• (нет данных)"]),
  ];
  let n = 1;
  for (const g of groups) {
    lines.push("");
    lines.push(`<b>${g.title} (${g.items.length})</b>`);
    if (!g.items.length) { lines.push("• (нет)"); continue; }
    for (const u of g.items) lines.push(renderUser(u, n++));
  }
  const text = lines.join("\n");
  await html(ctx, text.length > 3900 ? text.slice(0, 3890) + "\n…" : text, { reply_markup: homeKeyboard() });
});

async function handleAppLink(ctx: Context) {
  const uid = getUid(ctx);
  const code = await createAppLinkCode(uid);
  if (!code) {
    await html(ctx, "Сначала заполни профиль в боте, потом открой приложение.", { reply_markup: homeKeyboard() });
    return;
  }
  await html(ctx,
    `📱 Код для входа в мобильное приложение FitBot: <code>${code}</code>\nВведи его в приложении, чтобы синхронизировать свой профиль, графики веса, КБЖУ и подписку PRO.`,
    { reply_markup: homeKeyboard() }
  );
}

bot.command("app", async ctx => { await handleAppLink(ctx); await maybeDeleteUserMessage(ctx); });

bot.command("sub", async ctx => { await showSubscription(ctx); await maybeDeleteUserMessage(ctx); });

bot.command("grant", async ctx => {
  const uid = getUid(ctx);
  if (String(uid) !== String(env.ALLOWED_USER_ID)) { await maybeDeleteUserMessage(ctx); return; }
  const parts = commandArg(ctx).split(/\s+/).filter(Boolean);
  const targetId = parts[0];
  const days = Number(parts[1] || 30);
  if (!targetId || !Number.isFinite(days) || days <= 0 || days > 3650) {
    await html(ctx, "Формат: <code>/grant user_id days</code>");
    await maybeDeleteUserMessage(ctx);
    return;
  }
  const res = await extendSubscription(targetId, Math.round(days), { provider: "manual", payload: `grant_by:${uid}` });
  await html(ctx, `Подписка выдана: ${escapeHtml(targetId)} на ${Math.round(days)} дн (до ${escapeHtml(formatDateShort((res as any).subscriptionUntil))}).`, { reply_markup: homeKeyboard() });
  await maybeDeleteUserMessage(ctx);
});

bot.command("plan_train", async ctx => {
  const arg = commandArg(ctx);
  if (!arg) { await clearPending(getUid(ctx)); await showPlanScreen(ctx, "train", 0, false); await maybeDeleteUserMessage(ctx); return; }
  await runPlanGeneration(ctx, "train", arg);
});
bot.command("plan_food", async ctx => {
  const arg = commandArg(ctx);
  if (!arg) { await clearPending(getUid(ctx)); await showPlanScreen(ctx, "food", 0, false); await maybeDeleteUserMessage(ctx); return; }
  await runPlanGeneration(ctx, "food", arg);
});
bot.command("save_train", async ctx => handleSavePlan(ctx, "train", ctx.message?.text ?? ""));
bot.command("save_food", async ctx => handleSavePlan(ctx, "food", ctx.message?.text ?? ""));

async function handleDeleteFood(ctx: Context) {
  const uid = getUid(ctx); const p = await getProfile(uid);
  if (!p) { await html(ctx, "Сначала заполни профиль через кнопку <👤 Профиль>.", { reply_markup: homeKeyboard() }); await maybeDeleteUserMessage(ctx); return; }
  const arg = commandArg(ctx);
  if (arg) {
    const deleted = await deleteFoodEntryByNameToday(uid, arg, today(), TZ);
    if (!deleted) { await html(ctx, `Запись не найдена: ${escapeHtml(arg)}`, { reply_markup: homeKeyboard() }); await maybeDeleteUserMessage(ctx); return; }
    const items = await getFoodEntriesByDate(uid, today(), TZ);
    const eaten = sumMacros(items);
    await html(ctx, `Удалено: ${escapeHtml((deleted as any).description || arg)}.\nИтого за сегодня: ${Math.round(eaten.kcal)} ккал (Б ${Math.round(eaten.protein)} / Ж ${Math.round(eaten.fat)} / У ${Math.round(eaten.carbs)}).`, { reply_markup: homeKeyboard() });
    await maybeDeleteUserMessage(ctx);
    return;
  }
  const items = await getFoodEntriesByDate(uid, today(), TZ);
  if (!items.length) { await html(ctx, "За сегодня записей нет.", { reply_markup: homeKeyboard() }); await maybeDeleteUserMessage(ctx); return; }
  const kb = new InlineKeyboard();
  for (const it of items as any[]) {
    if (it.id == null) continue;
    kb.text(`🗑 ${String(it.description).slice(0, 18)} (${Math.round(Number(it.grams ?? 0))}г)`, `food_del:${it.id}`); if ((EMOJI_IDS as any).delete) (kb as any).icon((EMOJI_IDS as any).delete); (kb as any).style("danger"); kb.row();
  }
  btn(kb, "⬅️ Меню", "nav:menu", "menu", "primary"); btn(kb, "🏠 Главное меню", "nav:home", "home", "primary");
  await html(ctx, [bold("Удаление еды за сегодня"), "Выбери запись для удаления."].join("\n"), { reply_markup: kb });
  await maybeDeleteUserMessage(ctx);
}
bot.command("del_food", async ctx => { await handleDeleteFood(ctx); });


bot.callbackQuery("nav:menu", async ctx => { await ctx.answerCallbackQuery().catch(() => undefined); await showCommandsMenu(ctx); });
bot.callbackQuery("nav:home", async ctx => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  const uid = getUid(ctx);
  const chatId = ctx.chat?.id ?? ctx.callbackQuery?.message?.chat?.id;
  await clearPending(uid);
  if (chatId) void cleanupTrackedMessages(uid, chatId, ctx.api, true).catch(() => undefined);
  await showMain(ctx, true);
});
bot.callbackQuery("nav:ai_chat", async ctx => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  const uid = getUid(ctx);
  const [profile, billing] = await Promise.all([
    getProfile(uid).catch(() => null),
    getBillingStatus(uid, env.ALLOWED_USER_ID).catch(() => null as any),
  ]);
  await setPendingAction(uid, "ai_chat");

  const isAdmin = String(uid) === String(env.ALLOWED_USER_ID);
  const isPro = !!billing?.hasSubscription;
  let limitLine = "Лимит на сегодня: без ограничений.";
  if (!isAdmin && !isPro) {
    const dateKey = getUserDateKey((profile as any) ?? undefined);
    const usage = await getCoachDailyUsage(uid, dateKey).catch(() => ({ used: 0, limit: 2, remaining: 2, isLimited: false }));
    limitLine = `Лимит на сегодня: осталось ${usage.remaining} из ${usage.limit} вопросов (в PRO — без ограничений).`;
  } else if (isPro && !isAdmin) {
    limitLine = "Лимит: PRO — без отдельного лимита ИИ-тренера (действует общий дневной лимит AI).";
  }

  const caption = `🧠 <b>ИИ-тренер на связи</b>\n\nЗадай любой вопрос по тренировкам, технике упражнений, питанию, КБЖУ, добавкам или восстановлению - я отвечу с учётом твоего профиля и текущего прогресса.\n\n${escapeHtml(limitLine)}\n\n<i>Отвечаю только по теме фитнеса и здоровья. Чтобы выйти из режима, нажми кнопку ниже.</i>`;
  await showPhotoScreen(ctx, { photo: () => renderAiCoachCardPng(), caption, keyboard: homeKeyboard(), filename: "ai_coach.png", cacheKey: "ai_chat" });
});
bot.callbackQuery("nav:guide", async ctx => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  await clearPending(getUid(ctx));
  const caption = [
    "📖 <b>Как пользоваться FitBot</b>",
    "",
    "1. <b>🍽 Запись еды (главное действие):</b> просто отправь <b>фото тарелки</b> в чат или напиши текстом (например: <i>«гречка 150г и 2 яйца»</i>). Если блюдо сложное — бот уточнит кнопками.",
    "",
    "2. <b>🏋️ Запись тренировок:</b> пиши подходы прямо в чат (например: <i>«жим 80 8 8 7»</i>) — бот сохранит веса и покажет прогресс.",
    "",
    "3. <b>⚖️ Замеры веса:</b> пиши <i>«вес 82.5»</i> — график в разделе «📈 Прогресс» обновится сам.",
    "",
    "4. <b>📊 Итоги и разбор дня:</b> вечером зайди в «📊 Сегодня» → нажми <b>«🌙 Закрыть день»</b>, чтобы получить разбор рациона от ИИ.",
    "",
    "5. <b>🧠 ИИ-тренер:</b> отдельная вкладка для вопросов по технике, питанию и добавкам."
  ].join("\n");
  const kb = new InlineKeyboard();
  btn(kb, "🏠 Главное меню", "nav:home", "home", "primary");
  btn(kb, "📋 Команды и управление", "nav:menu", "menu");
  await showPhotoScreen(ctx, { photo: () => renderGuideCardPng(), caption, keyboard: kb, filename: "guide.png", cacheKey: "guide" });
});
bot.callbackQuery("nav:today", async ctx => { await ctx.answerCallbackQuery().catch(() => undefined); await clearPending(getUid(ctx)); await showToday(ctx, true); });
bot.callbackQuery("nav:progress", async ctx => { await ctx.answerCallbackQuery().catch(() => undefined); await clearPending(getUid(ctx)); await showProgress(ctx, true); });

bot.callbackQuery("cmd:profile", async ctx => { await ctx.answerCallbackQuery().catch(()=>undefined); const uid=getUid(ctx); await setPendingAction(uid,"profile"); await showCommandHint(ctx,"👤 Профиль","Пришли данные одним сообщением.","Имя: Иван\nВозраст: 25\nРост: 180\nВес: 80\nЦель: recomposition\nПрограмма: PPL\nБаза: Жим 80"); });
bot.callbackQuery("cmd:today", async ctx => { await ctx.answerCallbackQuery().catch(()=>undefined); await clearPending(getUid(ctx)); await showToday(ctx,true); });
bot.callbackQuery("cmd:progress", async ctx => { await ctx.answerCallbackQuery().catch(()=>undefined); await clearPending(getUid(ctx)); await showProgress(ctx,true); });
bot.callbackQuery("cmd:plan_train", async ctx => { await ctx.answerCallbackQuery().catch(()=>undefined); await clearPending(getUid(ctx)); await showPlanScreen(ctx,"train",0,true); });
bot.callbackQuery("cmd:plan_food", async ctx => { await ctx.answerCallbackQuery().catch(()=>undefined); await clearPending(getUid(ctx)); await showPlanScreen(ctx,"food",0,true); });
bot.callbackQuery("cmd:sub", async ctx => { await ctx.answerCallbackQuery().catch(()=>undefined); await clearPending(getUid(ctx)); await showSubscription(ctx); });
bot.callbackQuery("cmd:app", async ctx => { await ctx.answerCallbackQuery().catch(()=>undefined); await clearPending(getUid(ctx)); await handleAppLink(ctx); });
bot.callbackQuery("cmd:support", async ctx => { await ctx.answerCallbackQuery().catch(()=>undefined); const uid=getUid(ctx); await setPendingAction(uid,"support"); await showSupportScreen(ctx); });
bot.callbackQuery("cmd:pings", async ctx => { await ctx.answerCallbackQuery().catch(()=>undefined); const uid=getUid(ctx); const st=await getPingsStatus(uid); await showPingsScreen(ctx, !!(st?.enabled ?? true)); });
bot.callbackQuery("cmd:clear", async ctx => { await ctx.answerCallbackQuery({text:"Очищаю..."}).catch(()=>undefined); await clearPending(getUid(ctx)); await clearChat(ctx); });
bot.callbackQuery("cmd:del_food", async ctx => { await ctx.answerCallbackQuery().catch(()=>undefined); await clearPending(getUid(ctx)); await handleDeleteFood(ctx); });

bot.callbackQuery(/^plan_save_mode:(train|food)$/, async ctx => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  const kind = (ctx.match as any)?.[1] as "train"|"food";
  const uid = getUid(ctx);
  await setPendingAction(uid, kind === "train" ? "save_train" : "save_food");
  const title = kind === "train" ? "💾 Сохранить свой план тренировок" : "💾 Сохранить свой план питания";
  const hint = kind === "train" ? "Пришли текст плана одним сообщением." : "Пришли текст рациона одним сообщением.";
  const tmpl = kind === "train" ? "День 1:\nЖим 4x6-8" : "Завтрак: ...";
  await showCommandHint(ctx, title, hint, tmpl);
});

bot.callbackQuery("pings:on", async ctx => { await ctx.answerCallbackQuery().catch(()=>undefined); await togglePings(ctx, true); });
bot.callbackQuery("pings:off", async ctx => { await ctx.answerCallbackQuery().catch(()=>undefined); await togglePings(ctx, false); });
bot.callbackQuery("pings:toggle", async ctx => { await ctx.answerCallbackQuery().catch(()=>undefined); const uid=getUid(ctx); const st=await getPingsStatus(uid); await togglePings(ctx, !(st?.enabled ?? true)); });

bot.callbackQuery("sub:invite", async ctx => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  const uid = getUid(ctx);
  const link = `https://t.me/${(ctx.me as any)?.username || "fitbot"}?start=ref_${uid}`;
  await html(ctx, `Твоя реферальная ссылка:\n<code>${escapeHtml(link)}</code>\n\nЗа приглашённого друга после подтверждения даётся +5 дней.`, { reply_markup: homeKeyboard() });
});

bot.callbackQuery("pay:stars", async ctx => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  try {
    const uid = getUid(ctx);
    const chatId = ctx.chat?.id;
    if (chatId) await cleanupTrackedMessages(uid, chatId, ctx.api, true).catch(() => undefined);
    const inv = await ctx.api.sendInvoice(ctx.chat!.id, "FitBot PRO (30 дней)", "Подписка FitBot PRO на 30 дней", `sub:${uid}:30:stars`, "XTR", [{ label: "FitBot PRO 30 дней", amount: 250 }]);
    if ((inv as any)?.message_id) await trackMessageId(uid, Number((inv as any).message_id)).catch(() => undefined);
  } catch (e) {
    await html(ctx, `Не удалось открыть оплату Stars: ${escapeHtml(String((e as Error)?.message || e).slice(0,120))}`, { reply_markup: homeKeyboard() });
  }
});

bot.callbackQuery("pay:yookassa_sbp_test", async ctx => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  try {
    const uid = getUid(ctx);
    if (String(uid) !== String(process.env.ALLOWED_USER_ID || "").trim()) {
      await ctx.answerCallbackQuery({ text: "Недоступно" }).catch(() => undefined);
      return;
    }
    if (!process.env.YOOKASSA_SHOP_ID?.trim() || !process.env.YOOKASSA_SECRET_KEY?.trim()) {
      await html(ctx, "Оплата по СБП сейчас не настроена.", { reply_markup: homeKeyboard() });
      return;
    }
    const chatId = ctx.chat?.id;
    if (chatId) await cleanupTrackedMessages(uid, chatId, ctx.api, true).catch(() => undefined);
    const { confirmationUrl } = await createSbpPayment(uid, 1, { description: "Тест оплаты FitBot PRO (1 ₽)", days: 30 });
    const kb = new InlineKeyboard().url("🏦 Оплатить 1 ₽ (Тест СБП)", confirmationUrl).style("success").row();
    btn(kb, "🏠 Главное меню", "nav:home", "home", "primary");
    await html(ctx, "🧪 <b>Тестовая оплата СБП (1 ₽)</b>\n\nЭта кнопка видна только админу. После оплаты подписка активируется как обычно.", { reply_markup: kb });
  } catch (e) {
    console.error("pay:yookassa_sbp_test failed:", e);
    await html(ctx, `Не удалось создать тестовую оплату СБП: ${escapeHtml(String((e as Error)?.message || e).slice(0,200))}`, { reply_markup: homeKeyboard() });
  }
});

bot.callbackQuery("pay:yookassa_sbp", async ctx => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  try {
    if (!process.env.YOOKASSA_SHOP_ID?.trim() || !process.env.YOOKASSA_SECRET_KEY?.trim()) {
      await html(ctx, "Оплата по СБП сейчас не настроена.", { reply_markup: homeKeyboard() });
      return;
    }
    const uid = getUid(ctx);
    const chatId = ctx.chat?.id;
    if (chatId) await cleanupTrackedMessages(uid, chatId, ctx.api, true).catch(() => undefined);
    const { confirmationUrl } = await createSbpPayment(uid, 390);
    const kb = new InlineKeyboard().url("🏦 Перейти к выбору банка (СБП)", confirmationUrl).style("success").row();
    btn(kb, "🏠 Главное меню", "nav:home", "home", "primary");
    await html(ctx, "⚡ <b>Оплата по СБП</b>\n\nНажми кнопку ниже, выбери банк и оплати 390 ₽. После оплаты подписка активируется автоматически.", { reply_markup: kb });
  } catch (e) {
    console.error("pay:yookassa_sbp failed:", e);
    await html(ctx, `Не удалось создать оплату по СБП: ${escapeHtml(String((e as Error)?.message || e).slice(0,200))}`, { reply_markup: homeKeyboard() });
  }
});

bot.callbackQuery("pay:yookassa", async ctx => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  try {
    const token = process.env.YOOKASSA_PROVIDER_TOKEN?.trim();
    if (!token) {
      await html(ctx, "Оплата картой РФ сейчас не настроена.", { reply_markup: homeKeyboard() });
      return;
    }
    const uid = getUid(ctx);
    const chatId = ctx.chat?.id;
    if (chatId) await cleanupTrackedMessages(uid, chatId, ctx.api, true).catch(() => undefined);
    const inv = await ctx.api.sendInvoice(
      ctx.chat!.id,
      "FitBot PRO (30 дней)",
      "Подписка FitBot PRO на 30 дней",
      `sub:${uid}:30:yookassa`,
      "RUB",
      [{ label: "FitBot PRO 30 дней", amount: 39000 }],
      {
        provider_token: token,
        need_email: true,
        send_email_to_provider: true,
        provider_data: JSON.stringify({
          receipt: {
            items: [
              {
                description: "Подписка FitBot PRO на 30 дней",
                quantity: "1.00",
                amount: { value: "390.00", currency: "RUB" },
                vat_code: 1,
              },
            ],
          },
        }),
      }
    );
    if ((inv as any)?.message_id) await trackMessageId(uid, Number((inv as any).message_id)).catch(() => undefined);
  } catch (e) {
    await html(ctx, `Не удалось открыть оплату картой: ${escapeHtml(String((e as Error)?.message || e).slice(0,200))}`, { reply_markup: homeKeyboard() });
  }
});
bot.callbackQuery("noop", async ctx => { await ctx.answerCallbackQuery().catch(() => undefined); });

bot.callbackQuery(/^ob:(.+)$/, async ctx => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  try {
    const uid = getUid(ctx);
    const data = String((ctx.match as any)?.[1] || "");
    const state = await getOnboardingState(uid).catch(() => ({ step: "goal", draft: {} as any }));
    const draft = { ...(state.draft || {}) } as any;

    if (data === "resume") {
      const s = await getOnboardingState(uid).catch(() => ({ step: null, draft: {} as any }));
      const step = (s.step && s.step !== "done") ? s.step : "goal";
      const d = (s.draft && typeof s.draft === "object") ? s.draft : {};
      if (!s.step) {
        await ensureOnboardingProfile(uid).catch(() => undefined);
        await setOnboardingState(uid, step, d as any).catch(() => undefined);
      }
      await showOnboardingStep(ctx, step, d as any);
      return;
    }
    if (data === "skip") {
      await clearOnboarding(uid).catch(() => undefined);
      await showMain(ctx, true);
      return;
    }
    if (data.startsWith("goal:")) {
      draft.goal = data.split(":")[1];
      await setOnboardingState(uid, "sex", draft);
      await showOnboardingStep(ctx, "sex", draft);
      return;
    }
    if (data.startsWith("sex:")) {
      draft.sex = data.split(":")[1];
      await setOnboardingState(uid, "activity", draft);
      await showOnboardingStep(ctx, "activity", draft);
      return;
    }
    if (data.startsWith("act:") || data.startsWith("activity:")) {
      const v = data.split(":")[1];
      draft.activity = v === "low" ? "low" : v === "high" ? "high" : "medium";
      await setOnboardingState(uid, "metrics", draft);
      await showOnboardingStep(ctx, "metrics", draft);
      return;
    }
    if (data.startsWith("tz:")) {
      draft.timezone = data.slice(3);
      const profile = {
        sex: (draft.sex === "female" ? "female" : "male") as "male"|"female",
        age: Number(draft.age || 25),
        heightCm: Number(draft.heightCm || 175),
        weightKg: Number(draft.weightKg || 75),
        goal: ((["cut","maintain","recomp","bulk"].includes(String(draft.goal)) ? draft.goal : "recomp") as "cut"|"maintain"|"recomp"|"bulk"),
        activity: ((draft.activity || "medium") as "low"|"medium"|"high"),
      };
      let targets = { kcal: 2200, protein: 150, fat: 70, carbs: 250 };
      try { const t = calcOnboardingTargets(profile as any); targets = { kcal: t.kcal, protein: t.protein, fat: t.fat, carbs: t.carbs }; } catch {}
      await completeOnboarding(uid, { sex: profile.sex, age: profile.age, heightCm: profile.heightCm, weightKg: profile.weightKg, goal: profile.goal, activity: profile.activity, timezone: String(draft.timezone || "Europe/Moscow"), targets });
      await clearPending(uid).catch(()=>undefined);
      const caption = `✅ <b>Профиль и норма готовы.</b>\nНорма: ${targets.kcal} ккал • Б ${targets.protein} • Ж ${targets.fat} • У ${targets.carbs}\n\nНажми <b>«Подтвердить устройство»</b>, чтобы активировать доступ. Потом открой «📖 Как пользоваться» — там быстрый старт.`;
      const kb = new InlineKeyboard();
      const webAppUrl = String(process.env.WEBAPP_URL || process.env.APP_URL || "").trim();
      kb.webApp("✅ Подтвердить устройство", `${webAppUrl.replace(/\/$/, "")}/verify.html`).row();
      btn(kb, "📖 Как пользоваться", "nav:guide", "guide", "success"); kb.row();
      btn(kb, "🏠 Главное меню", "nav:home", "home", "primary");
      const photo = () => renderMainBannerPng();
      await showPhotoScreen(ctx, { photo, caption, keyboard: kb, filename: "main.png", cacheKey: "banner:main" });
      return;
    }
    if (data.startsWith("back:")) {
      const step = data.split(":")[1] || "goal";
      await setOnboardingState(uid, step, draft);
      await showOnboardingStep(ctx, step, draft);
      return;
    }
  } catch (e) {
    console.error("onboarding callback failed:", e);
  }
});

async function showPlanTrainWizardDays(ctx: Context) {
  const kb = new InlineKeyboard();
  btn(kb, "2 дня", "pw:train:days:2", "activity", "primary"); btn(kb, "3 дня", "pw:train:days:3", "activity", "primary"); kb.row();
  btn(kb, "4 дня", "pw:train:days:4", "activity", "primary"); btn(kb, "5 дней", "pw:train:days:5", "activity", "primary"); kb.row();
  btn(kb, "↩️ Назад к плану", "cmd:plan_train", "nav");
  await html(ctx, `${bold("🏋️ План тренировок — шаг 1/3")}\n\nСколько дней в неделю тренируемся?`, { reply_markup: kb });
}
async function showPlanTrainWizardSplit(ctx: Context, days: number) {
  const kb = new InlineKeyboard();
  btn(kb, "Фулбоди", `pw:train:split:${days}:fullbody`, "train", "primary"); kb.row();
  btn(kb, "Верх / Низ", `pw:train:split:${days}:upper_lower`, "train", "primary"); kb.row();
  btn(kb, "PPL (тяни/толкай/ноги)", `pw:train:split:${days}:ppl`, "train", "primary"); kb.row();
  btn(kb, "🤖 На выбор ИИ", `pw:train:split:${days}:auto`, "ai", "primary"); kb.row();
  btn(kb, "⬅️ Назад", "pw:train:back:days", "nav");
  await html(ctx, `${bold("🏋️ План тренировок — шаг 2/3")}\n\nДней в неделю: <b>${days}</b>\nКакой сплит нужен?`, { reply_markup: kb });
}
async function showPlanTrainWizardAccent(ctx: Context, days: number, split: string) {
  const splitLabel: Record<string,string> = { fullbody:"Фулбоди", upper_lower:"Верх/Низ", ppl:"PPL", auto:"На выбор ИИ" };
  const kb = new InlineKeyboard();
  btn(kb, "🎯 Спина (толщина/ширина)", `pw:train:accent:${days}:${split}:back`, "goal", "primary"); kb.row();
  btn(kb, "🎯 Грудь и плечи", `pw:train:accent:${days}:${split}:chest_shoulders`, "goal", "primary"); kb.row();
  btn(kb, "🎯 Руки (бицепс/трицепс)", `pw:train:accent:${days}:${split}:arms`, "goal", "primary"); kb.row();
  btn(kb, "🎯 Ноги и ягодицы", `pw:train:accent:${days}:${split}:legs_glutes`, "goal", "primary"); kb.row();
  btn(kb, "⚖️ Равномерно по всему телу", `pw:train:accent:${days}:${split}:balanced`, "goal", "primary"); kb.row();
  btn(kb, "✏️ Свой акцент (текстом)", `pw:train:accent_custom:${days}:${split}`, "edit"); kb.row();
  btn(kb, "⬅️ Назад", `pw:train:back:split:${days}`, "nav");
  await html(ctx, `${bold("🏋️ План тренировок — шаг 3/3")}\n\nДней: <b>${days}</b> • Сплит: <b>${escapeHtml(splitLabel[split] || split)}</b>\nКакой акцент сделать?`, { reply_markup: kb });
}
async function showPlanFoodWizardMeals(ctx: Context) {
  const kb = new InlineKeyboard();
  btn(kb, "3 приёма", "pw:food:meals:3", "food", "primary"); btn(kb, "4 приёма", "pw:food:meals:4", "food", "primary"); btn(kb, "5 приёмов", "pw:food:meals:5", "food", "primary"); kb.row();
  btn(kb, "↩️ Назад к плану", "cmd:plan_food", "nav");
  await html(ctx, `${bold("🥗 План питания — шаг 1/2")}\n\nСколько приёмов пищи в день?`, { reply_markup: kb });
}
async function showPlanFoodWizardNotes(ctx: Context, meals: number) {
  const kb = new InlineKeyboard();
  btn(kb, "🍽 Обычный рацион (рыба/мясо/крупы)", `pw:food:notes:${meals}:regular`, "food", "primary"); kb.row();
  btn(kb, "🥛 Без молочки", `pw:food:notes:${meals}:no_dairy`, "food", "primary"); kb.row();
  btn(kb, "⚡ Быстрая готовка", `pw:food:notes:${meals}:fast`, "food", "primary"); kb.row();
  btn(kb, "✏️ Свои пожелания", `pw:food:notes_custom:${meals}`, "edit"); kb.row();
  btn(kb, "⬅️ Назад", "pw:food:back:meals", "nav");
  await html(ctx, `${bold("🥗 План питания — шаг 2/2")}\n\nПриёмов пищи: <b>${meals}</b>\nКакие пожелания по рациону?`, { reply_markup: kb });
}


bot.callbackQuery(/^plan_ask:(train|food)$/, async ctx => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  const uid = getUid(ctx);
  const kind = (ctx.match as any)?.[1] as "train" | "food";
  await setPendingAction(uid, `plan_ask:${kind}`);
  const back = kind === "train" ? "cmd:plan_train" : "cmd:plan_food";
  const kb = new InlineKeyboard();
  btn(kb, "↩️ Назад к плану", back, "back");
  await html(ctx,
    `🧠 <b>Режим вопросов и замен по плану</b>\n\nНапиши, что хочешь уточнить или заменить в текущей программе (например: <i>«Чем заменить жим штанги, болит плечо?»</i> или <i>«Замени творог на другой белок и обнови план»</i>). Я учту твой профиль, КБЖУ и текущий план.`,
    { reply_markup: kb }
  );
});

bot.callbackQuery(/^plan_apply:(train|food)$/, async ctx => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  const uid = getUid(ctx);
  const kind = (ctx.match as any)?.[1] as "train" | "food";
  const draft = await getPlanDraft(uid).catch(() => null);
  const updated = String((draft as any)?.pendingPlanText || "").trim();
  if (!updated || draft?.type !== kind) {
    await html(ctx, "Не нашёл предложенную замену. Спроси ещё раз — и я подготовлю обновлённый план.", { reply_markup: (() => { const kb = new InlineKeyboard(); btn(kb, "↩️ Назад к плану", kind === "train" ? "cmd:plan_train" : "cmd:plan_food", "back"); return kb; })() });
    return;
  }
  await savePlan(uid, kind, updated);
  await setPlanDraft(uid, null).catch(() => undefined);
  await clearPending(uid).catch(() => undefined);
  await showPlanScreen(ctx, kind, 0, false, kind === "train" ? "✅ План тренировок обновлён." : "✅ План питания обновлён.");
});
bot.callbackQuery(/^plan_gen:(train|food)$/, async ctx => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  const kind = (ctx.match as any)?.[1] as "train" | "food";
  const uid = getUid(ctx);
  await clearPending(uid);
  await clearPlanDraft(uid).catch(() => undefined);
  if (kind === "train") await showPlanTrainWizardDays(ctx);
  else await showPlanFoodWizardMeals(ctx);
});
bot.callbackQuery(/^pw:train:days:(\d+)$/, async ctx => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  const days = Number((ctx.match as any)?.[1] || 3);
  await setPlanDraft(getUid(ctx), { type: "train", step: "split", days });
  await showPlanTrainWizardSplit(ctx, days);
});
bot.callbackQuery(/^pw:train:split:(\d+):([a-z_]+)$/, async ctx => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  const days = Number((ctx.match as any)?.[1] || 3);
  const split = String((ctx.match as any)?.[2] || "auto");
  await setPlanDraft(getUid(ctx), { type: "train", step: "accent", days, split });
  await showPlanTrainWizardAccent(ctx, days, split);
});
bot.callbackQuery(/^pw:train:accent:(\d+):([a-z_]+):([a-z_]+)$/, async ctx => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  const uid = getUid(ctx);
  const days = Number((ctx.match as any)?.[1] || 3);
  const split = String((ctx.match as any)?.[2] || "auto");
  const accent = String((ctx.match as any)?.[3] || "balanced");
  await clearPlanDraft(uid).catch(() => undefined);
  await clearPending(uid);
  const p = await getProfile(uid);
  await runPlanGeneration(ctx, "train", buildTrainPlanRequest(days, split, accent, p));
});
bot.callbackQuery(/^pw:train:accent_custom:(\d+):([a-z_]+)$/, async ctx => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  const uid = getUid(ctx);
  const days = Number((ctx.match as any)?.[1] || 3);
  const split = String((ctx.match as any)?.[2] || "auto");
  await setPlanDraft(uid, { type: "train", step: "accent_text", days, split });
  await setPendingAction(uid, "plan_train_accent");
  await html(ctx, `${bold("⚡ Акцент тренировки")}

Напиши текстом, на что сделать акцент (например: «толщина спины и задняя дельта»).`, { reply_markup: (() => { const kb = new InlineKeyboard(); btn(kb, "⬅️ Назад", `pw:train:back:accent:${days}:${split}`, "nav", "primary"); return kb; })() });
});
bot.callbackQuery(/^pw:train:back:days$/, async ctx => { await ctx.answerCallbackQuery().catch(() => undefined); await showPlanTrainWizardDays(ctx); });
bot.callbackQuery(/^pw:train:back:split:(\d+)$/, async ctx => { await ctx.answerCallbackQuery().catch(() => undefined); await showPlanTrainWizardSplit(ctx, Number((ctx.match as any)?.[1] || 3)); });
bot.callbackQuery(/^pw:train:back:accent:(\d+):([a-z_]+)$/, async ctx => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  const days = Number((ctx.match as any)?.[1] || 3);
  const split = String((ctx.match as any)?.[2] || "auto");
  await setPlanDraft(getUid(ctx), { type: "train", step: "accent", days, split });
  await clearPending(getUid(ctx));
  await showPlanTrainWizardAccent(ctx, days, split);
});

bot.callbackQuery(/^pw:food:meals:(\d+)$/, async ctx => { await ctx.answerCallbackQuery().catch(() => undefined); const meals = Number((ctx.match as any)?.[1] || 3); await setPlanDraft(getUid(ctx), { type: "food", step: "notes", meals }); await showPlanFoodWizardNotes(ctx, meals); });
bot.callbackQuery(/^pw:food:notes:(\d+):([a-z_]+)$/, async ctx => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  const uid = getUid(ctx);
  const meals = Number((ctx.match as any)?.[1] || 3);
  const notes = String((ctx.match as any)?.[2] || "regular");
  await clearPlanDraft(uid).catch(() => undefined);
  await clearPending(uid);
  const p = await getProfile(uid);
  await runPlanGeneration(ctx, "food", buildFoodPlanRequest(meals, notes, p));
});
bot.callbackQuery(/^pw:food:notes_custom:(\d+)$/, async ctx => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  const uid = getUid(ctx);
  const meals = Number((ctx.match as any)?.[1] || 3);
  await setPlanDraft(uid, { type: "food", step: "notes_text", meals });
  await setPendingAction(uid, "plan_food_notes");
  await html(ctx, `${bold("⚡ Пожелания к питанию")}

Напиши текстом пожелания (например: «без свинины, люблю рыбу, бюджетно»).`, { reply_markup: (() => { const kb = new InlineKeyboard(); btn(kb, "⬅️ Назад", `pw:food:back:notes:${meals}`, "nav", "primary"); return kb; })() });
});
bot.callbackQuery(/^pw:food:back:meals$/, async ctx => { await ctx.answerCallbackQuery().catch(() => undefined); await showPlanFoodWizardMeals(ctx); });
bot.callbackQuery(/^pw:food:back:notes:(\d+)$/, async ctx => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  const meals = Number((ctx.match as any)?.[1] || 3);
  await setPlanDraft(getUid(ctx), { type: "food", step: "notes", meals });
  await clearPending(getUid(ctx));
  await showPlanFoodWizardNotes(ctx, meals);
});




bot.on("pre_checkout_query", async ctx => {
  try { await ctx.answerPreCheckoutQuery(true); } catch (e) { console.error("pre_checkout_query failed:", e); }
});

bot.on("message:successful_payment", async ctx => {
  try {
    const sp = (ctx.message as any)?.successful_payment;
    const uid = getUid(ctx);
    const payload = String(sp?.invoice_payload || "");
    const m = payload.match(/sub:(\d+):(\d+)(?::([a-z_]+))?/i);
    const days = m ? Number(m[2]) : 30;
    const target = m ? m[1] : uid;
    const amount = Number(sp?.total_amount || 0);
    const currency = String(sp?.currency || "XTR").toUpperCase();
    const provider: "stars" | "yookassa" | "manual" = (m?.[3] === "yookassa" || currency === "RUB") ? "yookassa" : "stars";
    await extendSubscription(target, days > 0 ? days : 30, { provider, payload, amount, currency });
    await html(ctx, `✅ Оплата получена. Подписка PRO активна на ${days > 0 ? days : 30} дней.`, { reply_markup: homeKeyboard() });

    // notify admin
    try {
      const adminId = env.ALLOWED_USER_ID;
      if (adminId) {
        const amountLabel = currency === "RUB" ? `${(amount / 100).toFixed(0)} ₽` : `${amount} ${currency}`;
        const msg = `💳 <b>Оплата получена</b>\nuser_id: <code>${escapeHtml(String(target))}</code>\nпровайдер: ${provider}\nсумма: ${escapeHtml(amountLabel)}\nдней: ${days > 0 ? days : 30}`;
        const sent = await ctx.api.sendMessage(String(adminId), msg, { parse_mode: "HTML" });
        if ((sent as any)?.message_id) await trackMessageId(String(adminId), Number((sent as any).message_id)).catch(() => undefined);
      }
    } catch (e) {
      console.error("payment admin notify failed:", e);
    }
  } catch (e) {
    console.error("successful_payment handler failed:", e);
  }
});

bot.callbackQuery(/^food_opt:(\d+):(\d+)$/, async ctx => {
  const uid = getUid(ctx);
  const draftId = Number((ctx.match as any)?.[1] || 0);
  const idx = Number((ctx.match as any)?.[2] || 0);
  const pending = await getPendingFoodRequest(draftId).catch(() => null) as any;
  if (!pending || String((pending as any).user_id || "") !== String(uid)) {
    await ctx.answerCallbackQuery({ text: "Не найдено" }).catch(() => undefined);
    await html(ctx, "Кнопка уже обработана или не найдена. Отправь еду заново.", { reply_markup: homeKeyboard() });
    return;
  }
  const options = Array.isArray((pending as any).optionsJson) ? (pending as any).optionsJson : (typeof (pending as any).optionsJson === "string" ? JSON.parse((pending as any).optionsJson) : ((pending as any).options || []));
  const opt = options[idx];
  if (!opt) {
    await ctx.answerCallbackQuery({ text: "Не найдено" }).catch(() => undefined);
    await html(ctx, "Вариант не найден. Отправь еду заново.", { reply_markup: homeKeyboard() });
    return;
  }
  await ctx.answerCallbackQuery({ text: "Записал" }).catch(() => undefined);
  await deletePendingFoodRequest(draftId).catch(() => undefined);
  const p = await getProfile(uid);
  if (!p) { await html(ctx, "Сначала заполни профиль.", { reply_markup: homeKeyboard() }); return; }
  const meal = { name: opt.name || opt.description || "Еда", macros: { kcal: opt.kcal ?? opt.macros?.kcal ?? 0, protein: opt.p ?? opt.protein ?? opt.macros?.protein ?? 0, fat: opt.f ?? opt.fat ?? opt.macros?.fat ?? 0, carbs: opt.c ?? opt.carbs ?? opt.macros?.carbs ?? 0 }, grams: opt.weight_g ?? opt.grams ?? null };
  // save
  const macros = { kcal: Number(meal.macros.kcal||0), protein: Number(meal.macros.protein||0), fat: Number(meal.macros.fat||0), carbs: Number(meal.macros.carbs||0) };
  await addFoodEntries(uid, [{ description: String(meal.name), grams: meal.grams != null ? Number(meal.grams) : null, kcal: macros.kcal, protein: macros.protein, fat: macros.fat, carbs: macros.carbs } as any], now());
  const items = await getFoodEntriesByDate(uid, String((pending as any).date || today()), TZ);
  const eaten = sumMacros(items);
  const last = (items as any[]).slice(-1)[0];
  const kb = new InlineKeyboard(); btn(kb, "❌ Удалить", `food_del:${(last as any)?.id || 0}`, "delete", "danger"); kb.row(); btn(kb, "🏠 Главное меню", "nav:home", "home", "primary");
  const text = `✅ <b>Записано:</b> ${escapeHtml(String(meal.name))} — ${Math.round(macros.kcal)} ккал (Б ${Math.round(macros.protein)} / Ж ${Math.round(macros.fat)} / У ${Math.round(macros.carbs)})\nИтого за день: ${Math.round(eaten.kcal)} ккал`;
  try {
    await ctx.editMessageCaption({ caption: text, parse_mode: "HTML", reply_markup: kb });
  } catch {
    try { await ctx.editMessageText(text, { parse_mode: "HTML", reply_markup: kb }); } catch {
      await html(ctx, text, { reply_markup: kb });
    }
  }
});

bot.callbackQuery(/^food_edit:(\d+)$/, async ctx => {
  const uid = getUid(ctx);
  const draftId = Number((ctx.match as any)?.[1] || 0);
  await ctx.answerCallbackQuery({ text: "✏️ Ввести точнее" }).catch(() => undefined);
  await deletePendingFoodRequest(draftId).catch(() => undefined);
  await html(ctx, "Напиши название и вес/порцию точнее одним сообщением.", { reply_markup: homeKeyboard() });
});

bot.callbackQuery(/^food_del:(\d+)$/, async ctx => {
  await ctx.answerCallbackQuery({ text: "Удалено" }).catch(() => undefined);
  const uid = getUid(ctx);
  const id = Number((ctx.match as any)?.[1] || 0);
  const row = await deleteFoodEntry(uid, id);
  if (!row) {
    await html(ctx, "Запись не найдена.", { reply_markup: homeKeyboard() });
    return;
  }
  const p = await getProfile(uid);
  const date = today();
  const items = await getFoodEntriesByDate(uid, date, TZ);
  const eaten = sumMacros(items);
  const text = `🗑 Удалено: ${escapeHtml((row as any).description || "запись")}\nИтого: ${Math.round(eaten.kcal)} ккал (Б ${Math.round(eaten.protein)} / Ж ${Math.round(eaten.fat)} / У ${Math.round(eaten.carbs)})`;
  try {
    await ctx.editMessageCaption({ caption: text, parse_mode: "HTML", reply_markup: homeKeyboard() });
  } catch {
    try { await ctx.editMessageText(text, { parse_mode: "HTML", reply_markup: homeKeyboard() }); } catch {
      await html(ctx, text, { reply_markup: homeKeyboard() });
    }
  }
});

bot.callbackQuery("day_close", async ctx => {
  await ctx.answerCallbackQuery().catch(() => undefined);
  const uid = getUid(ctx);
  const p = await getProfile(uid);
  if (!p) { await html(ctx, "Сначала заполни профиль.", { reply_markup: homeKeyboard() }); return; }
  const date = today();
  const items = await getFoodEntriesByDate(uid, date, TZ);
  const eaten = sumMacros(items);
  const lines = [
    bold("✅ День закрыт"),
    `Итог за ${escapeHtml(formatDateShort(date))}: ${Math.round(eaten.kcal)} / ${p.targets.kcal} ккал`,
    `Б ${Math.round(eaten.protein)}/${p.targets.protein} • Ж ${Math.round(eaten.fat)}/${p.targets.fat} • У ${Math.round(eaten.carbs)}/${p.targets.carbs}`
  ];
  await html(ctx, lines.join("\n"), { reply_markup: homeKeyboard() });
});
bot.on("message:text", async ctx => {
  const text = ctx.message.text.trim();
  if (text.startsWith("/")) {
    await maybeDeleteUserMessage(ctx);
    await html(ctx, "Команда не распознана. Открой меню и выбери действие кнопкой.", { reply_markup: homeKeyboard() });
    return;
  }
  const uid = getUid(ctx);

  // Admin reply to forwarded support message
  if (String(ctx.from?.id) === String(env.ALLOWED_USER_ID)) {
    const replied = (ctx.message as any)?.reply_to_message;
    const repliedText = String(replied?.text || replied?.caption || "");
    const targetUserId = extractSupportUserId(repliedText);
    if (replied && targetUserId) {
      await maybeDeleteUserMessage(ctx);
      await sendSupportReplyToUser(ctx, targetUserId, text);
      return;
    }
  }

  if (/^#support\b/i.test(text)) {
    await handleSupportMessage(ctx, text);
    return;
  }

  // legacy reply-keyboard buttons (old clients)
  if (text === "📅 Сегодня" || text === "📈 Прогресс" || text === "👤 Профиль") {
    await clearPending(uid);
    if (text === "📅 Сегодня") await showToday(ctx, false);
    else if (text === "📈 Прогресс") await showProgress(ctx, false);
    else await showMain(ctx, false);
    await maybeDeleteUserMessage(ctx);
    return;
  }

  const onboarding = await getOnboardingState(uid).catch(() => ({ step: null, draft: {} as any }));
  if (onboarding.step && onboarding.step !== "metrics") {
    await showOnboardingStep(ctx, onboarding.step, onboarding.draft || {});
    await maybeDeleteUserMessage(ctx);
    return;
  }
  if (onboarding.step === "metrics") {
    const m = parseOnboardingMetrics(text);
    if (!m) {
      await html(ctx, "Не смог разобрать. Нужны 3 числа: возраст рост вес. Пример: <code>25 178 82</code>", { reply_markup: ONBOARDING_SKIP });
      await maybeDeleteUserMessage(ctx);
      return;
    }
    await setOnboardingState(uid, "tz", { ...(onboarding.draft || {}), ...m });
    await showOnboardingStep(ctx, "tz", { ...(onboarding.draft || {}), ...m });
    await maybeDeleteUserMessage(ctx);
    return;
  }

  const pending = await getPendingAction(uid).catch(() => null);

  // Pending actions from menu buttons (no slash commands)
  if (pending === "support") {
    await clearPending(uid);
    await handleSupportMessage(ctx, `/support ${text}`);
    return;
  }
  if (pending === "profile") {
    await clearPending(uid);
    await handleProfileText(ctx, text);
    return;
  }
  if (pending === "plan_train") {
    await clearPending(uid);
    await runPlanGeneration(ctx, "train", text);
    return;
  }
  if (pending === "plan_food") {
    await clearPending(uid);
    await runPlanGeneration(ctx, "food", text);
    return;
  }
  if (pending === "plan_train_accent") {
    await clearPending(uid);
    const draft = await getPlanDraft(uid).catch(() => null);
    await clearPlanDraft(uid).catch(() => undefined);
    const p = await getProfile(uid);
    const days = Number(draft?.days || 3);
    const split = String(draft?.split || "auto");
    const accent = text.trim() || "равномерно на всё тело";
    await maybeDeleteUserMessage(ctx);
    await runPlanGeneration(ctx, "train", buildTrainPlanRequest(days, split, accent, p));
    return;
  }
  if (pending === "plan_food_notes") {
    await clearPending(uid);
    const draft = await getPlanDraft(uid).catch(() => null);
    await clearPlanDraft(uid).catch(() => undefined);
    const p = await getProfile(uid);
    const meals = Number(draft?.meals || 3);
    const notes = text.trim() || "обычный рацион";
    await maybeDeleteUserMessage(ctx);
    await runPlanGeneration(ctx, "food", buildFoodPlanRequest(meals, notes, p));
    return;
  }
  if (pending === "save_train") {
    await clearPending(uid);
    await handleSavePlan(ctx, "train", text);
    return;
  }
  if (pending === "save_food") {
    await clearPending(uid);
    await handleSavePlan(ctx, "food", text);
    return;
  }
  if (pending === "plan_ask:train" || pending === "plan_ask:food") {
    const kind = pending === "plan_ask:food" ? "food" : "train";
    const p = await getProfile(uid);
    if (!p) { await html(ctx, "Сначала заполни профиль.", { reply_markup: homeKeyboard() }); await maybeDeleteUserMessage(ctx); return; }
    const plan = await getLatestPlan(uid, kind);
    const planText = String((plan as any)?.content || "").trim();
    if (!planText) {
      await clearPending(uid).catch(() => undefined);
      await html(ctx, "Сначала сохрани или сгенерируй план, потом можно задавать вопросы по нему.", { reply_markup: backToMenuKeyboard() });
      await maybeDeleteUserMessage(ctx);
      return;
    }

    // AI limit: 2/day for non-admin/non-PRO, unlimited for PRO/admin
    const isAdmin = String(uid) === String(env.ALLOWED_USER_ID);
    const billing = await getBillingStatus(uid, env.ALLOWED_USER_ID).catch(() => null as any);
    const isPro = !!billing?.hasSubscription;
    if (!isAdmin && !isPro) {
      const dateKey = getUserDateKey(p as any);
      const usage = await getCoachDailyUsage(uid, dateKey).catch(() => ({ used: 0, limit: 2, remaining: 2, isLimited: false }));
      if (usage.isLimited) {
        await clearPending(uid).catch(() => undefined);
        const kb = new InlineKeyboard();
        btn(kb, "💎 Открыть PRO", "cmd:sub", "sub", "success"); kb.row();
        btn(kb, "↩️ Назад к плану", kind === "train" ? "cmd:plan_train" : "cmd:plan_food", "back");
        await html(ctx, "🔒 Лимит вопросов ИИ-тренера на сегодня исчерпан (2 из 2). Оформи FitBot PRO или попробуй завтра.", { reply_markup: kb });
        await maybeDeleteUserMessage(ctx);
        return;
      }
      await incrementCoachDailyUsage(uid, dateKey).catch(() => undefined);
    }

    if (!(await ensureAiAllowed(ctx))) { await maybeDeleteUserMessage(ctx); return; }
    await ctx.replyWithChatAction("typing");

    const profileContext = profileText(p);
    const targetsContext = `Ккал ${p.targets.kcal}, Б ${p.targets.protein} / Ж ${p.targets.fat} / У ${p.targets.carbs}`;

    let result: { reply: string; updatedPlan?: string };
    try {
      result = await askOrModifyPlan({ kind, currentPlanText: planText, profileContext, targetsContext, userMessage: text });
    } catch (e) {
      console.error("plan_ask failed:", e);
      await html(ctx, escapeHtml(isOverloaded(e) ? OVERLOADED_REPLY : "Не удалось ответить по плану. Попробуй ещё раз."), {
        reply_markup: (() => { const kb = new InlineKeyboard(); btn(kb, "↩️ Назад к плану", kind === "train" ? "cmd:plan_train" : "cmd:plan_food", "back"); return kb; })()
      });
      await maybeDeleteUserMessage(ctx);
      return;
    }

    const reply = String(result.reply || "").trim() || "Готово.";
    const updatedPlan = String(result.updatedPlan || "").trim();
    const explicitApply = /(обнови(ть)?\s+план|перепиши(\s+план)?|поменяй\s+в\s+плане|замени.*(в\s+плане|и\s+обнови|и\s+перепиши)|примен(и|ить)\s+замен|сохрани\s+план|замени\s+и\s+сохрани)/i.test(text);

    if (updatedPlan && explicitApply) {
      await savePlan(uid, kind, updatedPlan);
      await setPlanDraft(uid, null).catch(() => undefined);
      await clearPending(uid).catch(() => undefined);
      await maybeDeleteUserMessage(ctx);
      await showPlanScreen(ctx, kind, 0, false, `✅ План обновлён. ${reply.slice(0, 180)}`);
      return;
    }

    // Keep pending mode so user can ask follow-ups; store proposed plan for one-tap apply.
    if (updatedPlan) {
      await setPlanDraft(uid, { type: kind, pendingPlanText: updatedPlan }).catch(() => undefined);
    } else {
      const existingDraft = await getPlanDraft(uid).catch(() => null);
      if (!existingDraft?.pendingPlanText || existingDraft.type !== kind) {
        await setPlanDraft(uid, { type: kind }).catch(() => undefined);
      }
    }

    const kb = new InlineKeyboard();
    if (updatedPlan) { btn(kb, "🔄 Применить замену в карточку", `plan_apply:${kind}`, "save", "success"); kb.row(); }
    btn(kb, "↩️ Назад к плану", kind === "train" ? "cmd:plan_train" : "cmd:plan_food", "back");

    await html(ctx, escapeHtml(reply).slice(0, 3800), { reply_markup: kb });
    await maybeDeleteUserMessage(ctx);
    return;
  }

  if (pending === "ai_chat") {
    const p = await getProfile(uid);
    if (!p) { await html(ctx, "Сначала заполни профиль.", { reply_markup: homeKeyboard() }); await maybeDeleteUserMessage(ctx); return; }
    await aiCoachReply(ctx, uid, text, p);
    await maybeDeleteUserMessage(ctx);
    return;
  }

  // Auto-detect profile form (without pressing button)
  if (looksLikeProfileForm(text)) {
    await handleProfileText(ctx, text);
    return;
  }

  // Quick profile updates by plain text
  if (/^цель(?=\s|$|:)/i.test(text)) {
    const g = parseGoalText(text);
    if (!g) { await html(ctx, "Не понял цель. Напиши: <code>цель сушка</code> / <code>цель набор</code> / <code>цель рекомпозиция</code>", { reply_markup: homeKeyboard() }); return; }
    const existing = await getProfileRaw(uid);
    if (existing?.age && existing?.height_cm && existing?.weight_kg) {
      const t = calcOnboardingTargets({ sex: (String(existing.sex)==="female"?"female":"male"), age:Number(existing.age), heightCm:Number(existing.height_cm), weightKg:Number(existing.weight_kg), goal:g, activity:(String(existing.activity_level)==="low"?"low":String(existing.activity_level)==="high"?"high":"medium") as any });
      await updateProfileTargets(uid, t);
    }
    await upsertProfileCommand(uid, { goal:g } as any);
    await html(ctx, "Профиль обновлён. Цель обновлена." + (existing?.age ? " КБЖУ пересчитаны под новую цель." : ""), { reply_markup: homeKeyboard() });
    await maybeDeleteUserMessage(ctx);
    return;
  }
  if (/^кбжу(?=\s|$|:)/i.test(text) || /^калори(и|я)(?=\s|$|:)/i.test(text)) {
    if (/авто/i.test(text)) {
      const existing = await getProfileRaw(uid);
      if (!existing?.age || !existing?.height_cm || !existing?.weight_kg) { await html(ctx, "Сначала заполни профиль (возраст/рост/вес), потом можно <code>кбжу авто</code>.", { reply_markup: homeKeyboard() }); return; }
      const t = calcOnboardingTargets({ sex:(String(existing.sex)==="female"?"female":"male"), age:Number(existing.age), heightCm:Number(existing.height_cm), weightKg:Number(existing.weight_kg), goal:(String(existing.goal||"recomp") as any), activity:(String(existing.activity_level)==="low"?"low":String(existing.activity_level)==="high"?"high":"medium") as any });
      await updateProfileTargets(uid, t);
      await html(ctx, `Профиль обновлён. КБЖУ пересчитаны автоматически: ${t.kcal} ккал (${t.protein}/${t.fat}/${t.carbs}).`, { reply_markup: homeKeyboard() });
      await maybeDeleteUserMessage(ctx);
      return;
    }
    const mm = text.match(/(\d{3,5})(?:\s*\/\s*(\d{1,3})\s*\/\s*(\d{1,3})\s*\/\s*(\d{1,3}))?/);
    if (!mm) { await html(ctx, "Формат: <code>кбжу 2800</code> или <code>кбжу 2800/180/80/320</code> или <code>кбжу авто</code>", { reply_markup: homeKeyboard() }); return; }
    const pNow = await getProfile(uid);
    await updateProfileTargets(uid, { kcal:Number(mm[1]), protein:mm[2]?Number(mm[2]):pNow?.targets?.protein ?? undefined, fat:mm[3]?Number(mm[3]):pNow?.targets?.fat ?? undefined, carbs:mm[4]?Number(mm[4]):pNow?.targets?.carbs ?? undefined } as any);
    await html(ctx, "Профиль обновлён. КБЖУ обновлены.", { reply_markup: homeKeyboard() });
    await maybeDeleteUserMessage(ctx);
    return;
  }
  if (/^программа(?=\s|$|:)/i.test(text)) {
    const name = text.replace(/^программа(?=\s|$|:)[:\s-]*/i, "").trim();
    if (!name) { await html(ctx, "Формат: <code>программа PPL 4 дня</code>", { reply_markup: homeKeyboard() }); return; }
    await upsertProfileCommand(uid, { programName: name } as any);
    await html(ctx, `Профиль обновлён. Программа сохранена: ${escapeHtml(name)}`, { reply_markup: homeKeyboard() });
    await maybeDeleteUserMessage(ctx);
    return;
  }

  const p = await getProfile(uid);
  if (!p) {
    if (!looksLikeProfileForm(text)) {
      await html(ctx, "Сначала заполни профиль через кнопку «👤 Профиль» в меню (или отправь анкету сообщением).", { reply_markup: backToMenuKeyboard() });
    }
    await maybeDeleteUserMessage(ctx);
    return;
  }

  const profile = p.profile;
  const targets = p.targets;
  const date = today();

  // Multi-line weight+waist
  if (text.includes("\n") && parseWeightLine(text)) {
    const wm = parseWeightLine(text);
    if (wm) {
      await addBodyMetric(uid, { weightKg: wm.weightKg, waistCm: wm.waistCm ?? null });
      await html(ctx, `Замер сохранён: вес ${fmtNum(wm.weightKg)} кг${wm.waistCm != null ? `, талия ${fmtNum(wm.waistCm)} см` : ""}.`, { reply_markup: homeKeyboard() });
      await maybeDeleteUserMessage(ctx);
      return;
    }
  }

  // weight
  const weight = parseWeightLine(text);
  if (weight) {
    const existing = await getLatestBodyMetric(uid);
    const waist = weight.waistCm ?? existing?.waistCm ?? null;
    await addBodyMetric(uid, { weightKg: weight.weightKg, waistCm: waist ?? null });
    await html(ctx, `Вес сохранён: ${fmtNum(weight.weightKg)} кг${waist != null ? `, талия ${fmtNum(waist)} см` : ""}.`, { reply_markup: homeKeyboard() });
    await maybeDeleteUserMessage(ctx);
    return;
  }

  // waist
  const waist = parseWaistLine(text);
  if (waist) {
    const existing = await getLatestBodyMetric(uid);
    const w = existing?.weightKg ?? profile.weightKg;
    if (!w) { await html(ctx, "Сначала запиши вес, потом талию.", { reply_markup: homeKeyboard() }); await maybeDeleteUserMessage(ctx); return; }
    await addBodyMetric(uid, { weightKg: w, waistCm: waist.waistCm });
    await html(ctx, `Талия сохранена: ${fmtNum(waist.waistCm)} см (вес ${fmtNum(w)} кг).`, { reply_markup: homeKeyboard() });
    await maybeDeleteUserMessage(ctx); return;
  }

  // direct plan generation request from chat text
  const planReq = text.trim();
  const lowerPlan = planReq.toLowerCase();
  const asksPlan = /(\bплан\b|программ)/i.test(lowerPlan) && /(состав|сдела|найди|подбер|распиш|придум|сгенер|нужен|нужна|хочу|построй)/i.test(lowerPlan);
  if (asksPlan) {
    const isFoodPlanReq = /(питан|рацион|меню|ед[аыу]|кбжу)/i.test(lowerPlan);
    const isTrainPlanReq = /(трениров|сплит|зал|упражн|фулбоди|верх|низ|ппл|ppl|силов)/i.test(lowerPlan);
    if (isFoodPlanReq || isTrainPlanReq) {
      const type = isFoodPlanReq && !isTrainPlanReq ? "food" : "train";
      await maybeDeleteUserMessage(ctx);
      await runPlanGeneration(ctx, type, planReq);
      return;
    }
  }

  // workout
  if (isWorkoutText(text)) {
    const reply = await handleWorkout(uid, text);
    await html(ctx, reply, { reply_markup: homeKeyboard() });
    await maybeDeleteUserMessage(ctx);
    return;
  }

  // analysis / explanation (explicit)
  if (isAnalysisText(text) && looksLikeLabOrReport(text)) {
    if (!(await ensureAiAllowed(ctx))) { await maybeDeleteUserMessage(ctx); return; }
    await ctx.replyWithChatAction("typing");
    try {
      const out = await explainAnalysis({ text, profileContext: profileText(p) });
      await sendBlocks(ctx, [bold("Разбор"), escapeHtml(out)], { reply_markup: homeKeyboard() });
    } catch (e) { console.error(e); await html(ctx, `Ошибка разбора: ${escapeHtml(String((e as Error)?.message || e).slice(0,180))}`, { reply_markup: homeKeyboard() }); }
    await maybeDeleteUserMessage(ctx);
    return;
  }

  // food
  if (isFoodMentionText(text) || (hasFoodAmount(text) && !isAnalysisText(text))) {
    if (!(await ensureAiAllowed(ctx))) { await maybeDeleteUserMessage(ctx); return; }
    await ctx.replyWithChatAction("typing");
    try {
      const assessment = await estimateFood({ text, profileContext: await eatenContext(uid, p, date) });
      if (!assessment.isConfident) {
        await sendFoodClarification(ctx, uid, assessment, date);
      } else {
        const meal = assessmentToMeal(assessment);
        if (isNotFoodMeal(meal)) { await html(ctx, OFF_TOPIC_REPLY, { reply_markup: homeKeyboard() }); await maybeDeleteUserMessage(ctx); return; }
        await logMeal(ctx, uid, p, meal, date);
      }
    } catch (e) { console.error(e); await html(ctx, `Ошибка разбора еды: ${escapeHtml(String((e as Error)?.message || e).slice(0,180))}`, { reply_markup: homeKeyboard() }); }
    await maybeDeleteUserMessage(ctx);
    return;
  }

  // Free AI chat is allowed only inside AI coach tab.
  const pendingNow = await getPendingAction(uid).catch(() => null);
  if (pendingNow === "ai_chat") {
    if (p) await aiCoachReply(ctx, uid, text, p);
    else await html(ctx, "Сначала заполни профиль.", { reply_markup: homeKeyboard() });
    await maybeDeleteUserMessage(ctx);
    return;
  }
  const lowerPlan2 = text.trim().toLowerCase();
  const asksPlan2 = /(^|\s|[^a-zа-яё])(план|программ)([^a-zа-яё]|\s|$)/i.test(lowerPlan2) && /(состав|сдела|найди|подбер|распиш|придум|сгенер|нужен|нужна|хочу|построй)/i.test(lowerPlan2);
  if (asksPlan2) {
    const isFoodPlanReq2 = /(питан|рацион|меню|ед[аыу]|кбжу)/i.test(lowerPlan2);
    const isTrainPlanReq2 = /(трениров|сплит|зал|упражн|фулбоди|верх|низ|ппл|ppl|силов)/i.test(lowerPlan2);
    if (isFoodPlanReq2 || isTrainPlanReq2) {
      const type = isFoodPlanReq2 && !isTrainPlanReq2 ? "food" : "train";
      await maybeDeleteUserMessage(ctx);
      await runPlanGeneration(ctx, type, text.trim());
      return;
    }
  }
  if (!looksLikeTrackerText(text)) {
    await html(ctx, "Для вопросов и консультаций перейди во вкладку «🧠 ИИ-тренер» в главном меню.", {
      reply_markup: (() => { const kb = new InlineKeyboard(); btn(kb, "🧠 ИИ-тренер", "nav:ai_chat", "coach", "success"); kb.row(); btn(kb, "🏠 Главное меню", "nav:home", "home", "primary"); return kb; })()
    });
    await maybeDeleteUserMessage(ctx);
    return;
  }
  await html(ctx, "Не понял сообщение. Можешь записать еду, вес/замер, тренировку или открыть «🧠 ИИ-тренер» для вопроса.", {
    reply_markup: (() => { const kb = new InlineKeyboard(); btn(kb, "🧠 ИИ-тренер", "nav:ai_chat", "coach", "success"); kb.row(); btn(kb, "🏠 Главное меню", "nav:home", "home", "primary"); return kb; })()
  });
  await maybeDeleteUserMessage(ctx);
});

bot.on("message:photo", async ctx => {
  const uid = getUid(ctx);
  const pending = await getPendingAction(uid).catch(() => null);
  const caption = ctx.message.caption || "";

  // Support photo (pending action) -> forward to admin
  if (pending === "support") {
    await clearPending(uid);
    const adminId = env.ALLOWED_USER_ID;
    const from = ctx.from;
    const uname = from?.username ? `@${from.username}` : "(без username)";
    const name = [from?.first_name, from?.last_name].filter(Boolean).join(" ") || "(без имени)";
    const text = [
      "🆘 Обращение в поддержку (фото)",
      `user_id: ${uid}`,
      `имя: ${name}`,
      `username: ${uname}`,
      "",
      caption || "(без подписи)"
    ].join("\n");
    try {
      const photos = ctx.message.photo;
      const fileId = photos[photos.length - 1].file_id;
      const fwd = await ctx.api.sendPhoto(String(adminId), fileId, { caption: text });
      if ((fwd as any)?.message_id) await trackMessageId(String(adminId), Number((fwd as any).message_id)).catch(() => undefined);
    } catch (e) {
      console.error("support photo forward failed:", e);
      try {
        const fwd = await ctx.api.sendMessage(String(adminId), text + "\n\n(не удалось переслать фото)");
        if ((fwd as any)?.message_id) await trackMessageId(String(adminId), Number((fwd as any).message_id)).catch(() => undefined);
      } catch {}
    }
    await html(ctx, "Обращение передано в поддержку. Ответим в ближайшее время.", { reply_markup: homeKeyboard() });
    await maybeDeleteUserMessage(ctx);
    return;
  }

  // Save plan via pending action (photo without slash command)
  if (pending === "save_train" || pending === "save_food") {
    const type = pending === "save_train" ? "train" : "food";
    if (!(await ensureAiAllowed(ctx))) { await maybeDeleteUserMessage(ctx); return; }
    await ctx.replyWithChatAction("typing");
    try {
      const photos = ctx.message.photo;
      const file = await ctx.api.getFile(photos[photos.length - 1].file_id);
      const host = ["api", "telegram", "org"].join(".");
      const url = `https://${host}/file/bot${env.FIT_BOT_TOKEN}/${file.file_path}`;
      const bytes = Buffer.from(await (await fetch(url)).arrayBuffer());
      const base64 = bytes.toString("base64");
      const extra = caption.replace(/^\/(save_train|save_food)(?:@\S+)?\s*/i, "").trim();
      const extracted = await extractTextFromImage({ imageBase64: base64, mimeType: "image/jpeg", hint: type === "train" ? "план тренировок" : "план питания" });
      const content = [extra, extracted].filter(Boolean).join("\n").trim();
      if (!content) { await html(ctx, "Не удалось распознать текст на фото. Попробуй текстом.", { reply_markup: homeKeyboard() }); await maybeDeleteUserMessage(ctx); return; }
      await savePlan(uid, type as any, content);
      await clearPending(uid);
      await showPlanScreen(ctx, type, 0, false, type === "train" ? "План тренировок сохранён." : "План питания сохранён.");
    } catch (e) {
      console.error(e);
      await html(ctx, `Ошибка сохранения плана по фото: ${escapeHtml(String((e as Error)?.message || e).slice(0,180))}`, { reply_markup: homeKeyboard() });
    }
    await maybeDeleteUserMessage(ctx);
    return;
  }

  // save_train/save_food via photo caption
  const saveMatch = caption.match(/^\/(save_train|save_food)(?:@\S+)?\s*([\s\S]*)$/i);
  if (saveMatch) {
    const uid2 = getUid(ctx);
    const type = saveMatch[1].toLowerCase() === "save_train" ? "train" : "food";
    const extra = (saveMatch[2] || "").trim();
    if (!(await ensureAiAllowed(ctx))) { await maybeDeleteUserMessage(ctx); return; }
    await ctx.replyWithChatAction("typing");
    try {
      const photos = ctx.message.photo;
      const file = await ctx.api.getFile(photos[photos.length - 1].file_id);
      const host = ["api", "telegram", "org"].join(".");
      const url = `https://${host}/file/bot${env.FIT_BOT_TOKEN}/${file.file_path}`;
      const bytes = Buffer.from(await (await fetch(url)).arrayBuffer());
      const base64 = bytes.toString("base64");
      const extracted = await extractTextFromImage({ imageBase64: base64, mimeType: "image/jpeg", hint: type === "train" ? "план тренировок" : "план питания" });
      const content = [extra, extracted].filter(Boolean).join("\n").trim();
      if (!content) { await html(ctx, "Не удалось распознать текст на фото. Попробуй текстом.", { reply_markup: homeKeyboard() }); await maybeDeleteUserMessage(ctx); return; }
      await savePlan(uid2, type as any, content);
      await clearPending(uid2);
      await showPlanScreen(ctx, type, 0, false, type === "train" ? "План тренировок сохранён." : "План питания сохранён.");
      await maybeDeleteUserMessage(ctx);
      return;
    } catch (e) { console.error(e); await html(ctx, `Ошибка распознавания фото: ${escapeHtml(String((e as Error)?.message || e).slice(0,180))}`, { reply_markup: homeKeyboard() }); await maybeDeleteUserMessage(ctx); return; }
  }

  const p = await getProfile(uid);
  if (!p) { await html(ctx, "Сначала заполни профиль через кнопку «👤 Профиль».", { reply_markup: backToMenuKeyboard() }); await maybeDeleteUserMessage(ctx); return; }
  if (!(await ensureAiAllowed(ctx))) { await maybeDeleteUserMessage(ctx); return; }
  await ctx.replyWithChatAction("typing");
  try {
    const photos = ctx.message.photo;
    const file = await ctx.api.getFile(photos[photos.length - 1].file_id);
    const host = ["api", "telegram", "org"].join(".");
    const url = `https://${host}/file/bot${env.FIT_BOT_TOKEN}/${file.file_path}`;
    const bytes = Buffer.from(await (await fetch(url)).arrayBuffer());
    const base64 = bytes.toString("base64");

    const isLab = /анализ|кров|гормон|витамин|феррит|липидн/i.test(caption) || isAnalysisText(caption);
    if (isLab && !hasFoodAmount(caption)) {
      const out = await explainAnalysis({ text: caption, imageBase64: base64, mimeType: "image/jpeg", profileContext: profileText(p) });
      await db.execute({ sql: "INSERT INTO analyses(user_id,summary,created_at) VALUES(?,?,?)", args: [uid, out, now()] });
      await html(ctx, safeHtml(out.slice(0, 3800)), { reply_markup: homeKeyboard() });
      await maybeDeleteUserMessage(ctx);
      return;
    }
    const date = today();
    const assessment = await estimateFood({ text: caption, imageBase64: base64, mimeType: "image/jpeg", profileContext: await eatenContext(uid, p, date) });
    if (!assessment.isConfident) {
      await sendFoodClarification(ctx, uid, assessment, date);
    } else {
      const meal = assessmentToMeal(assessment);
      if (isNotFoodMeal(meal)) { await html(ctx, OFF_TOPIC_REPLY, { reply_markup: homeKeyboard() }); await maybeDeleteUserMessage(ctx); return; }
      await logMeal(ctx, uid, p, meal, date);
    }
  } catch (e) {
    console.error("photo failed:", e);
    await html(ctx, `Ошибка распознавания фото: ${escapeHtml(String((e as Error)?.message || e).slice(0,180))}`, { reply_markup: homeKeyboard() });
  }
  await maybeDeleteUserMessage(ctx);
});
