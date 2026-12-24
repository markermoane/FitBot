import { calculateTargets, type Profile } from "./nutrition.js";

export const SAMARA_OFFSET_MIN = 240; // Europe/Samara, UTC+4
export const DEFAULT_TIMEZONE = "Europe/Samara";

const TZ_OFFSETS: Record<string, number> = {
  "Europe/Kaliningrad": 120,
  "Europe/Moscow": 180,
  "Europe/Samara": 240,
  "Asia/Yekaterinburg": 300,
  "Asia/Novosibirsk": 420,
  "Asia/Vladivostok": 600,
};

export function getOffsetMin(timezone?: string | null): number {
  if (!timezone) return SAMARA_OFFSET_MIN;
  return TZ_OFFSETS[timezone] ?? SAMARA_OFFSET_MIN;
}

export function localDateTime(date: Date, offsetMin: number): { date: string; hour: number; minute: number; weekday: number } {
  const shifted = new Date(date.getTime() + offsetMin * 60000);
  const iso = shifted.toISOString();
  const y = shifted.getUTCFullYear();
  const m = shifted.getUTCMonth();
  const d = shifted.getUTCDate();
  // weekday in local timezone: use UTC getters on shifted date
  const weekday = shifted.getUTCDay(); // 0=Sun
  return {
    date: iso.slice(0, 10),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    weekday
  };
}

export function isEveningWindow(hour: number, minute: number): boolean {
  const mins = hour * 60 + minute;
  return mins >= 20 * 60 && mins <= 22 * 60 + 30;
}

export function isSundayMorningWindow(hour: number, minute: number, weekday: number): boolean {
  if (weekday !== 0) return false; // Sunday
  const mins = hour * 60 + minute;
  return mins >= 9 * 60 && mins <= 12 * 60;
}

export type ProteinPingInput = {
  now: Date;
  timezone?: string | null;
  lastProteinPingDate?: string | null;
  lastDayCloseDate?: string | null;
  eatenProteinG: number;
  eatenKcal: number;
  targetProteinG: number;
  targetKcal: number;
  entries: number;
};

export function shouldSendProteinPing(input: ProteinPingInput): { send: boolean; localDate: string; reason: string } {
  const offset = getOffsetMin(input.timezone);
  const local = localDateTime(input.now, offset);
  if (!isEveningWindow(local.hour, local.minute)) return { send: false, localDate: local.date, reason: "outside_window" };
  if (input.lastProteinPingDate === local.date) return { send: false, localDate: local.date, reason: "already_sent" };
  if (input.lastDayCloseDate === local.date) return { send: false, localDate: local.date, reason: "day_closed" };
  const proteinLow = input.targetProteinG > 0 ? input.eatenProteinG < input.targetProteinG * 0.75 : true;
  const noEntries = input.entries <= 0;
  if (!proteinLow && !noEntries) return { send: false, localDate: local.date, reason: "protein_ok" };
  return { send: true, localDate: local.date, reason: noEntries ? "no_entries" : "protein_low" };
}

export type WeightPingInput = {
  now: Date;
  timezone?: string | null;
  lastWeightPingDate?: string | null;
  lastBodyMetricAt?: string | null; // ISO timestamp
};

export function daysBetweenIso(aIso: string, bIso: string): number {
  const a = Date.parse(aIso);
  const b = Date.parse(bIso);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return Infinity;
  return Math.floor((b - a) / 86400000);
}

export function shouldSendWeightPing(input: WeightPingInput): { send: boolean; localDate: string; reason: string } {
  const offset = getOffsetMin(input.timezone);
  const local = localDateTime(input.now, offset);
  if (!isSundayMorningWindow(local.hour, local.minute, local.weekday)) return { send: false, localDate: local.date, reason: "outside_window" };
  if (input.lastWeightPingDate === local.date) return { send: false, localDate: local.date, reason: "already_sent" };
  if (!input.lastBodyMetricAt) return { send: true, localDate: local.date, reason: "no_metric" };
  const days = daysBetweenIso(input.lastBodyMetricAt, input.now.toISOString());
  if (days >= 6) return { send: true, localDate: local.date, reason: "stale_metric" };
  return { send: false, localDate: local.date, reason: "metric_recent" };
}

export function buildProteinPingText(totals: { kcal: number; protein: number; entries: number }, target: { kcal: number; protein: number }): string {
  const leftProtein = Math.max(0, Math.round(target.protein - totals.protein));
  const leftKcal = Math.max(0, Math.round(target.kcal - totals.kcal));
  if (totals.entries <= 0) {
    return [
      "Пинг по дню (факт).",
      "Записей питания за сегодня: 0.",
      `До нормы: ${Math.round(target.protein)} г белка, ${Math.round(target.kcal)} ккал.`,
      "Действие: внеси еду или закрой день."
    ].join("\n");
  }
  return [
    "Пинг по дню (факт).",
    `Белок: ${Math.round(totals.protein)} / ${Math.round(target.protein)} г (осталось ${leftProtein} г).`,
    `Калории: ${Math.round(totals.kcal)} / ${Math.round(target.kcal)} ккал (осталось ${leftKcal} ккал).`,
    "Действие: добери белок или закрой день."
  ].join("\n");
}

export function buildWeightPingText(): string {
  return [
    "Контрольный замер (факт).",
    "Сегодня воскресенье. Нужен замер натощак.",
    "Шаблон: вес 88.4 талия 84"
  ].join("\n");
}

export function resolveTargets(user: { sex: string; age: number; heightCm: number; weightKg: number; goal: string; activity: string; targetKcal: number | null; targetProtein: number | null; targetFat: number | null; targetCarbs: number | null; }) {
  const base = calculateTargets({ sex: user.sex as any, age: user.age, heightCm: user.heightCm, weightKg: user.weightKg, goal: user.goal as any, activity: user.activity as any } as Profile);
  return {
    kcal: user.targetKcal && user.targetKcal > 0 ? Math.round(user.targetKcal) : base.kcal,
    protein: user.targetProtein && user.targetProtein > 0 ? Math.round(user.targetProtein) : base.protein,
    fat: user.targetFat && user.targetFat > 0 ? Math.round(user.targetFat) : base.fat,
    carbs: user.targetCarbs && user.targetCarbs > 0 ? Math.round(user.targetCarbs) : base.carbs,
  };
}
