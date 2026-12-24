import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { generateCustomEmojiMap } from "../src/custom-emojis.js";

function loadEnvFile(file: string) {
  if (!existsSync(file)) return;
  const raw = readFileSync(file, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    const key = m[1];
    let val = m[2] ?? "";
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
    if (!(key in process.env)) process.env[key] = val;
  }
}

for (const f of [".env.local", ".env"]) loadEnvFile(resolve(process.cwd(), f));

const token = process.env.FIT_BOT_TOKEN || process.env.BOT_TOKEN;
const ownerId = process.env.ALLOWED_USER_ID;
if (!token) throw new Error("FIT_BOT_TOKEN is required");
if (!ownerId) throw new Error("ALLOWED_USER_ID is required");

const mapping = await generateCustomEmojiMap({ token, ownerUserId: ownerId });
const outPath = resolve(process.cwd(), "src/emoji-ids.json");
writeFileSync(outPath, JSON.stringify(mapping, null, 2) + "\n", "utf8");
console.log(`Saved ${outPath}`);
for (const [k, v] of Object.entries(mapping)) console.log(`${k}: ${v}`);
