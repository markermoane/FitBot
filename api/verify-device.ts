import type { VercelRequest, VercelResponse } from "@vercel/node";
import crypto from "node:crypto";
import { Api, InlineKeyboard, InputFile } from "grammy";
import { env } from "../src/config.js";
import { bindDeviceAndCheckTrial, getBillingStatus, getProfileRaw, trackMessageId, getCustomEmojiMap } from "../src/db.js";
import { renderMainCardPng, renderSubscriptionCardPng } from "../src/cards.js";
import { calculateTargets } from "../src/nutrition.js";

export const config = { api: { bodyParser: true } };

function parseInitData(initData: string): { hash: string; data: Record<string, string> } {
  const params = new URLSearchParams(initData);
  const hash = params.get("hash") || "";
  const data: Record<string, string> = {};
  for (const [k, v] of params.entries()) {
    if (k === "hash") continue;
    data[k] = v;
  }
  return { hash, data };
}

export function validateTelegramInitData(initData: string, botToken: string): { ok: boolean; userId?: string; reason?: string } {
  try {
    const { hash, data } = parseInitData(initData);
    if (!hash) return { ok: false, reason: "missing hash" };
    const checkString = Object.keys(data)
      .sort()
      .map((k) => `${k}=${data[k]}`)
      .join("\n");
    const secretKey = crypto.createHmac("sha256", "WebAppData").update(botToken).digest();
    const calculated = crypto.createHmac("sha256", secretKey).update(checkString).digest("hex");
    const a = Buffer.from(calculated, "hex");
    const b = Buffer.from(hash, "hex");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { ok: false, reason: "bad signature" };

    const userRaw = data.user;
    if (!userRaw) return { ok: false, reason: "missing user" };
    const user = JSON.parse(userRaw);
    const userId = String(user?.id ?? "").trim();
    if (!/^\d+$/.test(userId)) return { ok: false, reason: "bad user id" };
    return { ok: true, userId };
  } catch (e) {
    return { ok: false, reason: "invalid initData" };
  }
}

function safeNum(v: any, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "Method Not Allowed" });

  const body = (req.body && typeof req.body === "object") ? req.body as any : {};
  const initData = String(body.initData || "");
  const deviceHash = String(body.deviceHash || "").trim();

  if (!initData || !deviceHash) return res.status(400).json({ ok: false, error: "initData and deviceHash required" });
  if (!/^[a-f0-9]{32,128}$/i.test(deviceHash)) return res.status(400).json({ ok: false, error: "bad deviceHash" });

  const v = validateTelegramInitData(initData, env.FIT_BOT_TOKEN);
  if (!v.ok || !v.userId) return res.status(401).json({ ok: false, error: "Unauthorized", reason: v.reason });

  try {
    const result = await bindDeviceAndCheckTrial(v.userId, deviceHash);
    const api = new Api(env.FIT_BOT_TOKEN);

    // notify inviter if bonus granted (moved from /start)
    if (result.bonusGranted && result.inviterUserId) {
      const sentInv = await api.sendMessage(String(result.inviterUserId), "🎁 По твоей ссылке зарегистрировался друг! Тебе начислено +5 дней FitBot PRO.").catch(() => null);
      if ((sentInv as any)?.message_id) await trackMessageId(String(result.inviterUserId), Number((sentInv as any).message_id)).catch(() => undefined);
    }

    if (!result.isDuplicate) {
      // show main card
      const raw: any = await getProfileRaw(v.userId);
      let photo: Buffer;
      try {
        const profile = {
          sex: raw?.sex ?? "male",
          age: safeNum(raw?.age, 25),
          heightCm: safeNum(raw?.height_cm, 175),
          weightKg: safeNum(raw?.weight_kg, 75),
          goal: (raw?.goal ?? "recomp"),
          activity: (raw?.activity ?? "moderate")
        } as any;
        const t = calculateTargets(profile);
        photo = await renderMainCardPng({
          name: raw?.name ?? "Атлет",
          age: profile.age,
          heightCm: profile.heightCm,
          weightKg: profile.weightKg,
          goal: profile.goal,
          programName: raw?.program_name ?? null,
          kcal: safeNum(raw?.target_kcal, t.kcal),
          protein: safeNum(raw?.target_protein, t.protein),
          fat: safeNum(raw?.target_fat, t.fat),
          carbs: safeNum(raw?.target_carbs, t.carbs),
          baseWeights: raw?.base_weights ?? null
        });
      } catch {
        // fallback minimal card
        photo = await renderMainCardPng({ name: "Атлет", age: 25, heightCm: 175, weightKg: 75, goal: "recomp", programName: null, kcal: 2200, protein: 150, fat: 70, carbs: 250, baseWeights: null });
      }

      const caption = "Устройство подтверждено. Активирован бесплатный триал на 3 дня (15 запросов).";
      const iconMap = await getCustomEmojiMap().catch(() => ({} as Record<string,string>));
      const kb = new InlineKeyboard()
        .text("📋 Команды и управление", "nav:menu").style("success");
      if (iconMap.menu) (kb as any).icon(iconMap.menu);
      kb.row().text("📊 Сегодня", "nav:today").style("primary");
      if (iconMap.today) (kb as any).icon(iconMap.today);
      kb.text("📈 Прогресс", "nav:progress").style("primary");
      if (iconMap.progress) (kb as any).icon(iconMap.progress);
      const sentMain = await api.sendPhoto(String(v.userId), new InputFile(photo, "main.png"), { caption, reply_markup: kb }).catch(async () => {
        return await api.sendMessage(String(v.userId), caption, { reply_markup: kb }).catch(() => null);
      });
      if ((sentMain as any)?.message_id) await trackMessageId(String(v.userId), Number((sentMain as any).message_id)).catch(() => undefined);

      return res.status(200).json({ ok: true, duplicate: false, bonusGranted: result.bonusGranted });
    }

    // duplicate device -> show sub card
    const st = await getBillingStatus(v.userId, env.ALLOWED_USER_ID);
    const status = st.isAdmin ? "АДМИН" : st.hasSubscription ? "АКТИВНА" : (st.trialUntil && Date.parse(st.trialUntil) > Date.now() ? "ТРИАЛ" : "НЕТ ПОДПИСКИ");
    const line1 = st.subscriptionUntil ? `Подписка до: ${new Date(st.subscriptionUntil).toLocaleDateString("ru-RU")}` : "Подписка: не активна";
    const line2 = st.trialUntil ? `Триал до: ${new Date(st.trialUntil).toLocaleDateString("ru-RU")}` : "Триал: не активирован";
    const line3 = `Использовано AI-запросов в триале: ${st.trialUsed ?? 0}/${st.trialLimit ?? 15}`;
    let subPhoto: Buffer;
    try {
      subPhoto = await renderSubscriptionCardPng({ status, line1, line2, line3, price: "250 ⭐ / 390 ₽" });
    } catch {
      subPhoto = await renderMainCardPng({ name: "Атлет", age: 25, heightCm: 175, weightKg: 75, goal: "recomp", programName: null, kcal: 2200, protein: 150, fat: 70, carbs: 250, baseWeights: null });
    }
    const caption = "На этом устройстве бесплатный триал уже использовался другим аккаунтом. Для продолжения оформите FitBot PRO.";
    const iconMap = await getCustomEmojiMap().catch(() => ({} as Record<string,string>));
    const kb = new InlineKeyboard().text("⭐ Оплатить Stars (250 ⭐ / 30 дн.)", "pay:stars").style("success");
    if (iconMap.pay) (kb as any).icon(iconMap.pay);
    kb.row();
    if (process.env.YOOKASSA_PROVIDER_TOKEN) { kb.text("💳 Оплатить картой РФ — 390 ₽ / 30 дн.", "pay:yookassa").style("success"); if (iconMap.pay) (kb as any).icon(iconMap.pay); kb.row(); }
    if (process.env.EXTERNAL_PAY_URL) { kb.url("🔗 Оплата по ссылке", process.env.EXTERNAL_PAY_URL).style("primary"); if (iconMap.pay) (kb as any).icon(iconMap.pay); kb.row(); }
    kb.text("🏠 Главное меню", "nav:home").style("primary");
    if (iconMap.home) (kb as any).icon(iconMap.home);

    const sentSub = await api.sendPhoto(String(v.userId), new InputFile(subPhoto, "sub.png"), { caption, reply_markup: kb }).catch(async () => {
      return await api.sendMessage(String(v.userId), caption, { reply_markup: kb }).catch(() => null);
    });
    if ((sentSub as any)?.message_id) await trackMessageId(String(v.userId), Number((sentSub as any).message_id)).catch(() => undefined);

    return res.status(200).json({ ok: true, duplicate: true, bonusGranted: false });
  } catch (e) {
    console.error("verify-device failed:", e);
    return res.status(500).json({ ok: false, error: "Internal Server Error" });
  }
}
