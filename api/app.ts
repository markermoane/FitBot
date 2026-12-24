import type { VercelRequest, VercelResponse } from "@vercel/node";
import { env } from "../src/config.js";
import {
  consumeAppLinkCode,
  getUserIdByAppToken,
  getProfileRaw,
  getRecentBodyMetrics,
  getRecentWorkoutLogs,
  getFoodEntriesByDate,
  getBillingStatus,
  getUserDateKey,
  getCoachDailyUsage,
  incrementCoachDailyUsage,
  addBodyMetric,
  getRecentChat,
  addFoodEntries
} from "../src/db.js";
import { dayRangeUtc, sumMacros } from "../src/format.js";
import { calculateTargets, type Profile } from "../src/nutrition.js";
import { getOffsetMin } from "../src/cron.js";
import { askFitnessCoach } from "../src/vision.js";
import { createSbpPayment } from "../src/yookassa-api.js";

function setCors(res: VercelResponse) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
}

function sendJson(res: VercelResponse, status: number, data: unknown) {
  setCors(res);
  return res.status(status).json(data);
}

function getAction(req: VercelRequest): string {
  const q = req.query?.action;
  const raw = Array.isArray(q) ? q[0] : q;
  if (raw) return String(raw).toLowerCase();
  const url = String(req.url || "");
  const m = url.match(/\/api\/app\/?([a-z_]+)?/i);
  return String(m?.[1] || "").toLowerCase();
}

function getBearer(req: VercelRequest): string {
  const h = req.headers.authorization;
  const v = Array.isArray(h) ? h[0] : h;
  if (!v) return "";
  const m = String(v).match(/^Bearer\s+(.+)$/i);
  return m?.[1]?.trim() || "";
}

function readBody(req: VercelRequest): any {
  try {
    const b = (req as any).body;
    if (!b) return {};
    if (typeof b === "string") {
      try { return JSON.parse(b); } catch { return {}; }
    }
    if (typeof b === "object") return b;
    return {};
  } catch {
    return {};
  }
}

async function requireUser(req: VercelRequest): Promise<string | null> {
  const token = getBearer(req);
  if (!token) return null;
  return await getUserIdByAppToken(token);
}

function buildProfilePayload(raw: any) {
  const profile: Profile = {
    sex: (raw?.sex ?? "male") as any,
    age: Number(raw?.age ?? 25),
    heightCm: Number(raw?.height_cm ?? 175),
    weightKg: Number(raw?.weight_kg ?? 75),
    goal: (raw?.goal ?? "recomp") as any,
    activity: (raw?.activity ?? "moderate") as any
  };
  let targets: any = null;
  try {
    const base = calculateTargets(profile);
    const overrideKcal = Number(raw?.target_kcal);
    targets = Number.isFinite(overrideKcal) && overrideKcal > 0
      ? {
          ...base,
          kcal: Math.round(overrideKcal),
          protein: Number(raw?.target_protein) > 0 ? Math.round(Number(raw.target_protein)) : base.protein,
          fat: Number(raw?.target_fat) > 0 ? Math.round(Number(raw.target_fat)) : base.fat,
          carbs: Number(raw?.target_carbs) > 0 ? Math.round(Number(raw.target_carbs)) : base.carbs
        }
      : base;
  } catch {
    targets = null;
  }
  return {
    userId: String(raw?.user_id ?? ""),
    name: raw?.name ?? null,
    sex: profile.sex,
    age: profile.age,
    heightCm: profile.heightCm,
    weightKg: profile.weightKg,
    goal: profile.goal,
    activity: profile.activity,
    activityLevel: raw?.activity_level ?? null,
    programName: raw?.program_name ?? null,
    baseWeights: raw?.base_weights ?? null,
    timezone: raw?.timezone ?? "Europe/Samara",
    targets
  };
}

async function buildDashboard(userId: string) {
  const raw = await getProfileRaw(userId);
  if (!raw) return null;
  const profile = buildProfilePayload(raw);
  const billing = await getBillingStatus(userId, env.ALLOWED_USER_ID).catch(() => null);
  const tz = String(raw?.timezone || "Europe/Samara");
  const offsetMin = getOffsetMin(tz);
  const dateKey = getUserDateKey({ timezone: tz } as any);
  const items = await getFoodEntriesByDate(userId, dateKey, offsetMin).catch(() => [] as any[]);
  const eaten = sumMacros(items as any[]);
  const todaySummary = {
    date: dateKey,
    kcal: Math.round(eaten.kcal),
    protein: Math.round(eaten.protein),
    fat: Math.round(eaten.fat),
    carbs: Math.round(eaten.carbs),
    entries: items.length,
    targetKcal: profile.targets?.kcal ?? null,
    targetProtein: profile.targets?.protein ?? null,
    targetFat: profile.targets?.fat ?? null,
    targetCarbs: profile.targets?.carbs ?? null
  };
  const todayFood = items.map((x: any) => ({
    id: x.id ?? null,
    description: x.description,
    grams: x.grams ?? null,
    kcal: Number(x.kcal || 0),
    protein: Number(x.protein || 0),
    fat: Number(x.fat || 0),
    carbs: Number(x.carbs || 0),
    created_at: x.created_at
  }));
  const metrics = await getRecentBodyMetrics(userId, 30).catch(() => []);
  const workouts = await getRecentWorkoutLogs(userId, 30).catch(() => []);
  return { profile, billing, todaySummary, todayFood, metrics, workouts };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  setCors(res);
  if (req.method === "OPTIONS") return res.status(200).end();

  const action = getAction(req);

  try {
    if (action === "auth" && req.method === "POST") {
      const code = String(readBody(req)?.code ?? "").trim();
      if (!code) return sendJson(res, 400, { error: "code_required" });
      const result = await consumeAppLinkCode(code);
      if (!result) return sendJson(res, 401, { error: "invalid_code" });
      return sendJson(res, 200, { token: result.token, userId: result.userId });
    }

    if (action === "dashboard" && req.method === "GET") {
      const userId = await requireUser(req);
      if (!userId) return sendJson(res, 401, { error: "unauthorized" });
      const data = await buildDashboard(userId);
      if (!data) return sendJson(res, 404, { error: "profile_not_found" });
      return sendJson(res, 200, data);
    }

    if (action === "metric" && req.method === "POST") {
      const userId = await requireUser(req);
      if (!userId) return sendJson(res, 401, { error: "unauthorized" });
      const body = readBody(req) as any;
      const weightKg = Number(body.weight_kg ?? body.weightKg);
      const waistCmRaw = body.waist_cm ?? body.waistCm;
      const waistCm = waistCmRaw === null || waistCmRaw === undefined || waistCmRaw === "" ? null : Number(waistCmRaw);
      if (!Number.isFinite(weightKg) || weightKg < 20 || weightKg > 400) {
        return sendJson(res, 400, { error: "invalid_weight" });
      }
      if (waistCm !== null && (!Number.isFinite(waistCm) || waistCm < 30 || waistCm > 300)) {
        return sendJson(res, 400, { error: "invalid_waist" });
      }
      await addBodyMetric(userId, { weightKg, waistCm });
      const metrics = await getRecentBodyMetrics(userId, 30);
      return sendJson(res, 200, { ok: true, metrics });
    }

    if (action === "coach" && req.method === "POST") {
      const userId = await requireUser(req);
      if (!userId) return sendJson(res, 401, { error: "unauthorized" });
      const question = String(readBody(req)?.question ?? "").trim();
      if (!question) return sendJson(res, 400, { error: "question_required" });

      const raw = await getProfileRaw(userId);
      if (!raw) return sendJson(res, 404, { error: "profile_not_found" });
      const profile = buildProfilePayload(raw);
      const billing = await getBillingStatus(userId, env.ALLOWED_USER_ID).catch(() => null as any);
      const isAdmin = String(userId) === String(env.ALLOWED_USER_ID);
      const isPro = !!billing?.hasSubscription;

      let remaining: number | null = null;
      if (!isAdmin && !isPro) {
        const dateKey = getUserDateKey({ timezone: raw?.timezone || "Europe/Samara" } as any);
        const usage = await getCoachDailyUsage(userId, dateKey);
        if (usage.isLimited) {
          return sendJson(res, 429, { error: "limit_reached", remaining: 0, limit: usage.limit });
        }
        const next = await incrementCoachDailyUsage(userId, dateKey);
        remaining = next.remaining;
      } else {
        remaining = null; // unlimited
      }

      const tz = String(raw?.timezone || "Europe/Samara");
      const offsetMin = getOffsetMin(tz);
      const dateKey = getUserDateKey({ timezone: tz } as any);
      const items = await getFoodEntriesByDate(userId, dateKey, offsetMin).catch(() => [] as any[]);
      const eaten = sumMacros(items as any[]);
      const profileContext = [
        `Профиль: ${profile.name || "Пользователь"}, ${profile.age} лет, ${profile.heightCm} см, ${profile.weightKg} кг, цель ${profile.goal}.`,
        `Цель КБЖУ: ${profile.targets?.kcal ?? "—"} ккал (Б ${profile.targets?.protein ?? "—"} / Ж ${profile.targets?.fat ?? "—"} / У ${profile.targets?.carbs ?? "—"}).`
      ].join("\n");
      const todaySummary = `Дата: ${dateKey}. Съедено: ${Math.round(eaten.kcal)} ккал, Б ${Math.round(eaten.protein)} / Ж ${Math.round(eaten.fat)} / У ${Math.round(eaten.carbs)}. Цель: ${profile.targets?.kcal ?? "—"} ккал, Б ${profile.targets?.protein ?? "—"} / Ж ${profile.targets?.fat ?? "—"} / У ${profile.targets?.carbs ?? "—"}.`;
      const history = await getRecentChat(userId, 6).catch(() => []);
      const answer = await askFitnessCoach({ question, profileContext, todaySummary, history });
      const clean = String(answer || "").replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, "$1: $2").replace(/\[([^\]]+)\]\([^\)]+\)/g, "$1").trim();
      return sendJson(res, 200, { answer: clean, remaining });
    }

    if (action === "food_add" && req.method === "POST") {
      const userId = await requireUser(req);
      if (!userId) return sendJson(res, 401, { error: "unauthorized" });
      const body = readBody(req) as any;
      const description = String(body.description || "").trim();
      if (!description) return sendJson(res, 400, { error: "description_required" });
      const num = (v: any) => { const x = Number(v); return Number.isFinite(x) && x >= 0 ? Math.round(x * 10) / 10 : 0; };
      const kcal = num(body.kcal);
      const protein = num(body.protein);
      const fat = num(body.fat);
      const carbs = num(body.carbs);
      const gramsRaw = body.grams == null || body.grams === "" ? null : Number(body.grams);
      const grams = gramsRaw != null && Number.isFinite(gramsRaw) && gramsRaw > 0 ? gramsRaw : null;
      await addFoodEntries(userId, [{ description, grams, kcal, protein, fat, carbs } as any], new Date().toISOString());
      const raw = await getProfileRaw(userId);
      const tz = String(raw?.timezone || "Europe/Samara");
      const offsetMin = getOffsetMin(tz);
      const dateKey = getUserDateKey({ timezone: tz } as any);
      const items = await getFoodEntriesByDate(userId, dateKey, offsetMin).catch(() => [] as any[]);
      const eaten = sumMacros(items as any[]);
      const todayFood = items.map((x: any) => ({ id: x.id ?? null, description: x.description, grams: x.grams ?? null, kcal: Number(x.kcal || 0), protein: Number(x.protein || 0), fat: Number(x.fat || 0), carbs: Number(x.carbs || 0), created_at: x.created_at }));
      return sendJson(res, 200, { ok: true, todayFood, todaySummary: { date: dateKey, kcal: Math.round(eaten.kcal), protein: Math.round(eaten.protein), fat: Math.round(eaten.fat), carbs: Math.round(eaten.carbs), entries: items.length } });
    }

    if (action === "pay_sbp" && req.method === "POST") {
      const userId = await requireUser(req);
      if (!userId) return sendJson(res, 401, { error: "unauthorized" });
      const payment = await createSbpPayment(userId, 390);
      return sendJson(res, 200, { confirmationUrl: payment.confirmationUrl });
    }

    return sendJson(res, 404, { error: "not_found" });
  } catch (e: any) {
    console.error("api/app error:", e);
    return sendJson(res, 500, { error: "internal_error" });
  }
}
