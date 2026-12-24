import { Resvg } from "@resvg/resvg-js";

const STROKE = "#B4F82B";
const SW = 6;

export const CUSTOM_EMOJI_ICON_KEYS = [
  "menu", "today", "progress", "coach", "profile", "train", "food", "sub", "gift", "pings", "support", "home", "close", "delete", "clear",
  "goal", "gender", "activity", "pay", "edit", "nav", "check", "guide"
] as const;

export type CustomEmojiIconKey = typeof CUSTOM_EMOJI_ICON_KEYS[number];
export type CustomEmojiMap = Record<string, string>;

const icons: Record<CustomEmojiIconKey, string> = {
  menu: `
    <rect x="22" y="22" width="20" height="20" rx="5"/>
    <rect x="58" y="22" width="20" height="20" rx="5"/>
    <rect x="22" y="58" width="20" height="20" rx="5"/>
    <rect x="58" y="58" width="20" height="20" rx="5"/>`,
  today: `
    <rect x="20" y="24" width="60" height="56" rx="10"/>
    <path d="M20 40h60M35 16v14M65 16v14"/>
    <path d="M38 58h10M52 58h10M38 70h10"/>`,
  progress: `
    <path d="M22 76h56"/>
    <path d="M28 64l14-18 12 10 18-28"/>
    <path d="M60 28h12v12"/>`,
  coach: `
    <path d="M34 74c-2-8 1-14 7-18-8-4-13-12-13-21 0-13 10-23 22-23s22 10 22 23c0 9-5 17-13 21 6 4 9 10 7 18"/>
    <path d="M42 42h16M50 34v16"/>
    <path d="M76 22l2 5 5 2-5 2-2 5-2-5-5-2 5-2z"/>`,
  profile: `
    <circle cx="50" cy="50" r="30"/>
    <circle cx="50" cy="42" r="10"/>
    <path d="M30 72c3-10 11-16 20-16s17 6 20 16"/>`,
  train: `
    <path d="M18 40v20M28 34v32M72 34v32M82 40v20M28 50h44"/>`,
  food: `
    <path d="M24 42c0 18 12 30 26 30s26-12 26-30"/>
    <path d="M24 42h52"/>
    <path d="M60 24c6 4 10 10 12 18"/>
    <path d="M56 20c2 6 1 12-2 18"/>`,
  sub: `
    <path d="M50 18l10 18 20 3-14 14 3 20-19-10-19 10 3-20-14-14 20-3z"/>`,
  gift: `
    <rect x="22" y="42" width="56" height="36" rx="6"/>
    <path d="M22 54h56M50 42v36"/>
    <path d="M50 42c-4-10-10-16-16-16-5 0-8 4-8 8 0 5 4 8 10 8h14z"/>
    <path d="M50 42c4-10 10-16 16-16 5 0 8 4 8 8 0 5-4 8-10 8H50z"/>`,
  pings: `
    <path d="M50 22c-10 0-18 8-18 18v14l-6 8v6h48v-6l-6-8V40c0-10-8-18-18-18z"/>
    <path d="M42 68a8 8 0 0 0 16 0"/>`,
  support: `
    <path d="M50 18l26 10v18c0 16-10 28-26 36-16-8-26-20-26-36V28z"/>
    <path d="M40 50l7 7 13-15"/>`,
  home: `
    <path d="M22 46l28-24 28 24"/>
    <path d="M30 42v34h40V42"/>
    <path d="M44 76V58h12v18"/>`,
  close: `
    <path d="M62 24a24 24 0 1 0 14 44 20 20 0 1 1-14-44z"/>
    <path d="M68 46h10M73 41v10"/>`,
  delete: `
    <path d="M30 34h40"/>
    <path d="M42 26h16"/>
    <path d="M34 34l4 40h24l4-40"/>
    <path d="M44 44v20M56 44v20"/>`,
  clear: `
    <path d="M28 30h44l-6 44H34z"/>
    <path d="M40 40l20 20M60 40 40 60"/>`,
  goal: `
    <circle cx="50" cy="50" r="28"/>
    <circle cx="50" cy="50" r="16"/>
    <circle cx="50" cy="50" r="5"/>
    <path d="M50 22v8M50 70v8M22 50h8M70 50h8"/>`,
  gender: `
    <circle cx="40" cy="38" r="14"/>
    <path d="M40 52v22M32 66h16"/>
    <path d="M60 26l14-2-2 14M74 24 58 40"/>`,
  activity: `
    <path d="M52 18 30 54h18l-6 28 28-40H52z"/>`,
  pay: `
    <rect x="18" y="30" width="64" height="40" rx="8"/>
    <path d="M18 44h64"/>
    <path d="M30 58h14"/>`,
  edit: `
    <path d="M24 68l8-2 34-34-8-8-34 34z"/>
    <path d="M52 30l8 8"/>
    <path d="M24 76h52"/>`,
  nav: `
    <path d="M42 30 24 50l18 20"/>
    <path d="M58 30l18 20-18 20"/>`,
  check: `
    <circle cx="50" cy="50" r="28"/>
    <path d="M36 50l10 10 18-22"/>`,
  guide: `
    <path d="M24 28h20c4 0 6 2 6 6v42c0-4-2-6-6-6H24z"/>
    <path d="M76 28H56c-4 0-6 2-6 6v42c0-4 2-6 6-6h20z"/>
    <path d="M32 40h10M32 52h10M58 40h10M58 52h10"/>`,
};

function svgFor(content: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100">
  <g fill="none" stroke="${STROKE}" stroke-width="${SW}" stroke-linecap="round" stroke-linejoin="round">
    ${content}
  </g>
</svg>`;
}

function renderPng(name: CustomEmojiIconKey): Buffer {
  const svg = svgFor(icons[name]);
  const resvg = new Resvg(svg, { fitTo: { mode: "width", value: 100 } });
  return Buffer.from(resvg.render().asPng());
}

async function tgApi(token: string, method: string, body: any): Promise<any> {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok || !json.ok) {
    throw new Error(`${method} failed: ${res.status} ${JSON.stringify(json)}`);
  }
  return json.result;
}

async function createSetMultipart(token: string, name: string, title: string, userId: string, stickers: Array<{ png: Buffer; emoji_list: string[]; format: string }>) {
  const form = new FormData();
  form.append("user_id", String(userId));
  form.append("name", name);
  form.append("title", title);
  form.append("sticker_type", "custom_emoji");
  form.append("stickers", JSON.stringify(stickers.map((s, i) => ({
    sticker: `attach://file${i}`,
    emoji_list: s.emoji_list,
    format: s.format,
  }))));
  stickers.forEach((s, i) => form.append(`file${i}`, new Blob([new Uint8Array(s.png)], { type: "image/png" }), `icon_${i}.png`));
  const res = await fetch(`https://api.telegram.org/bot${token}/createNewStickerSet`, { method: "POST", body: form });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok || !json.ok) throw new Error(`createNewStickerSet failed: ${res.status} ${JSON.stringify(json)}`);
  return json.result;
}

async function addStickerMultipart(token: string, name: string, userId: string, png: Buffer, emojiList: string[]) {
  const form = new FormData();
  form.append("user_id", String(userId));
  form.append("name", name);
  form.append("sticker", JSON.stringify({ sticker: "attach://file0", emoji_list: emojiList, format: "static" }));
  form.append("file0", new Blob([new Uint8Array(png)], { type: "image/png" }), "icon.png");
  const res = await fetch(`https://api.telegram.org/bot${token}/addStickerToSet`, { method: "POST", body: form });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok || !json.ok) throw new Error(`addStickerToSet failed: ${res.status} ${JSON.stringify(json)}`);
  return json.result;
}

export async function generateCustomEmojiMap(opts: { token: string; ownerUserId: string | number; botUsername?: string }): Promise<CustomEmojiMap> {
  const token = opts.token;
  const ownerId = String(opts.ownerUserId);
  const me = opts.botUsername ? { username: opts.botUsername } : await tgApi(token, "getMe", {});
  const username = String((me as any).username || "FitBotPersonalBot");
  const setName = `fitbot_neon_by_${username}`.replace(/[^a-zA-Z0-9_]/g, "_").slice(0, 64);

  const wanted = [...CUSTOM_EMOJI_ICON_KEYS];
  let existing: any = null;
  try {
    existing = await tgApi(token, "getStickerSet", { name: setName });
  } catch {
    existing = null;
  }

  const mapping: CustomEmojiMap = {};
  if (existing?.stickers?.length) {
    for (let i = 0; i < existing.stickers.length && i < wanted.length; i++) {
      mapping[wanted[i]] = String(existing.stickers[i].custom_emoji_id || "");
    }
  }

  const missing = wanted.filter(k => !mapping[k]);
  if (!existing) {
    const stickers = wanted.map((name) => ({ png: renderPng(name), emoji_list: ["⚡"], format: "static" as const }));
    await createSetMultipart(token, setName, "FitBot Neon", ownerId, stickers);
    existing = await tgApi(token, "getStickerSet", { name: setName });
    for (let i = 0; i < existing.stickers.length && i < wanted.length; i++) {
      mapping[wanted[i]] = String(existing.stickers[i].custom_emoji_id || "");
    }
  } else if (missing.length) {
    for (const name of missing) {
      await addStickerMultipart(token, setName, ownerId, renderPng(name), ["⚡"]);
    }
    const refreshed = await tgApi(token, "getStickerSet", { name: setName });
    for (let i = 0; i < refreshed.stickers.length && i < wanted.length; i++) {
      mapping[wanted[i]] = String(refreshed.stickers[i].custom_emoji_id || "");
    }
  }

  // Ensure all keys exist
  for (const k of wanted) mapping[k] = String(mapping[k] || "");
  return mapping;
}
