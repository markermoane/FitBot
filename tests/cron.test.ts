import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  shouldSendProteinPing,
  shouldSendWeightPing,
  buildProteinPingText,
  localDateTime,
} from "../src/cron.js";

// ---------- pure logic ----------

test("evening protein ping triggers on low protein in Samara window", () => {
  // 20:30 Samara = 16:30 UTC
  const now = new Date("2026-03-22T16:30:00Z"); // Sunday
  const r = shouldSendProteinPing({
    now,
    timezone: "Europe/Samara",
    lastProteinPingDate: null,
    lastDayCloseDate: null,
    eatenProteinG: 50,
    eatenKcal: 1200,
    targetProteinG: 160,
    targetKcal: 2600,
    entries: 2,
  });
  assert.equal(r.send, true);
  assert.equal(r.reason, "protein_low");
  assert.equal(r.localDate, "2026-03-22");
});

test("evening protein ping skips when protein already >= 75%", () => {
  const now = new Date("2026-03-22T16:30:00Z");
  const r = shouldSendProteinPing({
    now,
    timezone: "Europe/Samara",
    eatenProteinG: 130, // 81%
    eatenKcal: 2000,
    targetProteinG: 160,
    targetKcal: 2600,
    entries: 3,
  });
  assert.equal(r.send, false);
  assert.equal(r.reason, "protein_ok");
});

test("evening protein ping skips when day is closed or already sent", () => {
  const now = new Date("2026-03-22T16:30:00Z");
  const closed = shouldSendProteinPing({
    now,
    timezone: "Europe/Samara",
    lastDayCloseDate: "2026-03-22",
    eatenProteinG: 20,
    eatenKcal: 500,
    targetProteinG: 160,
    targetKcal: 2600,
    entries: 1,
  });
  assert.equal(closed.send, false);
  assert.equal(closed.reason, "day_closed");

  const sent = shouldSendProteinPing({
    now,
    timezone: "Europe/Samara",
    lastProteinPingDate: "2026-03-22",
    eatenProteinG: 20,
    eatenKcal: 500,
    targetProteinG: 160,
    targetKcal: 2600,
    entries: 1,
  });
  assert.equal(sent.send, false);
  assert.equal(sent.reason, "already_sent");
});

test("evening protein ping triggers on zero entries", () => {
  const now = new Date("2026-03-22T17:00:00Z"); // 21:00 Samara
  const r = shouldSendProteinPing({
    now,
    timezone: "Europe/Samara",
    eatenProteinG: 0,
    eatenKcal: 0,
    targetProteinG: 160,
    targetKcal: 2600,
    entries: 0,
  });
  assert.equal(r.send, true);
  assert.equal(r.reason, "no_entries");
});

test("sunday morning weight ping triggers when no metric or stale metric", () => {
  // Sunday 09:30 Samara = 05:30 UTC
  const now = new Date("2026-03-22T05:30:00Z");
  const local = localDateTime(now, 240);
  assert.equal(local.weekday, 0); // Sunday
  assert.equal(local.date, "2026-03-22");

  const noMetric = shouldSendWeightPing({ now, timezone: "Europe/Samara", lastWeightPingDate: null, lastBodyMetricAt: null });
  assert.equal(noMetric.send, true);
  assert.equal(noMetric.reason, "no_metric");

  const stale = shouldSendWeightPing({ now, timezone: "Europe/Samara", lastWeightPingDate: null, lastBodyMetricAt: "2026-03-10T06:00:00Z" });
  assert.equal(stale.send, true);
  assert.equal(stale.reason, "stale_metric");

  const recent = shouldSendWeightPing({ now, timezone: "Europe/Samara", lastWeightPingDate: null, lastBodyMetricAt: "2026-03-20T06:00:00Z" });
  assert.equal(recent.send, false);
  assert.equal(recent.reason, "metric_recent");
});

test("weight ping is protected from duplicate same day and only Sunday morning", () => {
  const sunday = new Date("2026-03-22T05:30:00Z");
  const dup = shouldSendWeightPing({ now: sunday, timezone: "Europe/Samara", lastWeightPingDate: "2026-03-22", lastBodyMetricAt: null });
  assert.equal(dup.send, false);
  assert.equal(dup.reason, "already_sent");

  const monday = new Date("2026-03-23T05:30:00Z"); // Monday
  const notSunday = shouldSendWeightPing({ now: monday, timezone: "Europe/Samara", lastWeightPingDate: null, lastBodyMetricAt: null });
  assert.equal(notSunday.send, false);
  assert.equal(notSunday.reason, "outside_window");
});

test("protein ping text is factual and contains remaining amounts", () => {
  const text = buildProteinPingText({ kcal: 1200, protein: 50, entries: 2 }, { kcal: 2600, protein: 160 });
  assert.match(text, /Белок: 50 \/ 160 г/);
  assert.match(text, /осталось 110 г/);
  assert.match(text, /Калории: 1200 \/ 2600/);
  assert.doesNotMatch(text, /молодец|отлично|так держать/i);
});

// ---------- handler auth (integration-lite) ----------

test("cron handler rejects unauthorized requests", async () => {
  const dir = mkdtempSync(join(tmpdir(), "fitbot-cron-"));
  Object.assign(process.env, {
    FIT_BOT_TOKEN: "123456:TEST_TOKEN_TEST_TOKEN_TEST",
    ALLOWED_USER_ID: "1",
    GEMINI_API_KEY: "test-gemini-key",
    DATABASE_URL: `file:${join(dir, "test.db").replace(/\\/g, "/")}`,
    DATABASE_AUTH_TOKEN: "",
    BOT_TZ_OFFSET_MIN: "240",
    CRON_SECRET: "secret123",
  });

  const mod = await import("../api/cron.js");
  const handler = mod.default;

  const mkRes = () => {
    const r: any = { statusCode: 200, body: undefined };
    r.status = (code: number) => { r.statusCode = code; return r; };
    r.json = (body: any) => { r.body = body; return r; };
    r.send = (body: any) => { r.body = body; return r; };
    return r;
  };

  const reqBad: any = { method: "GET", headers: { authorization: "Bearer wrong" }, query: {} };
  const resBad = mkRes();
  await handler(reqBad, resBad);
  assert.equal(resBad.statusCode, 401);

  const reqOk: any = { method: "GET", headers: {}, query: { secret: "secret123" } };
  const resOk = mkRes();
  // will run; may return 200 with empty users
  await handler(reqOk, resOk);
  assert.equal(resOk.statusCode, 200);
  assert.equal(resOk.body?.ok, true);

  // cleanup best-effort (singleton db may stay open on Windows)
  try { rmSync(dir, { recursive: true, force: true }); } catch {}
});
