import "dotenv/config";
import { z } from "zod";

const schema = z.object({
  FIT_BOT_TOKEN: z.string().min(20),
  ALLOWED_USER_ID: z.coerce.number().int().positive(),
  GEMINI_API_KEY: z.string().min(10),
  GEMINI_MODEL: z.string().default("gemini-3.5-flash-lite"),
  DATABASE_URL: z.string().default("file:./fitbot.local.db").transform(v => v.trim() || "file:./fitbot.local.db"),
  DATABASE_AUTH_TOKEN: z.string().optional(),
  GEMINI_SEARCH_ENABLED: z.string().default("true"),
  GEMINI_FALLBACK_MODEL: z.string().trim().optional(),
  BOT_TZ_OFFSET_MIN: z.coerce.number().int().min(-720).max(840).default(240)
});

export const env = schema.parse(process.env);