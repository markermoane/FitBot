import type { VercelRequest, VercelResponse } from "@vercel/node";
import { Api } from "grammy";
import { env } from "../src/config.js";
import { extendSubscription, hasPaymentPayload, trackMessageId } from "../src/db.js";
import { fetchYookassaPayment } from "../src/yookassa-api.js";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") return res.status(405).send("Method Not Allowed");

  try {
    const body: any = (req.body && typeof req.body === "object") ? req.body : {};
    const event = String(body?.event || "");
    const paymentId = String(body?.object?.id || "").trim();

    // Always acknowledge quickly for unrelated events, but only process succeeded.
    if (event !== "payment.succeeded" || !paymentId) {
      return res.status(200).json({ ok: true, ignored: true });
    }

    const payment = await fetchYookassaPayment(paymentId);
    const status = String(payment?.status || "");
    if (status !== "succeeded") {
      return res.status(200).json({ ok: true, ignored: true, reason: "not_succeeded" });
    }

    const userId = String(payment?.metadata?.userId || payment?.metadata?.user_id || "").trim();
    const days = Number(payment?.metadata?.days || 30) || 30;
    const amountValue = Number(payment?.amount?.value || 390);
    const currency = String(payment?.amount?.currency || "RUB").toUpperCase();
    const amount = Math.round(amountValue * 100);

    if (!userId) {
      console.error("yookassa webhook: missing userId metadata", { paymentId });
      return res.status(200).json({ ok: true, ignored: true, reason: "missing_user" });
    }

    const payload = `yookassa_sbp:${paymentId}`;
    const already = await hasPaymentPayload(payload);
    if (already) {
      return res.status(200).json({ ok: true, duplicate: true });
    }

    await extendSubscription(userId, days > 0 ? days : 30, {
      provider: "yookassa",
      amount,
      currency,
      payload,
    });

    const api = new Api(env.FIT_BOT_TOKEN);

    try {
      const sent = await api.sendMessage(userId, "✅ Оплата по СБП получена. Подписка FitBot PRO активна на 30 дней.");
      if ((sent as any)?.message_id) await trackMessageId(String(userId), Number((sent as any).message_id)).catch(() => undefined);
    } catch (e) {
      console.error("yookassa webhook: user notify failed", e);
    }

    try {
      const adminId = env.ALLOWED_USER_ID;
      if (adminId) {
        const sent = await api.sendMessage(String(adminId), `💳 Оплата СБП получена\nuser_id: ${userId}\npayment_id: ${paymentId}\nсумма: ${amountValue.toFixed(2)} ${currency}\nдней: ${days}`);
        if ((sent as any)?.message_id) await trackMessageId(String(adminId), Number((sent as any).message_id)).catch(() => undefined);
      }
    } catch (e) {
      console.error("yookassa webhook: admin notify failed", e);
    }

    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error("yookassa-webhook failed:", e);
    // Return 200 to avoid noisy retries after we logged; YooKassa will retry on non-2xx, but we don't want leaks.
    return res.status(200).json({ ok: false });
  }
}
