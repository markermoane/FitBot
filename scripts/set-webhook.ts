import "dotenv/config";

const token = process.env.FIT_BOT_TOKEN;
const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
const appUrl = process.env.APP_URL?.replace(/\/$/, "");

if (!token || !secret || !appUrl) {
  throw new Error("Нужны FIT_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET и APP_URL");
}

if (secret.length < 32 || !/^[A-Za-z0-9_-]+$/.test(secret)) {
  throw new Error("TELEGRAM_WEBHOOK_SECRET должен содержать минимум 32 символа: A-Z, a-z, 0-9, _ или -");
}

let parsedUrl: URL;

try {
  parsedUrl = new URL(appUrl);
} catch {
  throw new Error("APP_URL должен быть корректным URL");
}

if (parsedUrl.protocol !== "https:") {
  throw new Error("APP_URL должен использовать HTTPS");
}

const response = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    url: `${appUrl}/api/webhook`,
    secret_token: secret,
    allowed_updates: ["message", "callback_query"]
  })
});

const data = await response.json();

if (!response.ok || !data.ok) {
  throw new Error(JSON.stringify(data));
}

console.log("Webhook установлен:", `${appUrl}/api/webhook`);