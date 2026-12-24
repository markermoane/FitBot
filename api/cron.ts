import type { VercelRequest, VercelResponse } from "@vercel/node";
import { Api, InlineKeyboard } from "grammy";
import { getCustomEmojiMap } from "../src/db.js";

const ICON_FALLBACK: Record<string,string> = { today:"📊", close:"🌙", home:"🏠", check:"✅", activity:"⚡" };
async function styleKb() { try { return await getCustomEmojiMap(); } catch { return {} as Record<string,string>; } }
function markBtn(kb: InlineKeyboard, text: string, data: string, iconKey: string, style?: "success"|"primary"|"danger") {
  // text already includes unicode emoji; add custom icon if map is later injected by caller replacing placeholders
  kb.text(text, data);
  if (style) (kb as any).style(style);
  return kb;
}

import { env } from "../src/config.js";
import {
  getPingUsers, getDayNutritionTotals, getLastBodyMetricDate,
  markProteinPingSent, markWeightPingSent, trackMessageId,
  getStuckOnboardingUsers, markOnboardingNudgeSent
} from "../src/db.js";
import {
  buildProteinPingText, buildWeightPingText,
  getOffsetMin, localDateTime, resolveTargets,
  shouldSendProteinPing, shouldSendWeightPing
} from "../src/cron.js";

/**
 * Smart pings (Vercel Cron / external cron).
 *
 * Security: Authorization: Bearer <CRON_SECRET> OR ?secret=<CRON_SECRET>
 *
 * Schedules (Europe/Samara, UTC+4):
 * - Evening protein/day ping: 20:00-22:30 local (if not sent today, day not closed, protein < 75% target or 0 entries)
 * - Sunday weight ping: 09:00-12:00 local Sunday (if no metric for >=6 days or none)
 *
 * vercel.json includes one daily cron (16:30 UTC = 20:30 Samara).
 * For morning+evening coverage use external free cron (e.g. cron-job.org) to call this endpoint twice daily.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET") return res.status(405).send("Method Not Allowed");

  const secret = process.env.CRON_SECRET;
  const auth = req.headers.authorization;
  const qSecret = typeof req.query.secret === "string" ? req.query.secret : "";
  const ok = !!secret && (auth === `Bearer ${secret}` || qSecret === secret);
  if (!ok) return res.status(401).json({ ok: false, error: "Unauthorized" });

  const now = new Date();
  const api = new Api(env.FIT_BOT_TOKEN);

  let checked = 0;
  let proteinSent = 0;
  let weightSent = 0;
  let skipped = 0;
  let failed = 0;

  let onboardingNudged = 0;

  try {
    // Однократный дожим пользователей, застрявших на онбординге.
    try {
      const stuck = await getStuckOnboardingUsers(60, env.ALLOWED_USER_ID);
      for (const u of stuck) {
        try {
          const iconMap = await getCustomEmojiMap().catch(() => ({} as Record<string,string>));
          const kb = new InlineKeyboard().text("⚡ Продолжить настройку (15 сек)", "ob:resume").style("success");
          if (iconMap.activity) (kb as any).icon(iconMap.activity);
          const sentMsg = await api.sendMessage(
            u.userId,
            "👋 Привет! Ты остановился(лась) на настройке профиля — осталось всего пару кликов, чтобы я рассчитал твоё КБЖУ и открыл бесплатный доступ на 3 дня.\n\nНажми кнопку ниже, чтобы продолжить:",
            { reply_markup: kb }
          );
          if ((sentMsg as any)?.message_id) await trackMessageId(String(u.userId), Number((sentMsg as any).message_id)).catch(() => undefined);
          await markOnboardingNudgeSent(u.userId);
          onboardingNudged++;
        } catch (e) {
          failed++;
          console.error(`cron onboarding nudge to ${u.userId} failed:`, (e as Error)?.message ?? e);
        }
      }
    } catch (e) {
      console.error("cron onboarding nudge scan failed:", (e as Error)?.message ?? e);
    }

    const users = await getPingUsers();
    for (const u of users) {
      checked++;
      if (!u.pingsEnabled) { skipped++; continue; }

      const offset = getOffsetMin(u.timezone);
      const local = localDateTime(now, offset);
      const target = resolveTargets(u);

      // Evening protein/day ping
      const totals = await getDayNutritionTotals(u.userId, local.date, offset);
      const proteinDecision = shouldSendProteinPing({
        now,
        timezone: u.timezone,
        lastProteinPingDate: u.lastProteinPingDate,
        lastDayCloseDate: u.lastDayCloseDate,
        eatenProteinG: totals.protein,
        eatenKcal: totals.kcal,
        targetProteinG: target.protein,
        targetKcal: target.kcal,
        entries: totals.entries
      });

      if (proteinDecision.send) {
        try {
                    const iconMap = await getCustomEmojiMap().catch(() => ({} as Record<string,string>));
          const kb = new InlineKeyboard()
            .text("📊 Сегодня", "nav:today").style("primary");
          if (iconMap.today) (kb as any).icon(iconMap.today);
          kb.text("🌙 Закрыть день", "day_close").style("success");
          if (iconMap.close) (kb as any).icon(iconMap.close);
          kb.row().text("🏠 Главное меню", "nav:home").style("primary");
          if (iconMap.home) (kb as any).icon(iconMap.home);
          const sentMsg = await api.sendMessage(u.userId, buildProteinPingText(totals, target), { reply_markup: kb });
          if ((sentMsg as any)?.message_id) await trackMessageId(String(u.userId), Number((sentMsg as any).message_id)).catch(() => undefined);
          await markProteinPingSent(u.userId, proteinDecision.localDate);
          proteinSent++;
        } catch (e) {
          failed++;
          console.error(`cron protein ping to ${u.userId} failed:`, (e as Error)?.message ?? e);
        }
      }

      // Sunday weight ping
      const lastMetricAt = await getLastBodyMetricDate(u.userId);
      const weightDecision = shouldSendWeightPing({
        now,
        timezone: u.timezone,
        lastWeightPingDate: u.lastWeightPingDate,
        lastBodyMetricAt: lastMetricAt
      });
      if (weightDecision.send) {
        try {
          const sentMsg = await api.sendMessage(u.userId, buildWeightPingText());
          if ((sentMsg as any)?.message_id) await trackMessageId(String(u.userId), Number((sentMsg as any).message_id)).catch(() => undefined);
          await markWeightPingSent(u.userId, weightDecision.localDate);
          weightSent++;
        } catch (e) {
          failed++;
          console.error(`cron weight ping to ${u.userId} failed:`, (e as Error)?.message ?? e);
        }
      }

      if (!proteinDecision.send && !weightDecision.send) skipped++;
    }
  } catch (e) {
    console.error("cron failed:", e);
    return res.status(500).json({ ok: false, error: "Internal Server Error" });
  }

  const localSamara = localDateTime(now, 240);
  return res.status(200).json({
    ok: true,
    now: now.toISOString(),
    samaraDate: localSamara.date,
    samaraTime: `${String(localSamara.hour).padStart(2, "0")}:${String(localSamara.minute).padStart(2, "0")}`,
    checked,
    proteinSent,
    weightSent,
    onboardingNudged,
    skipped,
    failed
  });
}
