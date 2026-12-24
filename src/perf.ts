export type PerfSnapshot = {
  requestStartedAtMs: number;
  lastWebhookMs: number;
  lastInitDbMs: number;
  lastHandlerMs: number;
  lastTelegramApiMs: number;
  lastTelegramApiCalls: number;
  lastDbQueryMs: number;
  lastDbQueryCount: number;
  dbQueries: number;
  updatedAt: string;
};

const perf: PerfSnapshot = {
  requestStartedAtMs: 0,
  lastWebhookMs: 0,
  lastInitDbMs: 0,
  lastHandlerMs: 0,
  lastTelegramApiMs: 0,
  lastTelegramApiCalls: 0,
  lastDbQueryMs: 0,
  lastDbQueryCount: 0,
  dbQueries: 0,
  updatedAt: "",
};

export function getPerfSnapshot(): PerfSnapshot {
  return { ...perf };
}

export function markRequestStart() {
  perf.requestStartedAtMs = performance.now();
}

export function resetRequestPerf() {
  perf.lastInitDbMs = 0;
  perf.lastHandlerMs = 0;
  perf.lastTelegramApiMs = 0;
  perf.lastTelegramApiCalls = 0;
  perf.lastDbQueryMs = 0;
  perf.lastDbQueryCount = 0;
  perf.dbQueries = 0;
}

export function setPerf<K extends keyof PerfSnapshot>(key: K, value: PerfSnapshot[K]) {
  (perf as any)[key] = value;
}

export function addTelegramApiMs(ms: number) {
  perf.lastTelegramApiMs += ms;
  perf.lastTelegramApiCalls += 1;
}

export function addDbQueryMs(ms: number) {
  perf.lastDbQueryMs += ms;
  perf.lastDbQueryCount += 1;
  perf.dbQueries = perf.lastDbQueryCount;
}
