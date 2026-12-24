import "dotenv/config";
import { createClient } from "@libsql/client";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { addDbQueryMs } from "./perf.js";
import { dayRangeUtc, type FoodRow, type SetLog, type WorkoutPlan } from "./format.js";

const databaseUrl =
  process.env.DATABASE_URL?.trim() || "file:./fitbot.local.db";

const databaseAuthToken =
  process.env.DATABASE_AUTH_TOKEN?.trim() || undefined;

const _db = createClient({
  url: databaseUrl,
  authToken: databaseAuthToken
});

const _origExecute = _db.execute.bind(_db);
(_db as any).execute = async (...args: any[]) => {
  const t0 = performance.now();
  try {
    return await (_origExecute as any)(...args);
  } finally {
    addDbQueryMs(performance.now() - t0);
  }
};
const _origBatch = _db.batch.bind(_db);
(_db as any).batch = async (...args: any[]) => {
  const t0 = performance.now();
  try {
    return await (_origBatch as any)(...args);
  } finally {
    addDbQueryMs(performance.now() - t0);
  }
};

export const db = _db;

let initialized: Promise<void> | null = null;
let initializedDbUrl: string | null = null;

export function initDb() {
  const currentUrl = process.env.DATABASE_URL?.trim() || databaseUrl;
  if (initialized && initializedDbUrl !== currentUrl) {
    initialized = null;
    initializedDbUrl = null;
  }
  initialized ??= (async () => {
    await db.batch([
      `CREATE TABLE IF NOT EXISTS profiles (
        user_id TEXT PRIMARY KEY, sex TEXT NOT NULL, age INTEGER NOT NULL,
        height_cm REAL NOT NULL, weight_kg REAL NOT NULL, goal TEXT NOT NULL,
        activity TEXT NOT NULL, limitations TEXT DEFAULT '', updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS weigh_ins (
        id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL,
        weight_kg REAL NOT NULL, created_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS food_entries (
        id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL,
        description TEXT NOT NULL, grams REAL, kcal REAL NOT NULL,
        protein REAL NOT NULL, fat REAL NOT NULL, carbs REAL NOT NULL,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_food_user_created ON food_entries(user_id, created_at)`,
      `CREATE TABLE IF NOT EXISTS pending_food_requests (
        id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL,
        date TEXT NOT NULL, clarification_text TEXT NOT NULL,
        options_json TEXT NOT NULL, created_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS analyses (
        id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL,
        summary TEXT NOT NULL, created_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS payments (
        id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL,
        provider TEXT NOT NULL, amount INTEGER, currency TEXT,
        days INTEGER NOT NULL, payload TEXT, created_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS chat_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL,
        role TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_chat_user_id ON chat_messages(user_id, id)`,
      `CREATE INDEX IF NOT EXISTS idx_weigh_user ON weigh_ins(user_id, id)`,
      `CREATE INDEX IF NOT EXISTS idx_analyses_user ON analyses(user_id, id)`,
      `CREATE TABLE IF NOT EXISTS workout_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL,
        exercise TEXT NOT NULL, weight_kg REAL NOT NULL, reps_text TEXT NOT NULL,
        tonnage REAL NOT NULL, created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_wlog_user_ex ON workout_logs(user_id, exercise, id)`,
      `CREATE TABLE IF NOT EXISTS checkins (
        id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL,
        sleep_score INTEGER NOT NULL, energy_score INTEGER NOT NULL,
        soreness_score INTEGER NOT NULL, notes TEXT, created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_checkins_user ON checkins(user_id, id)`,
      `CREATE TABLE IF NOT EXISTS workout_plans (
        user_id TEXT PRIMARY KEY, plan_text TEXT NOT NULL,
        schedule_json TEXT, updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS body_metrics (
        id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL,
        weight_kg REAL NOT NULL, waist_cm REAL, created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_body_metrics_user ON body_metrics(user_id, id)`,
      `CREATE TABLE IF NOT EXISTS saved_plans (
        id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL,
        type TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_saved_plans_user ON saved_plans(user_id, type, id)`,
      `CREATE TABLE IF NOT EXISTS media_cache (
        cache_key TEXT PRIMARY KEY,
        file_id TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS user_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT NOT NULL,
        message_id INTEGER NOT NULL,
        created_at TEXT NOT NULL
      )`,
      `CREATE INDEX IF NOT EXISTS idx_user_messages_user ON user_messages(user_id, id)`,
      `CREATE TABLE IF NOT EXISTS device_bindings (
        device_hash TEXT PRIMARY KEY,
        first_user_id TEXT NOT NULL,
        linked_user_ids TEXT DEFAULT '[]',
        trial_claimed INTEGER DEFAULT 1,
        created_at TEXT NOT NULL
      )`
    ], "write");
    // Safe migrations for existing DBs (1 PRAGMA + 1 batch instead of N separate round-trips).
    const wanted: Record<string, string> = {
      target_kcal: "REAL",
      target_protein: "REAL",
      target_fat: "REAL",
      target_carbs: "REAL",
      name: "TEXT",
      program_name: "TEXT",
      base_weights: "TEXT",
      pings_enabled: "INTEGER DEFAULT 1",
      timezone: "TEXT DEFAULT 'Europe/Samara'",
      last_protein_ping_date: "TEXT",
      last_weight_ping_date: "TEXT",
      last_day_close_date: "TEXT",
      last_screen_msg_id: "INTEGER",
      recent_msg_ids: "TEXT DEFAULT '[]'",
      onboarding_step: "TEXT",
      onboarding_draft: "TEXT",
      activity_level: "TEXT",
      trial_until: "TEXT",
      trial_used: "INTEGER DEFAULT 0",
      subscription_until: "TEXT",
      daily_ai_date: "TEXT",
      daily_ai_count: "INTEGER DEFAULT 0",
      coach_daily_date: "TEXT",
      coach_daily_used: "INTEGER DEFAULT 0",
      ref_source: "TEXT",
      referred_by: "TEXT",
      referral_bonus_given: "INTEGER DEFAULT 0",
      device_hash: "TEXT",
      device_verified: "INTEGER DEFAULT 0",
      last_ai_request_at: "INTEGER DEFAULT 0",
      referral_qualified: "INTEGER DEFAULT 0",
      pending_action: "TEXT",
      username: "TEXT",
      plan_draft: "TEXT",
      onboarding_nudge_sent: "INTEGER DEFAULT 0",
      app_link_code: "TEXT",
      app_token: "TEXT"
    };
    const info = await db.execute("PRAGMA table_info(profiles)");
    const have = new Set((info.rows as any[]).map((r: any) => String(r.name)));
    const alters = Object.entries(wanted)
      .filter(([col]) => !have.has(col))
      .map(([col, def]) => ({ sql: `ALTER TABLE profiles ADD COLUMN ${col} ${def}`, args: [] as any[] }));
    if (alters.length) await db.batch(alters, "write");
  })().catch(e => { initialized = null; throw e; });
  return initialized;
}

const toFood = (r: any): FoodRow => ({
  id: r.id == null ? undefined : Number(r.id),
  description: String(r.description), grams: r.grams == null ? null : Number(r.grams),
  kcal: Number(r.kcal), protein: Number(r.protein), fat: Number(r.fat), carbs: Number(r.carbs),
  created_at: String(r.created_at)
});

/** Insert one or more food rows in a single batch; createdAt allows back-dating («вчера»). */
export async function addFoodEntries(userId: string, items: Omit<FoodRow, "created_at">[], createdAt = new Date().toISOString()) {
  await initDb();
  await db.batch(items.map(f => ({
    sql: "INSERT INTO food_entries(user_id,description,grams,kcal,protein,fat,carbs,created_at) VALUES(?,?,?,?,?,?,?,?)",
    args: [userId, f.description, f.grams, f.kcal, f.protein, f.fat, f.carbs, createdAt]
  })), "write");
}

/** Food entries of one local day (date = YYYY-MM-DD in the bot's time zone). */
export async function getFoodEntriesByDate(userId: string, date: string, offsetMin: number): Promise<FoodRow[]> {
  await initDb();
  const { from, to } = dayRangeUtc(date, offsetMin);
  const r = await db.execute({
    sql: "SELECT id,description,grams,kcal,protein,fat,carbs,created_at FROM food_entries WHERE user_id=? AND created_at>=? AND created_at<? ORDER BY created_at, id",
    args: [userId, from, to]
  });
  return r.rows.map(toFood);
}

/** Food entries between two local dates, inclusive. */
export async function getFoodEntriesRange(userId: string, fromDate: string, toDate: string, offsetMin: number): Promise<FoodRow[]> {
  await initDb();
  const r = await db.execute({
    sql: "SELECT id,description,grams,kcal,protein,fat,carbs,created_at FROM food_entries WHERE user_id=? AND created_at>=? AND created_at<? ORDER BY created_at, id",
    args: [userId, dayRangeUtc(fromDate, offsetMin).from, dayRangeUtc(toDate, offsetMin).to]
  });
  return r.rows.map(toFood);
}

// ---------- food entry deletion ----------

/** Delete one food entry by id (scoped to the user). Returns the deleted row or null. */
export async function deleteFoodEntry(userId: string, id: number): Promise<FoodRow | null> {
  await initDb();
  const sel = await db.execute({
    sql: "SELECT id,description,grams,kcal,protein,fat,carbs,created_at FROM food_entries WHERE id=? AND user_id=?",
    args: [id, userId]
  });
  if (!sel.rows.length) return null;
  await db.execute({ sql: "DELETE FROM food_entries WHERE id=? AND user_id=?", args: [id, userId] });
  return toFood(sel.rows[0]);
}

// ---------- pending food clarification requests ----------

export type PendingFoodOption = { name: string; weight_g: number; kcal: number; p: number; f: number; c: number };
export type PendingFoodRequest = { id: number; user_id: string; date: string; clarification_text: string; options: PendingFoodOption[] };

/** Stores a pending (not yet confirmed) food request so it survives stateless webhook invocations. */
export async function savePendingFoodRequest(uid: string, req: { date: string; clarification_text: string; options: PendingFoodOption[] }): Promise<number> {
  await initDb();
  await db.execute({
    sql: "INSERT INTO pending_food_requests(user_id,date,clarification_text,options_json,created_at) VALUES(?,?,?,?,?)",
    args: [uid, req.date, req.clarification_text, JSON.stringify(req.options), new Date().toISOString()]
  });
  const r = await db.execute({ sql: "SELECT MAX(id) AS id FROM pending_food_requests" });
  return r.rows.length ? Number((r.rows[0] as any).id) : 0;
}

export async function getPendingFoodRequest(id: number): Promise<PendingFoodRequest | null> {
  await initDb();
  const r = await db.execute({
    sql: "SELECT id,user_id,date,clarification_text,options_json FROM pending_food_requests WHERE id=?",
    args: [id]
  });
  if (!r.rows.length) return null;
  const x: any = r.rows[0];
  let options: PendingFoodOption[] = [];
  try {
    const parsed = JSON.parse(String(x.options_json ?? "[]"));
    if (Array.isArray(parsed)) options = parsed;
  } catch { /* ignore */ }
  return { id: Number(x.id), user_id: String(x.user_id), date: String(x.date), clarification_text: String(x.clarification_text ?? ""), options };
}

export async function deletePendingFoodRequest(id: number) {
  await initDb();
  await db.execute({ sql: "DELETE FROM pending_food_requests WHERE id=?", args: [id] });
}

export type StoredPlan = { planText: string; schedule: WorkoutPlan | null; updatedAt: string };

export async function getWorkoutPlan(userId: string): Promise<StoredPlan | null> {
  await initDb();
  const r = await db.execute({ sql: "SELECT plan_text,schedule_json,updated_at FROM workout_plans WHERE user_id=?", args: [userId] });
  if (!r.rows.length) return null;
  const x: any = r.rows[0];
  let schedule: WorkoutPlan | null = null;
  try { schedule = x.schedule_json ? JSON.parse(String(x.schedule_json)) : null; } catch { schedule = null; }
  return { planText: String(x.plan_text), schedule, updatedAt: String(x.updated_at) };
}

export async function saveWorkoutPlan(userId: string, planText: string, schedule: WorkoutPlan | null) {
  await initDb();
  await db.execute({
    sql: "INSERT INTO workout_plans(user_id,plan_text,schedule_json,updated_at) VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET plan_text=excluded.plan_text,schedule_json=excluded.schedule_json,updated_at=excluded.updated_at",
    args: [userId, planText, schedule ? JSON.stringify(schedule) : null, new Date().toISOString()]
  });
}

// ---------- dialogue memory ----------

export type ChatRole = "user" | "assistant";
export type ChatMessage = { role: ChatRole; content: string };

const CHAT_KEEP = 40;

/** Append messages in order and keep only the newest CHAT_KEEP rows per user. */
export async function addChatMessages(userId: string, messages: ChatMessage[]) {
  if (!messages.length) return;
  await initDb();
  const ts = new Date().toISOString();
  await db.batch([
    ...messages.map(m => ({
      sql: "INSERT INTO chat_messages(user_id,role,content,created_at) VALUES(?,?,?,?)",
      args: [userId, m.role, m.content.slice(0, 2000), ts]
    })),
    {
      sql: "DELETE FROM chat_messages WHERE user_id=? AND id NOT IN (SELECT id FROM chat_messages WHERE user_id=? ORDER BY id DESC LIMIT ?)",
      args: [userId, userId, CHAT_KEEP]
    }
  ], "write");
}

/** Last `limit` messages, oldest first. */
export async function getRecentChat(userId: string, limit = 6): Promise<ChatMessage[]> {
  await initDb();
  const r = await db.execute({
    sql: "SELECT role,content FROM chat_messages WHERE user_id=? ORDER BY id DESC LIMIT ?",
    args: [userId, limit]
  });
  return r.rows.map((x: any) => ({ role: x.role === "assistant" ? "assistant" : "user", content: String(x.content) } as ChatMessage)).reverse();
}

// ---------- profile cabinet ----------

export type ProfileStats = {
  firstWeight: { kg: number; at: string } | null;
  lastWeight: { kg: number; at: string } | null;
  weighIns: number;
  foodEntries: number;
  analyses: number;
};

export async function getProfileStats(userId: string): Promise<ProfileStats> {
  await initDb();
  const [w, first, last, f, a] = await db.batch([
    { sql: "SELECT COUNT(*) n FROM weigh_ins WHERE user_id=?", args: [userId] },
    { sql: "SELECT weight_kg,created_at FROM weigh_ins WHERE user_id=? ORDER BY id ASC LIMIT 1", args: [userId] },
    { sql: "SELECT weight_kg,created_at FROM weigh_ins WHERE user_id=? ORDER BY id DESC LIMIT 1", args: [userId] },
    { sql: "SELECT COUNT(*) n FROM food_entries WHERE user_id=?", args: [userId] },
    { sql: "SELECT COUNT(*) n FROM analyses WHERE user_id=?", args: [userId] }
  ], "read");
  const point = (r: typeof first) => r.rows.length ? { kg: Number((r.rows[0] as any).weight_kg), at: String((r.rows[0] as any).created_at) } : null;
  return {
    weighIns: Number((w.rows[0] as any).n),
    firstWeight: point(first),
    lastWeight: point(last),
    foodEntries: Number((f.rows[0] as any).n),
    analyses: Number((a.rows[0] as any).n)
  };
}

export async function getRecentAnalyses(userId: string, limit = 3): Promise<{ summary: string; createdAt: string }[]> {
  await initDb();
  const r = await db.execute({ sql: "SELECT summary,created_at FROM analyses WHERE user_id=? ORDER BY id DESC LIMIT ?", args: [userId, limit] });
  return r.rows.map((x: any) => ({ summary: String(x.summary), createdAt: String(x.created_at) }));
}

// ---------- workout logs ----------

export type WorkoutLogRow = SetLog & { tonnage: number; createdAt: string };

const toLog = (x: any): WorkoutLogRow => ({
  exercise: String(x.exercise), weightKg: Number(x.weight_kg),
  reps: String(x.reps_text).split(",").map(Number).filter(n => Number.isFinite(n) && n > 0),
  tonnage: Number(x.tonnage), createdAt: String(x.created_at)
});

/** Previous entry for the same exercise (exercise is the normalised key). */
export async function getLastWorkoutLog(userId: string, exercise: string): Promise<WorkoutLogRow | null> {
  await initDb();
  const r = await db.execute({
    sql: "SELECT exercise,weight_kg,reps_text,tonnage,created_at FROM workout_logs WHERE user_id=? AND exercise=? ORDER BY id DESC LIMIT 1",
    args: [userId, exercise]
  });
  return r.rows.length ? toLog(r.rows[0]) : null;
}

export async function addWorkoutLog(userId: string, log: SetLog, tonnage: number) {
  await initDb();
  await db.execute({
    sql: "INSERT INTO workout_logs(user_id,exercise,weight_kg,reps_text,tonnage,created_at) VALUES(?,?,?,?,?,?)",
    args: [userId, log.exercise, log.weightKg, log.reps.join(","), tonnage, new Date().toISOString()]
  });
}

export async function getRecentWorkoutLogs(userId: string, limit = 12): Promise<WorkoutLogRow[]> {
  await initDb();
  const r = await db.execute({
    sql: "SELECT exercise,weight_kg,reps_text,tonnage,created_at FROM workout_logs WHERE user_id=? ORDER BY id DESC LIMIT ?",
    args: [userId, limit]
  });
  return r.rows.map(toLog);
}

// ---------- check-ins ----------

export async function addCheckin(userId: string, c: { sleep: number; energy: number; soreness: number; notes: string }) {
  await initDb();
  await db.execute({
    sql: "INSERT INTO checkins(user_id,sleep_score,energy_score,soreness_score,notes,created_at) VALUES(?,?,?,?,?,?)",
    args: [userId, c.sleep, c.energy, c.soreness, c.notes || null, new Date().toISOString()]
  });
}

// ---------- body metrics / weekly check-in ----------

export type BodyMetric = { id?: number; weightKg: number; waistCm: number | null; createdAt: string };

export async function addBodyMetric(userId: string, m: { weightKg: number; waistCm: number | null }) {
  await initDb();
  await db.execute({
    sql: "INSERT INTO body_metrics(user_id,weight_kg,waist_cm,created_at) VALUES(?,?,?,?)",
    args: [userId, m.weightKg, m.waistCm, new Date().toISOString()]
  });
  // Keep legacy weigh_ins/profile weight in sync for existing screens/logic.
  await db.execute({ sql: "INSERT INTO weigh_ins(user_id,weight_kg,created_at) VALUES(?,?,?)", args: [userId, m.weightKg, new Date().toISOString()] });
  await db.execute({ sql: "UPDATE profiles SET weight_kg=?,updated_at=? WHERE user_id=?", args: [m.weightKg, new Date().toISOString(), userId] });
}

export async function getLatestBodyMetric(userId: string): Promise<BodyMetric | null> {
  await initDb();
  const r = await db.execute({ sql: "SELECT id,weight_kg,waist_cm,created_at FROM body_metrics WHERE user_id=? ORDER BY id DESC LIMIT 1", args: [userId] });
  if (!r.rows.length) return null;
  const x: any = r.rows[0];
  return { id: Number(x.id), weightKg: Number(x.weight_kg), waistCm: x.waist_cm == null ? null : Number(x.waist_cm), createdAt: String(x.created_at) };
}

export async function getBodyMetricWeekAgo(userId: string, beforeIso: string): Promise<BodyMetric | null> {
  await initDb();
  const weekAgo = new Date(new Date(beforeIso).getTime() - 7 * 86400000).toISOString();
  const r = await db.execute({
    sql: "SELECT id,weight_kg,waist_cm,created_at FROM body_metrics WHERE user_id=? AND created_at<=? ORDER BY id DESC LIMIT 1",
    args: [userId, weekAgo]
  });
  if (!r.rows.length) {
    // fallback: previous metric at all
    const r2 = await db.execute({ sql: "SELECT id,weight_kg,waist_cm,created_at FROM body_metrics WHERE user_id=? AND created_at<? ORDER BY id DESC LIMIT 1", args: [userId, beforeIso] });
    if (!r2.rows.length) return null;
    const x: any = r2.rows[0];
    return { id: Number(x.id), weightKg: Number(x.weight_kg), waistCm: x.waist_cm == null ? null : Number(x.waist_cm), createdAt: String(x.created_at) };
  }
  const x: any = r.rows[0];
  return { id: Number(x.id), weightKg: Number(x.weight_kg), waistCm: x.waist_cm == null ? null : Number(x.waist_cm), createdAt: String(x.created_at) };
}

export async function getRecentBodyMetrics(userId: string, limit = 8): Promise<BodyMetric[]> {
  await initDb();
  const r = await db.execute({ sql: "SELECT id,weight_kg,waist_cm,created_at FROM body_metrics WHERE user_id=? ORDER BY id DESC LIMIT ?", args: [userId, limit] });
  return r.rows.map((x: any) => ({ id: Number(x.id), weightKg: Number(x.weight_kg), waistCm: x.waist_cm == null ? null : Number(x.waist_cm), createdAt: String(x.created_at) }));
}

export type WeeklyNutritionAvg = { days: number; avgKcal: number; avgProtein: number; avgFat: number; avgCarbs: number };

export async function getWeeklyNutritionAvg(userId: string, endDate: string, offsetMin: number): Promise<WeeklyNutritionAvg> {
  await initDb();
  const startDate = ((): string => {
    const [y, m, d] = endDate.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d - 6)).toISOString().slice(0, 10);
  })();
  const rows = await getFoodEntriesRange(userId, startDate, endDate, offsetMin);
  const byDay = new Map<string, { kcal: number; protein: number; fat: number; carbs: number }>();
  for (const it of rows) {
    const day = String(it.created_at ?? "").slice(0, 10) ? new Date(it.created_at!).toISOString().slice(0, 10) : endDate; // fallback
    // local day grouping is approximate here; use created_at date key in UTC-less form via offset logic not available here.
    // better group by local day string computed by caller; but keep simple: group by yyyy-mm-dd of created_at adjusted by offset
    const dt = new Date(it.created_at!);
    const local = new Date(dt.getTime() + offsetMin * 60000).toISOString().slice(0, 10);
    const prev = byDay.get(local) ?? { kcal: 0, protein: 0, fat: 0, carbs: 0 };
    prev.kcal += Number(it.kcal); prev.protein += Number(it.protein); prev.fat += Number(it.fat); prev.carbs += Number(it.carbs);
    byDay.set(local, prev);
  }
  const days = [...byDay.values()];
  const n = Math.max(1, days.length);
  const sum = (k: "kcal" | "protein" | "fat" | "carbs") => days.reduce((a, x) => a + x[k], 0);
  return { days: days.length, avgKcal: sum("kcal") / n, avgProtein: sum("protein") / n, avgFat: sum("fat") / n, avgCarbs: sum("carbs") / n };
}

export async function updateProfileTargets(userId: string, targets: { kcal: number; protein: number; fat: number; carbs: number }) {
  await initDb();
  await db.execute({
    sql: "UPDATE profiles SET target_kcal=?,target_protein=?,target_fat=?,target_carbs=?,updated_at=? WHERE user_id=?",
    args: [targets.kcal, targets.protein, targets.fat, targets.carbs, new Date().toISOString(), userId]
  });
}


// ---------- saved plans ----------

export type SavedPlanType = "train" | "food";
export type SavedPlan = { id: number; type: SavedPlanType; content: string; createdAt: string };

export async function savePlan(userId: string, type: SavedPlanType, content: string) {
  await initDb();
  await db.execute({
    sql: "INSERT INTO saved_plans(user_id,type,content,created_at) VALUES(?,?,?,?)",
    args: [userId, type, content, new Date().toISOString()]
  });
}

export async function getLatestPlan(userId: string, type: SavedPlanType): Promise<SavedPlan | null> {
  await initDb();
  const r = await db.execute({
    sql: "SELECT id,type,content,created_at FROM saved_plans WHERE user_id=? AND type=? ORDER BY id DESC LIMIT 1",
    args: [userId, type]
  });
  if (!r.rows.length) return null;
  const x: any = r.rows[0];
  return { id: Number(x.id), type: (String(x.type) as SavedPlanType), content: String(x.content), createdAt: String(x.created_at) };
}

// ---------- food delete by name ----------

export async function deleteFoodEntryByNameToday(userId: string, query: string, date: string, offsetMin: number): Promise<FoodRow | null> {
  await initDb();
  const items = await getFoodEntriesByDate(userId, date, offsetMin);
  const q = query.toLowerCase().trim();
  const hit = items.find(i => i.description.toLowerCase().includes(q)) ?? null;
  if (!hit || hit.id == null) return null;
  return deleteFoodEntry(userId, hit.id);
}

export async function getTodayFoodEntries(userId: string, date: string, offsetMin: number): Promise<FoodRow[]> {
  return getFoodEntriesByDate(userId, date, offsetMin);
}

export async function getProfileTargetsOverride(userId: string): Promise<{ kcal: number; protein: number; fat: number; carbs: number } | null> {
  await initDb();
  const r = await db.execute({ sql: "SELECT target_kcal,target_protein,target_fat,target_carbs FROM profiles WHERE user_id=?", args: [userId] });
  if (!r.rows.length) return null;
  const x: any = r.rows[0];
  const kcal = Number(x.target_kcal);
  if (!Number.isFinite(kcal) || kcal <= 0) return null;
  return {
    kcal,
    protein: Number(x.target_protein) || 0,
    fat: Number(x.target_fat) || 0,
    carbs: Number(x.target_carbs) || 0
  };
}


export type ReminderCandidate = {
  userId: string; sex: string; age: number; heightCm: number; weightKg: number; goal: string; activity: string;
  protein: number; entries: number;
};

/** Every profile with today's eaten protein and entry count (today = local day bounds in UTC). */
export async function getProteinForDay(from: string, to: string): Promise<ReminderCandidate[]> {
  await initDb();
  const r = await db.execute({
    sql: `SELECT p.user_id,p.sex,p.age,p.height_cm,p.weight_kg,p.goal,p.activity,
            COALESCE(SUM(f.protein),0) protein, COUNT(f.id) entries
          FROM profiles p LEFT JOIN food_entries f
            ON f.user_id=p.user_id AND f.created_at>=? AND f.created_at<?
          GROUP BY p.user_id`,
    args: [from, to]
  });
  return r.rows.map((x: any) => ({
    userId: String(x.user_id), sex: String(x.sex), age: Number(x.age), heightCm: Number(x.height_cm),
    weightKg: Number(x.weight_kg), goal: String(x.goal), activity: String(x.activity),
    protein: Number(x.protein), entries: Number(x.entries)
  }));
}


export type ProfileCommandInput = {
  name: string;
  age: number | null;
  weightKg: number | null;
  heightCm: number | null;
  programName: string;
  targetKcal: number | null;
  targetProtein: number | null;
  targetFat: number | null;
  targetCarbs: number | null;
  baseWeights: string;
};

export async function upsertProfileCommand(userId: string, p: ProfileCommandInput & { goal?: "cut"|"recomp"|"bulk"|null; sex?: "male"|"female"|null; activity?: "low"|"moderate"|"high"|null }) {
  await initDb();
  const existing = await db.execute({ sql: "SELECT * FROM profiles WHERE user_id=?", args: [userId] });
  const ex: any = existing.rows[0] ?? {};
  const sex = (p.sex ?? (String(ex.sex ?? "male") as any)) as string;
  const age = p.age ?? (ex.age != null ? Number(ex.age) : 25);
  const height = p.heightCm ?? (ex.height_cm != null ? Number(ex.height_cm) : 175);
  const weight = p.weightKg ?? (ex.weight_kg != null ? Number(ex.weight_kg) : 75);
  const goal = (p.goal ?? (String(ex.goal ?? "recomp") as any)) as string;
  const activity = (p.activity ?? (String(ex.activity ?? "moderate") as any)) as string;
  const name = p.name != null && String(p.name).trim() !== "" ? String(p.name) : (ex.name ?? null);
  const programName = p.programName != null && String(p.programName).trim() !== "" ? String(p.programName) : (ex.program_name ?? null);
  const baseWeights = p.baseWeights != null && String(p.baseWeights).trim() !== "" ? String(p.baseWeights) : (ex.base_weights ?? null);
  const targetKcal = p.targetKcal != null ? Number(p.targetKcal) : (ex.target_kcal != null ? Number(ex.target_kcal) : null);
  const targetProtein = p.targetProtein != null ? Number(p.targetProtein) : (ex.target_protein != null ? Number(ex.target_protein) : null);
  const targetFat = p.targetFat != null ? Number(p.targetFat) : (ex.target_fat != null ? Number(ex.target_fat) : null);
  const targetCarbs = p.targetCarbs != null ? Number(p.targetCarbs) : (ex.target_carbs != null ? Number(ex.target_carbs) : null);
  await db.execute({
    sql: `INSERT INTO profiles(user_id,sex,age,height_cm,weight_kg,goal,activity,updated_at,name,program_name,base_weights,target_kcal,target_protein,target_fat,target_carbs)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
          ON CONFLICT(user_id) DO UPDATE SET
            sex=excluded.sex, age=excluded.age, height_cm=excluded.height_cm, weight_kg=excluded.weight_kg,
            goal=excluded.goal, activity=excluded.activity, updated_at=excluded.updated_at,
            name=excluded.name, program_name=excluded.program_name, base_weights=excluded.base_weights,
            target_kcal=excluded.target_kcal,
            target_protein=excluded.target_protein,
            target_fat=excluded.target_fat,
            target_carbs=excluded.target_carbs`,
    args: [userId, sex, age, height, weight, goal, activity, new Date().toISOString(),
      name, programName, baseWeights, targetKcal, targetProtein, targetFat, targetCarbs]
  });
}

export async function getProfileRaw(userId: string): Promise<any | null> {
  await initDb();
  const r = await db.execute({ sql: "SELECT * FROM profiles WHERE user_id=?", args: [userId] });
  return r.rows[0] ?? null;
}


// ---------- pings / reminders ----------

export type PingUser = {
  userId: string;
  pingsEnabled: boolean;
  timezone: string;
  lastProteinPingDate: string | null;
  lastWeightPingDate: string | null;
  lastDayCloseDate: string | null;
  sex: string; age: number; heightCm: number; weightKg: number; goal: string; activity: string;
  targetKcal: number | null; targetProtein: number | null; targetFat: number | null; targetCarbs: number | null;
};

export async function getPingUsers(): Promise<PingUser[]> {
  await initDb();
  const r = await db.execute(`SELECT user_id,pings_enabled,timezone,last_protein_ping_date,last_weight_ping_date,last_day_close_date,
    sex,age,height_cm,weight_kg,goal,activity,target_kcal,target_protein,target_fat,target_carbs FROM profiles`);
  return r.rows.map((x: any) => ({
    userId: String(x.user_id),
    pingsEnabled: Number(x.pings_enabled ?? 1) === 1,
    timezone: String(x.timezone || "Europe/Samara"),
    lastProteinPingDate: x.last_protein_ping_date ? String(x.last_protein_ping_date) : null,
    lastWeightPingDate: x.last_weight_ping_date ? String(x.last_weight_ping_date) : null,
    lastDayCloseDate: x.last_day_close_date ? String(x.last_day_close_date) : null,
    sex: String(x.sex ?? "male"), age: Number(x.age ?? 25), heightCm: Number(x.height_cm ?? 175), weightKg: Number(x.weight_kg ?? 75),
    goal: String(x.goal ?? "recomp"), activity: String(x.activity ?? "moderate"),
    targetKcal: x.target_kcal == null ? null : Number(x.target_kcal),
    targetProtein: x.target_protein == null ? null : Number(x.target_protein),
    targetFat: x.target_fat == null ? null : Number(x.target_fat),
    targetCarbs: x.target_carbs == null ? null : Number(x.target_carbs),
  }));
}

export async function getDayNutritionTotals(userId: string, date: string, offsetMin: number): Promise<{ kcal: number; protein: number; fat: number; carbs: number; entries: number }> {
  const items = await getFoodEntriesByDate(userId, date, offsetMin);
  return {
    kcal: items.reduce((a, x) => a + Number(x.kcal || 0), 0),
    protein: items.reduce((a, x) => a + Number(x.protein || 0), 0),
    fat: items.reduce((a, x) => a + Number(x.fat || 0), 0),
    carbs: items.reduce((a, x) => a + Number(x.carbs || 0), 0),
    entries: items.length,
  };
}

export async function getLastBodyMetricDate(userId: string): Promise<string | null> {
  await initDb();
  const r = await db.execute({ sql: "SELECT created_at FROM body_metrics WHERE user_id=? ORDER BY id DESC LIMIT 1", args: [userId] });
  if (!r.rows.length) return null;
  return String((r.rows[0] as any).created_at);
}

export async function markDayClosed(userId: string, date: string) {
  await initDb();
  await db.execute({ sql: "UPDATE profiles SET last_day_close_date=?, updated_at=? WHERE user_id=?", args: [date, new Date().toISOString(), userId] });
}

export async function markProteinPingSent(userId: string, date: string) {
  await initDb();
  await db.execute({ sql: "UPDATE profiles SET last_protein_ping_date=?, updated_at=? WHERE user_id=?", args: [date, new Date().toISOString(), userId] });
}

export async function markWeightPingSent(userId: string, date: string) {
  await initDb();
  await db.execute({ sql: "UPDATE profiles SET last_weight_ping_date=?, updated_at=? WHERE user_id=?", args: [date, new Date().toISOString(), userId] });
}

export async function setPingsEnabled(userId: string, enabled: boolean) {
  await initDb();
  await db.execute({ sql: "UPDATE profiles SET pings_enabled=?, updated_at=? WHERE user_id=?", args: [enabled ? 1 : 0, new Date().toISOString(), userId] });
}

export async function getPingsStatus(userId: string): Promise<{ enabled: boolean; timezone: string; lastProteinPingDate: string | null; lastWeightPingDate: string | null } | null> {
  await initDb();
  const r = await db.execute({ sql: "SELECT pings_enabled,timezone,last_protein_ping_date,last_weight_ping_date FROM profiles WHERE user_id=?", args: [userId] });
  if (!r.rows.length) return null;
  const x: any = r.rows[0];
  return {
    enabled: Number(x.pings_enabled ?? 1) === 1,
    timezone: String(x.timezone || "Europe/Samara"),
    lastProteinPingDate: x.last_protein_ping_date ? String(x.last_protein_ping_date) : null,
    lastWeightPingDate: x.last_weight_ping_date ? String(x.last_weight_ping_date) : null,
  };
}


// ---------- message cleanup tracking ----------

function parseMsgIds(raw: unknown): number[] {
  try {
    const arr = JSON.parse(String(raw ?? "[]"));
    if (!Array.isArray(arr)) return [];
    return arr.map(x => Number(x)).filter(x => Number.isInteger(x) && x > 0).slice(-30);
  } catch {
    return [];
  }
}

export async function trackMessageId(userId: string, msgId: number) {
  if (!Number.isInteger(msgId) || msgId <= 0) return;
  await initDb();
  const uid = String(userId);
  await db.execute({ sql: "INSERT OR IGNORE INTO user_messages(user_id, message_id, created_at) VALUES(?,?,?)", args: [uid, msgId, new Date().toISOString()] });
}

export async function getRecentMessageIds(userId: string): Promise<number[]> {
  await initDb();
  const r = await db.execute({ sql: "SELECT message_id FROM user_messages WHERE user_id=? ORDER BY id DESC LIMIT 30", args: [String(userId)] });
  return (r.rows as any[]).map(x => Number(x.message_id)).filter(n => Number.isInteger(n) && n > 0).reverse();
}

export async function getAndClearRecentMessageIds(userId: string): Promise<number[]> {
  await initDb();
  const uid = String(userId);
  const ids = await getRecentMessageIds(uid);
  if (ids.length) {
    await db.execute({ sql: "DELETE FROM user_messages WHERE user_id=?", args: [uid] });
  }
  return ids;
}

export async function setLastScreenMessageId(userId: string, msgId: number | null) {
  await initDb();
  await db.execute({ sql: "UPDATE profiles SET last_screen_msg_id=?, updated_at=? WHERE user_id=?", args: [msgId, new Date().toISOString(), userId] });
}

export async function trackAndSetLastScreenMessageId(userId: string, messageId: number) {
  await initDb();
  await db.batch([
    {
      sql: `INSERT INTO ui_state(user_id, last_screen_message_id, updated_at)
            VALUES(?,?,?)
            ON CONFLICT(user_id) DO UPDATE SET last_screen_message_id=excluded.last_screen_message_id, updated_at=excluded.updated_at`,
      args: [userId, messageId, new Date().toISOString()]
    },
    {
      sql: `INSERT OR IGNORE INTO user_messages(user_id, message_id, created_at) VALUES(?,?,?)`,
      args: [userId, messageId, new Date().toISOString()]
    }
  ]);
}

export async function getLastScreenMessageId(userId: string): Promise<number | null> {
  await initDb();
  const r = await db.execute({ sql: "SELECT last_screen_msg_id FROM profiles WHERE user_id=?", args: [userId] });
  if (!r.rows.length) return null;
  const v = (r.rows[0] as any).last_screen_msg_id;
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
}


// ---------- onboarding ----------

export type OnboardingDraft = {
  goal?: "cut" | "maintain" | "recomp" | "bulk";
  sex?: "male" | "female";
  activity?: "low" | "medium" | "high";
  age?: number;
  heightCm?: number;
  weightKg?: number;
  timezone?: string;
};

export async function getOnboardingState(userId: string): Promise<{ step: string | null; draft: OnboardingDraft }> {
  await initDb();
  const r = await db.execute({ sql: "SELECT onboarding_step, onboarding_draft FROM profiles WHERE user_id=?", args: [userId] });
  if (!r.rows.length) return { step: null, draft: {} };
  const x: any = r.rows[0];
  let draft: OnboardingDraft = {};
  try { draft = JSON.parse(String(x.onboarding_draft ?? "{}")) || {}; } catch { draft = {}; }
  return { step: x.onboarding_step ? String(x.onboarding_step) : null, draft };
}

export async function setOnboardingState(userId: string, step: string | null, draft: OnboardingDraft) {
  await initDb();
  await db.execute({ sql: "UPDATE profiles SET onboarding_step=?, onboarding_draft=?, updated_at=? WHERE user_id=?", args: [step, JSON.stringify(draft ?? {}), new Date().toISOString(), userId] });
}

export async function ensureOnboardingProfile(userId: string) {
  await initDb();
  const nowIso = new Date().toISOString();
  await db.execute({
    sql: `INSERT INTO profiles(user_id,sex,age,height_cm,weight_kg,goal,activity,updated_at,name,onboarding_step,onboarding_draft)
          VALUES(?,?,?,?,?,?,?,?,?,?,?)
          ON CONFLICT(user_id) DO NOTHING`,
    args: [userId, "male", 25, 170, 70, "recomp", "moderate", nowIso, null, "goal", "{}"]
  });
  // If a stub row existed (e.g. from attribution), initialize onboarding state but keep it not-ready.
  await db.execute({
    sql: `UPDATE profiles
          SET onboarding_step=COALESCE(onboarding_step,'goal'),
              onboarding_draft=COALESCE(onboarding_draft,'{}'),
              updated_at=?
          WHERE user_id=? AND (onboarding_step IS NULL AND onboarding_draft IS NULL) AND (age IS NULL OR age=0 OR weight_kg IS NULL OR weight_kg=0)`,
    args: [nowIso, userId]
  });
}

export async function completeOnboarding(userId: string, data: { name?: string | null; sex: "male"|"female"; age: number; heightCm: number; weightKg: number; goal: "cut"|"maintain"|"recomp"|"bulk"; activity: "low"|"medium"|"high"; timezone: string; targets: { kcal:number; protein:number; fat:number; carbs:number } }) {
  await initDb();
  const activityMap = { low: "low", medium: "moderate", high: "high" } as const;
  const uid = String(userId);
  const name = data.name ? String(data.name) : null;
  const sex = String(data.sex);
  const age = Math.round(Number(data.age));
  const heightCm = Math.round(Number(data.heightCm));
  const weightKg = Number(data.weightKg);
  const goal = String(data.goal);
  const activity = String(data.activity);
  const activityDb = activityMap[data.activity] ?? "moderate";
  const timezone = String(data.timezone || "Europe/Samara");
  const kcal = Math.round(Number(data.targets.kcal));
  const protein = Math.round(Number(data.targets.protein));
  const fat = Math.round(Number(data.targets.fat));
  const carbs = Math.round(Number(data.targets.carbs));
  await db.execute({
    sql: `INSERT INTO profiles(user_id,sex,age,height_cm,weight_kg,goal,activity,updated_at,name,target_kcal,target_protein,target_fat,target_carbs,timezone,activity_level,onboarding_step,onboarding_draft)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
          ON CONFLICT(user_id) DO UPDATE SET
            sex=excluded.sex, age=excluded.age, height_cm=excluded.height_cm, weight_kg=excluded.weight_kg,
            goal=excluded.goal, activity=excluded.activity, updated_at=excluded.updated_at, name=COALESCE(excluded.name, profiles.name),
            target_kcal=excluded.target_kcal, target_protein=excluded.target_protein, target_fat=excluded.target_fat, target_carbs=excluded.target_carbs,
            timezone=excluded.timezone, activity_level=excluded.activity_level, onboarding_step=NULL, onboarding_draft=NULL`,
    args: [uid, sex, age, heightCm, weightKg, goal, activityDb, new Date().toISOString(), name,
      kcal, protein, fat, carbs, timezone, activity, null, null]
  });
  // trial is activated after device verification (or immediately for admin in bot flow)
}

export async function setUserTimezone(userId: string, timezone: string) {
  await initDb();
  await db.execute({ sql: "UPDATE profiles SET timezone=?, updated_at=? WHERE user_id=?", args: [timezone, new Date().toISOString(), userId] });
}


export async function getStuckOnboardingUsers(minAgeMinutes = 60, adminUserId?: string | number): Promise<Array<{ userId: string; onboardingStep: string | null }>> {
  await initDb();
  const minIso = new Date(Date.now() - minAgeMinutes * 60 * 1000).toISOString();
  const maxIso = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
  const r = await db.execute({
    sql: `SELECT user_id, onboarding_step
          FROM profiles
          WHERE COALESCE(onboarding_nudge_sent, 0) = 0
            AND (
              (onboarding_step IS NOT NULL AND onboarding_step != 'done')
              OR ((trial_until IS NULL AND subscription_until IS NULL) AND (target_kcal IS NULL OR target_kcal = 0))
            )
            AND updated_at <= ?
            AND updated_at >= ?
            AND (? IS NULL OR user_id != ?)`,
    args: [minIso, maxIso, adminUserId == null ? null : String(adminUserId), adminUserId == null ? null : String(adminUserId)]
  });
  return (r.rows as any[]).map((x: any) => ({ userId: String(x.user_id), onboardingStep: x.onboarding_step ? String(x.onboarding_step) : null }));
}

export async function markOnboardingNudgeSent(userId: string): Promise<void> {
  await initDb();
  await db.execute({ sql: "UPDATE profiles SET onboarding_nudge_sent=1, updated_at=? WHERE user_id=?", args: [new Date().toISOString(), String(userId)] });
}

export async function clearOnboarding(userId: string) {
  await initDb();
  // if this is an unfinished onboarding dummy profile (no targets, no name) remove it
  const r = await db.execute({ sql: "SELECT target_kcal,name,program_name,base_weights FROM profiles WHERE user_id=?", args: [userId] });
  const x: any = r.rows[0];
  const hasRealData = !!(x && (Number(x.target_kcal) > 0 || String(x.name || '').trim() || String(x.program_name || '').trim() || String(x.base_weights || '').trim()));
  if (x && !hasRealData) {
    await db.execute({ sql: "DELETE FROM profiles WHERE user_id=?", args: [userId] });
    return;
  }
  await db.execute({ sql: "UPDATE profiles SET onboarding_step=NULL, onboarding_draft=NULL, updated_at=? WHERE user_id=?", args: [new Date().toISOString(), userId] });
}


// ---------- billing ----------

export type BillingStatus = {
  isAdmin: boolean;
  hasSubscription: boolean;
  subscriptionUntil: string | null;
  trialUntil: string | null;
  trialUsed: number;
  trialLimit: number;
  dailyAiDate: string | null;
  dailyAiCount: number;
  dailyAiLimit: number;
};

export function getUserDateKey(profile?: { timezone?: string | null } | null, now = new Date()): string {
  const tz = String((profile as any)?.timezone || "Europe/Samara").trim() || "Europe/Samara";
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  } catch {
    try {
      return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Samara", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
    } catch {
      return now.toISOString().slice(0, 10);
    }
  }
}

function isoPlusDays(days: number, from = new Date()): string {
  return new Date(from.getTime() + days * 86400000).toISOString();
}

export async function activateTrial(userId: string) {
  await initDb();
  const uid = String(userId);
  const r = await db.execute({ sql: "SELECT trial_until, trial_used FROM profiles WHERE user_id=?", args: [uid] });
  if (!r.rows.length) return;
  const x: any = r.rows[0];
  // if trial was ever activated (trial_until set) do not reset
  if (x.trial_until) return;
  await db.execute({ sql: "UPDATE profiles SET trial_until=?, updated_at=? WHERE user_id=?", args: [isoPlusDays(3), new Date().toISOString(), uid] });
}


export async function getCoachDailyUsage(userId: string, dateKey: string): Promise<{ used: number; limit: number; remaining: number; isLimited: boolean }> {
  await initDb();
  const uid = String(userId);
  const day = String(dateKey || "").slice(0, 10);
  const r = await db.execute({ sql: "SELECT coach_daily_date, coach_daily_used FROM profiles WHERE user_id=?", args: [uid] });
  const x: any = r.rows[0] ?? {};
  const used = String(x.coach_daily_date ?? "") === day ? Number(x.coach_daily_used ?? 0) : 0;
  const limit = 2;
  const remaining = Math.max(0, limit - used);
  return { used, limit, remaining, isLimited: used >= limit };
}

export async function incrementCoachDailyUsage(userId: string, dateKey: string): Promise<{ used: number; limit: number; remaining: number }> {
  await initDb();
  const uid = String(userId);
  const day = String(dateKey || "").slice(0, 10);
  const nowIso = new Date().toISOString();
  const r = await db.execute({ sql: "SELECT coach_daily_date, coach_daily_used FROM profiles WHERE user_id=?", args: [uid] });
  if (!r.rows.length) return { used: 0, limit: 2, remaining: 2 };
  const x: any = r.rows[0];
  const used = String(x.coach_daily_date ?? "") === day ? Number(x.coach_daily_used ?? 0) : 0;
  const next = used + 1;
  await db.execute({ sql: "UPDATE profiles SET coach_daily_date=?, coach_daily_used=?, updated_at=? WHERE user_id=?", args: [day, next, nowIso, uid] });
  const limit = 2;
  return { used: next, limit, remaining: Math.max(0, limit - next) };
}

export async function getBillingStatus(userId: string, adminUserId: number | string): Promise<BillingStatus> {
  await initDb();
  const r = await db.execute({ sql: "SELECT trial_until,trial_used,subscription_until,daily_ai_date,daily_ai_count FROM profiles WHERE user_id=?", args: [userId] });
  const x: any = r.rows[0] ?? {};
  return {
    isAdmin: String(userId) === String(adminUserId),
    hasSubscription: !!x.subscription_until && Date.parse(String(x.subscription_until)) > Date.now(),
    subscriptionUntil: x.subscription_until ? String(x.subscription_until) : null,
    trialUntil: x.trial_until ? String(x.trial_until) : null,
    trialUsed: Number(x.trial_used ?? 0),
    trialLimit: 15,
    dailyAiDate: x.daily_ai_date ? String(x.daily_ai_date) : null,
    dailyAiCount: Number(x.daily_ai_count ?? 0),
    dailyAiLimit: 30,
  };
}

export async function checkAndConsumeAiQuota(userId: string, adminUserId: number | string): Promise<{ allowed: boolean; status: "admin"|"subscription"|"trial"|"denied"; reason?: string; remaining?: number }> {
  await initDb();
  if (String(userId) === String(adminUserId)) return { allowed: true, status: "admin" };

  const r = await db.execute({ sql: "SELECT trial_until,trial_used,subscription_until,daily_ai_date,daily_ai_count FROM profiles WHERE user_id=?", args: [userId] });
  if (!r.rows.length) return { allowed: false, status: "denied", reason: "no_profile" };
  const x: any = r.rows[0];
  const now = new Date();
  const nowIso = now.toISOString();
  const today = nowIso.slice(0, 10);

  const subUntil = x.subscription_until ? Date.parse(String(x.subscription_until)) : 0;
  if (subUntil > now.getTime()) {
    const day = String(x.daily_ai_date ?? "");
    const count = day === today ? Number(x.daily_ai_count ?? 0) : 0;
    if (count >= 30) return { allowed: false, status: "denied", reason: "daily_limit" };
    await db.execute({ sql: "UPDATE profiles SET daily_ai_date=?, daily_ai_count=?, updated_at=? WHERE user_id=?", args: [today, count + 1, nowIso, userId] });
    return { allowed: true, status: "subscription", remaining: 30 - (count + 1) };
  }

  const trialUntil = x.trial_until ? Date.parse(String(x.trial_until)) : 0;
  const trialUsed = Number(x.trial_used ?? 0);
  if (trialUntil > now.getTime() && trialUsed < 15) {
    await db.execute({ sql: "UPDATE profiles SET trial_used=?, updated_at=? WHERE user_id=?", args: [trialUsed + 1, nowIso, userId] });
    return { allowed: true, status: "trial", remaining: 15 - (trialUsed + 1) };
  }

  return { allowed: false, status: "denied", reason: trialUntil > 0 ? "trial_exhausted" : "trial_required" };
}


export async function hasPaymentPayload(payload: string): Promise<boolean> {
  await initDb();
  const p = String(payload || "").trim();
  if (!p) return false;
  const r = await db.execute({ sql: "SELECT id FROM payments WHERE payload = ? LIMIT 1", args: [p] });
  return r.rows.length > 0;
}
export async function extendSubscription(userId: string, days: number, paymentInfo: { provider: "stars"|"yookassa"|"manual"; amount?: number; currency?: string; payload?: string }) {
  await initDb();
  const r = await db.execute({ sql: "SELECT subscription_until FROM profiles WHERE user_id=?", args: [userId] });
  if (!r.rows.length) throw new Error("Profile not found");
  const x: any = r.rows[0];
  const now = new Date();
  const cur = x.subscription_until ? Date.parse(String(x.subscription_until)) : 0;
  const base = cur > now.getTime() ? new Date(cur) : now;
  const until = isoPlusDays(days, base);
  await db.execute({ sql: "UPDATE profiles SET subscription_until=?, updated_at=? WHERE user_id=?", args: [until, now.toISOString(), userId] });
  await db.execute({
    sql: "INSERT INTO payments(user_id,provider,amount,currency,days,payload,created_at) VALUES(?,?,?,?,?,?,?)",
    args: [userId, paymentInfo.provider, paymentInfo.amount ?? null, paymentInfo.currency ?? null, days, paymentInfo.payload ?? null, now.toISOString()]
  });
  return { subscriptionUntil: until };
}

export async function getMediaCacheFileId(cacheKey: string): Promise<string | null> {
  await initDb();
  const r = await db.execute({ sql: "SELECT file_id FROM media_cache WHERE cache_key=?", args: [cacheKey] });
  if (!r.rows.length) return null;
  const v = (r.rows[0] as any).file_id;
  return typeof v === "string" && v ? v : null;
}

export async function setMediaCacheFileId(cacheKey: string, fileId: string): Promise<void> {
  await initDb();
  await db.execute({
    sql: `INSERT INTO media_cache(cache_key,file_id,updated_at) VALUES(?,?,?)
          ON CONFLICT(cache_key) DO UPDATE SET file_id=excluded.file_id, updated_at=excluded.updated_at`,
    args: [cacheKey, fileId, new Date().toISOString()]
  });
}

let customEmojiMapCache: Record<string, string> | null = null;
const CUSTOM_EMOJI_MAP_KEY = "custom_emoji_map";
const _require = createRequire(import.meta.url);

function readBundledEmojiMap(): Record<string, string> {
  try {
    const m = _require("./emoji-ids.json");
    return (m && typeof m === "object") ? (m as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export async function getCustomEmojiMap(): Promise<Record<string, string>> {
  if (customEmojiMapCache) return customEmojiMapCache;
  await initDb();
  try {
    const r = await db.execute({ sql: "SELECT file_id FROM media_cache WHERE cache_key=? LIMIT 1", args: [CUSTOM_EMOJI_MAP_KEY] });
    const raw = r.rows.length ? (r.rows[0] as any).file_id : null;
    if (raw && typeof raw === "string") {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        customEmojiMapCache = { ...readBundledEmojiMap(), ...(parsed as Record<string, string>) };
        return customEmojiMapCache;
      }
    }
  } catch {
    // fall through to bundled map
  }
  customEmojiMapCache = readBundledEmojiMap();
  return customEmojiMapCache;
}

export async function saveCustomEmojiMap(map: Record<string, string>): Promise<void> {
  await initDb();
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(map || {})) {
    if (typeof k === "string" && typeof v === "string" && v.trim()) clean[k] = v.trim();
  }
  await db.execute({
    sql: `INSERT INTO media_cache(cache_key,file_id,updated_at) VALUES(?,?,?)
          ON CONFLICT(cache_key) DO UPDATE SET file_id=excluded.file_id, updated_at=excluded.updated_at`,
    args: [CUSTOM_EMOJI_MAP_KEY, JSON.stringify(clean), new Date().toISOString()],
  });
  customEmojiMapCache = { ...readBundledEmojiMap(), ...clean };
}

export function setCustomEmojiMapCache(map: Record<string, string>) {
  customEmojiMapCache = { ...readBundledEmojiMap(), ...(map || {}) };
}


export async function saveUserAttribution(userId: string, payloadRaw?: string | null): Promise<{ refSource: string | null; referredBy: string | null; bonusGranted: boolean; inviterUserId: string | null }> {
  await initDb();
  const uid = String(userId);
  const payload = String(payloadRaw || "").trim();
  const refSource = payload || null;
  const refMatch = payload.match(/^ref_(\d+)$/i);
  const inviterId = refMatch?.[1] ? String(refMatch[1]) : null;
  const nowIso = new Date().toISOString();

  // ensure profile row exists so attribution is not lost (stub, not ready)
  await db.execute({
    sql: `INSERT INTO profiles(user_id,sex,age,height_cm,weight_kg,goal,activity,updated_at,name,onboarding_step,onboarding_draft)
          VALUES(?,?,?,?,?,?,?,?,?,?,?)
          ON CONFLICT(user_id) DO NOTHING`,
    args: [uid, "male", 0, 0, 0, "recomp", "moderate", nowIso, null, null, null]
  });

  const r = await db.execute({ sql: "SELECT ref_source, referred_by FROM profiles WHERE user_id=?", args: [uid] });
  const row: any = r.rows[0] ?? {};
  const existingSource = row.ref_source ? String(row.ref_source) : null;
  const existingReferredBy = row.referred_by ? String(row.referred_by) : null;

  // save source only on first touch
  if (!existingSource && refSource) {
    await db.execute({ sql: "UPDATE profiles SET ref_source=?, updated_at=? WHERE user_id=?", args: [refSource, nowIso, uid] });
  }

  // store inviter for later qualification (bonus is granted only after verified unique device bind)
  if (inviterId && inviterId !== uid && !existingReferredBy) {
    const inv = await db.execute({ sql: "SELECT user_id FROM profiles WHERE user_id=?", args: [inviterId] });
    if (inv.rows.length) {
      await db.execute({ sql: "UPDATE profiles SET referred_by=?, updated_at=? WHERE user_id=? AND referred_by IS NULL", args: [inviterId, nowIso, uid] });
    }
  }

  const after = await db.execute({ sql: "SELECT ref_source, referred_by FROM profiles WHERE user_id=?", args: [uid] });
  const a: any = after.rows[0] ?? {};
  return {
    refSource: a.ref_source ? String(a.ref_source) : (existingSource ?? refSource),
    referredBy: a.referred_by ? String(a.referred_by) : existingReferredBy,
    bonusGranted: false,
    inviterUserId: inviterId
  };
}

export async function bindDeviceAndCheckTrial(userId: string, deviceHash: string): Promise<{ ok: boolean; isDuplicate: boolean; bonusGranted: boolean; inviterUserId: string | null }> {
  await initDb();
  const uid = String(userId);
  const hash = String(deviceHash || "").trim();
  if (!hash) throw new Error("device hash required");
  const nowIso = new Date().toISOString();

  // ensure profile exists
  await db.execute({
    sql: `INSERT INTO profiles(user_id,sex,age,height_cm,weight_kg,goal,activity,updated_at,name,onboarding_step,onboarding_draft)
          VALUES(?,?,?,?,?,?,?,?,?,?,?)
          ON CONFLICT(user_id) DO NOTHING`,
    args: [uid, "male", 0, 0, 0, "recomp", "moderate", nowIso, null, null, null]
  });

  const existing = await db.execute({ sql: "SELECT device_hash, first_user_id, linked_user_ids, trial_claimed FROM device_bindings WHERE device_hash=?", args: [hash] });

  if (!existing.rows.length) {
    await db.execute({
      sql: `INSERT INTO device_bindings(device_hash, first_user_id, linked_user_ids, trial_claimed, created_at) VALUES(?,?,?,?,?)`,
      args: [hash, uid, JSON.stringify([uid]), 1, nowIso]
    });
    await db.execute({ sql: "UPDATE profiles SET device_hash=?, device_verified=1, updated_at=? WHERE user_id=?", args: [hash, nowIso, uid] });
    await activateTrial(uid);

    // referral bonus is granted only after verified unique device bind
    let bonusGranted = false;
    let inviterUserId: string | null = null;
    const p = await db.execute({ sql: "SELECT referred_by, referral_bonus_given, referral_qualified FROM profiles WHERE user_id=?", args: [uid] });
    const pr: any = p.rows[0] ?? {};
    inviterUserId = pr.referred_by ? String(pr.referred_by) : null;
    const bonusGiven = Number(pr.referral_bonus_given ?? 0) === 1;
    if (inviterUserId && inviterUserId !== uid && !bonusGiven) {
      const inv = await db.execute({ sql: "SELECT user_id FROM profiles WHERE user_id=?", args: [inviterUserId] });
      if (inv.rows.length) {
        await db.execute({ sql: "UPDATE profiles SET referral_bonus_given=1, referral_qualified=1, updated_at=? WHERE user_id=?", args: [nowIso, uid] });
        await extendSubscription(uid, 5, { provider: "manual", amount: 0, currency: "REF", payload: `ref_bonus:new:${inviterUserId}` });
        await extendSubscription(inviterUserId, 5, { provider: "manual", amount: 0, currency: "REF", payload: `ref_bonus:inviter:${uid}` });
        bonusGranted = true;
      }
    } else if (inviterUserId && bonusGiven) {
      await db.execute({ sql: "UPDATE profiles SET referral_qualified=1, updated_at=? WHERE user_id=?", args: [nowIso, uid] });
    }

    return { ok: true, isDuplicate: false, bonusGranted, inviterUserId };
  }

  const row: any = existing.rows[0];
  const firstUserId = String(row.first_user_id);
  let linked: string[] = [];
  try { linked = JSON.parse(String(row.linked_user_ids ?? "[]")); if (!Array.isArray(linked)) linked = []; } catch { linked = []; }
  if (!linked.includes(uid)) linked.push(uid);
  await db.execute({ sql: "UPDATE device_bindings SET linked_user_ids=? WHERE device_hash=?", args: [JSON.stringify(linked), hash] });
  await db.execute({ sql: "UPDATE profiles SET device_hash=?, device_verified=1, updated_at=? WHERE user_id=?", args: [hash, nowIso, uid] });

  // same device owner -> idempotent
  if (firstUserId === uid) {
    return { ok: true, isDuplicate: false, bonusGranted: false, inviterUserId: null };
  }

  // duplicate device (twin): no trial, no referral bonus
  return { ok: true, isDuplicate: true, bonusGranted: false, inviterUserId: null };
}

export async function checkAiRateLimit(userId: string, minIntervalMs = Number(process.env.AI_RATE_LIMIT_MS ?? 4000)): Promise<{ allowed: boolean; retryAfterMs?: number }> {
  await initDb();
  const uid = String(userId);
  const now = Date.now();
  const r = await db.execute({ sql: "SELECT last_ai_request_at FROM profiles WHERE user_id=?", args: [uid] });
  const row: any = r.rows[0] ?? {};
  const last = Number(row.last_ai_request_at ?? 0);
  const diff = now - (Number.isFinite(last) ? last : 0);
  if (last > 0 && diff < minIntervalMs) {
    return { allowed: false, retryAfterMs: Math.max(0, minIntervalMs - diff) };
  }
  await db.execute({ sql: "UPDATE profiles SET last_ai_request_at=?, updated_at=? WHERE user_id=?", args: [now, new Date(now).toISOString(), uid] });
  return { allowed: true };
}

export async function rememberTelegramUser(userId: string, username?: string | null, firstName?: string | null): Promise<{ isNew: boolean }> {
  await initDb();
  const uid = String(userId);
  const uname = (username || "").trim().replace(/^@/, "") || null;
  const name = (firstName || "").trim() || null;
  const nowIso = new Date().toISOString();
  const res = await db.batch([
    { sql: "SELECT 1 AS x FROM profiles WHERE user_id=?", args: [uid] },
    {
      sql: `INSERT INTO profiles(user_id,sex,age,height_cm,weight_kg,goal,activity,updated_at,username,name)
            VALUES(?, 'male', 0, 0, 0, 'recomp', 'moderate', ?, ?, ?)
            ON CONFLICT(user_id) DO UPDATE SET
              username=COALESCE(excluded.username, profiles.username),
              name=COALESCE(profiles.name, excluded.name),
              updated_at=excluded.updated_at`,
      args: [uid, nowIso, uname, name]
    }
  ], "write");
  const isNew = ((res[0] as any)?.rows?.length ?? 0) === 0;
  return { isNew };
}

export async function getAdminStats() {
  await initDb();
  const total = await db.execute(`SELECT COUNT(*) AS c FROM profiles`);
  const activeTrials = await db.execute(`SELECT COUNT(*) AS c FROM profiles WHERE trial_until IS NOT NULL AND julianday(trial_until) > julianday('now') AND (subscription_until IS NULL OR julianday(subscription_until) <= julianday('now'))`);
  const activeSubs = await db.execute(`SELECT COUNT(*) AS c FROM profiles WHERE subscription_until IS NOT NULL AND julianday(subscription_until) > julianday('now')`);
  const payments = await db.execute(`SELECT COALESCE(SUM(CASE WHEN UPPER(currency)='XTR' THEN amount ELSE 0 END),0) AS stars_sum, COALESCE(SUM(CASE WHEN UPPER(currency)='RUB' THEN amount ELSE 0 END),0) AS rub_sum, COUNT(*) AS cnt FROM payments`);
  const bySource = await db.execute(`SELECT COALESCE(ref_source, '(none)') AS source, COUNT(*) AS c FROM profiles GROUP BY COALESCE(ref_source, '(none)') ORDER BY c DESC, source ASC`);
  const recent = await db.execute(`SELECT user_id, name, username, ref_source, trial_until, trial_used, subscription_until, weight_kg, goal, onboarding_step FROM profiles ORDER BY rowid DESC LIMIT 20`);

  const p: any = payments.rows[0] ?? {};
  return {
    totalUsers: Number((total.rows[0] as any)?.c ?? 0),
    activeTrials: Number((activeTrials.rows[0] as any)?.c ?? 0),
    activeSubscriptions: Number((activeSubs.rows[0] as any)?.c ?? 0),
    paymentsCount: Number(p.cnt ?? 0),
    starsSum: Number(p.stars_sum ?? 0),
    rubSum: Number(p.rub_sum ?? 0),
    bySource: bySource.rows.map((r: any) => ({ source: String(r.source), count: Number(r.c ?? 0) })),
    recentUsers: recent.rows.map((r: any) => ({
      userId: String(r.user_id),
      name: r.name ? String(r.name) : null,
      username: r.username ? String(r.username) : null,
      refSource: r.ref_source ? String(r.ref_source) : null,
      trialUntil: r.trial_until ? String(r.trial_until) : null,
      trialUsed: Number(r.trial_used ?? 0),
      subscriptionUntil: r.subscription_until ? String(r.subscription_until) : null,
      weightKg: r.weight_kg != null ? Number(r.weight_kg) : null,
      goal: r.goal ? String(r.goal) : null,
      onboardingStep: r.onboarding_step ? String(r.onboarding_step) : null,
    }))
  };
}


export async function setPendingAction(userId: string, action: string | null): Promise<void> {
  await initDb();
  await db.execute({ sql: "UPDATE profiles SET pending_action=?, updated_at=? WHERE user_id=?", args: [action, new Date().toISOString(), String(userId)] });
}

export async function getPendingAction(userId: string): Promise<string | null> {
  await initDb();
  const r = await db.execute({ sql: "SELECT pending_action FROM profiles WHERE user_id=?", args: [String(userId)] });
  const v = (r.rows[0] as any)?.pending_action;
  return v ? String(v) : null;
}

export async function deleteMediaCacheFileId(cacheKey: string): Promise<void> {
  await initDb();
  await db.execute({ sql: "DELETE FROM media_cache WHERE cache_key=?", args: [cacheKey] });
}


export type PlanDraft = {
  type?: "train" | "food";
  step?: string;
  days?: number;
  split?: string;
  accent?: string;
  meals?: number;
  notes?: string;
  pendingPlanText?: string;
};

export async function getPlanDraft(userId: string): Promise<PlanDraft | null> {
  await initDb();
  const r = await db.execute({ sql: "SELECT plan_draft FROM profiles WHERE user_id=?", args: [String(userId)] });
  const raw = (r.rows[0] as any)?.plan_draft;
  if (!raw) return null;
  try { return JSON.parse(String(raw)); } catch { return null; }
}

export async function setPlanDraft(userId: string, draft: PlanDraft | null) {
  await initDb();
  await db.execute({ sql: "UPDATE profiles SET plan_draft=?, updated_at=? WHERE user_id=?", args: [draft ? JSON.stringify(draft) : null, new Date().toISOString(), String(userId)] });
}

export async function clearPlanDraft(userId: string) {
  await setPlanDraft(userId, null);
}

// ---------- mobile app linking ----------

export async function createAppLinkCode(userId: string): Promise<string | null> {
  await initDb();
  const uid = String(userId);
  const exists = await db.execute({ sql: "SELECT user_id FROM profiles WHERE user_id=?", args: [uid] });
  if (!exists.rows.length) return null;
  const code = String(Math.floor(100000 + Math.random() * 900000));
  await db.execute({ sql: "UPDATE profiles SET app_link_code=?, updated_at=? WHERE user_id=?", args: [code, new Date().toISOString(), uid] });
  return code;
}

export async function consumeAppLinkCode(code: string): Promise<{ userId: string; token: string } | null> {
  await initDb();
  const clean = String(code || "").replace(/\D/g, "").slice(0, 6);
  if (!/^\d{6}$/.test(clean)) return null;
  const r = await db.execute({ sql: "SELECT user_id FROM profiles WHERE app_link_code=?", args: [clean] });
  if (!r.rows.length) return null;
  const userId = String((r.rows[0] as any).user_id);
  const token = randomUUID().replace(/-/g, "") + randomUUID().replace(/-/g, "");
  await db.execute({ sql: "UPDATE profiles SET app_token=?, app_link_code=NULL, updated_at=? WHERE user_id=?", args: [token, new Date().toISOString(), userId] });
  return { userId, token };
}

export async function getUserIdByAppToken(token: string): Promise<string | null> {
  await initDb();
  const t = String(token || "").trim();
  if (!t) return null;
  const r = await db.execute({ sql: "SELECT user_id FROM profiles WHERE app_token=?", args: [t] });
  if (!r.rows.length) return null;
  return String((r.rows[0] as any).user_id);
}
