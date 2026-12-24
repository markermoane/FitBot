import crypto from "node:crypto";

function cleanEnv(v: string | undefined) {
  return String(v || "").trim().replace(/^["']|["']$/g, "").trim();
}

function getAuth() {
  const shopId = cleanEnv(process.env.YOOKASSA_SHOP_ID);
  const secretKey = cleanEnv(process.env.YOOKASSA_SECRET_KEY);
  if (!shopId || !secretKey) throw new Error("YOOKASSA_SHOP_ID/YOOKASSA_SECRET_KEY are not configured");
  const basic = Buffer.from(`${shopId}:${secretKey}`).toString("base64");
  return { shopId, secretKey, basic };
}

export async function createSbpPayment(
  userId: string | number,
  amountRub = 390,
  opts?: { description?: string; days?: number }
): Promise<{ confirmationUrl: string; paymentId: string }> {
  const { basic } = getAuth();
  const value = Number(amountRub).toFixed(2);
  const description = String(opts?.description || "Подписка FitBot PRO на 30 дней").trim() || "Подписка FitBot PRO на 30 дней";
  const days = Number(opts?.days ?? 30) || 30;
  const idempotenceKey = crypto.randomUUID();
  const body = {
    amount: { value, currency: "RUB" },
    payment_method_data: { type: "sbp" },
    confirmation: { type: "redirect", return_url: "https://t.me" },
    capture: true,
    description,
    metadata: { userId: String(userId), days: String(days), amount: value },
    receipt: {
      customer: { email: "receipt@fitbot.app" },
      items: [
        {
          description,
          quantity: "1.00",
          amount: { value, currency: "RUB" },
          vat_code: 1,
        },
      ],
    },
  };

  const res = await fetch("https://api.yookassa.ru/v3/payments", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "Authorization": `Basic ${basic}`,
      "Idempotence-Key": idempotenceKey,
    },
    body: JSON.stringify(body),
  });

  const json: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    const desc = String(json?.description || json?.message || JSON.stringify(json));
    throw new Error(`YooKassa create payment failed: ${res.status} ${desc}`);
  }
  const confirmationUrl = String(json?.confirmation?.confirmation_url || "");
  const paymentId = String(json?.id || "");
  if (!confirmationUrl || !paymentId) {
    throw new Error(`YooKassa create payment: missing confirmation_url/payment id`);
  }
  return { confirmationUrl, paymentId };
}

export async function fetchYookassaPayment(paymentId: string): Promise<any> {
  const { basic } = getAuth();
  const id = encodeURIComponent(String(paymentId || "").trim());
  if (!id) throw new Error("paymentId is required");
  const res = await fetch(`https://api.yookassa.ru/v3/payments/${id}`, {
    method: "GET",
    headers: {
      "Authorization": `Basic ${basic}`,
      "content-type": "application/json",
    },
  });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    const desc = String(json?.description || json?.message || JSON.stringify(json));
    throw new Error(`YooKassa get payment failed: ${res.status} ${desc}`);
  }
  return json;
}
