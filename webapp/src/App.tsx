import React, { useEffect, useMemo, useRef, useState } from "react";
import { api, clearToken, getToken, setToken } from "./api";
import type { Dashboard, FoodEntry, Metric, TodaySummary, Workout } from "./types";

type Tab = "progress" | "coach" | "nutrition";

type ChatMsg = { role: "user" | "assistant"; text: string };

const DEMO: Dashboard = {
  profile: {
    userId: "demo",
    name: "Демо",
    sex: "male",
    age: 28,
    heightCm: 180,
    weightKg: 82.4,
    goal: "recomp",
    activity: "moderate",
    timezone: "Europe/Samara",
    targets: { kcal: 2400, protein: 170, fat: 75, carbs: 260 }
  },
  billing: {
    isAdmin: false,
    hasSubscription: false,
    subscriptionUntil: null,
    trialUntil: new Date(Date.now() + 2 * 86400000).toISOString(),
    trialUsed: 3,
    trialLimit: 15,
    dailyAiDate: null,
    dailyAiCount: 0,
    dailyAiLimit: 30
  },
  todaySummary: { date: new Date().toISOString().slice(0, 10), kcal: 1640, protein: 118, fat: 52, carbs: 165, entries: 4, targetKcal: 2400, targetProtein: 170, targetFat: 75, targetCarbs: 260 },
  todayFood: [
    { id: 1, description: "Омлет из 3 яиц + тост", grams: 280, kcal: 420, protein: 28, fat: 24, carbs: 22, created_at: new Date().toISOString() },
    { id: 2, description: "Гречка с курицей", grams: 350, kcal: 560, protein: 48, fat: 12, carbs: 62, created_at: new Date().toISOString() },
    { id: 3, description: "Йогурт греческий", grams: 200, kcal: 190, protein: 20, fat: 6, carbs: 14, created_at: new Date().toISOString() },
    { id: 4, description: "Яблоко + кофе с молоком", grams: 260, kcal: 470, protein: 22, fat: 10, carbs: 67, created_at: new Date().toISOString() }
  ],
  metrics: Array.from({ length: 12 }).map((_, i) => {
    const d = new Date(); d.setDate(d.getDate() - (11 - i) * 2);
    return { id: i + 1, weightKg: Number((84.8 - i * 0.22 + (i % 3 === 0 ? 0.25 : 0)).toFixed(1)), waistCm: Number((86.5 - i * 0.18).toFixed(1)), createdAt: d.toISOString() };
  }),
  workouts: [
    { exercise: "Жим лёжа", weightKg: 80, reps: [8, 8, 7], tonnage: 1840, createdAt: new Date().toISOString() },
    { exercise: "Присед", weightKg: 100, reps: [6, 6, 6], tonnage: 1800, createdAt: new Date(Date.now() - 86400000).toISOString() },
    { exercise: "Тяга блока", weightKg: 65, reps: [10, 10, 9], tonnage: 1885, createdAt: new Date(Date.now() - 2 * 86400000).toISOString() }
  ]
};

function fmtDate(iso: string) {
  try {
    const d = new Date(iso);
    return d.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" });
  } catch { return iso.slice(5, 10); }
}
function fmtDateTime(iso: string) {
  try { return new Date(iso).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); }
  catch { return iso; }
}
function clamp(n: number, a: number, b: number) { return Math.max(a, Math.min(b, n)); }

function goalLabel(goal: string) {
  const g = goal.toLowerCase();
  if (g.includes("cut") || g.includes("похуд") || g.includes("суш")) return "Сушка";
  if (g.includes("bulk") || g.includes("масс")) return "Набор";
  return "Рекомпозиция";
}

function billingLabel(d: Dashboard) {
  const b = d.billing;
  if (!b) return { text: "Статус не найден", tone: "muted" as const };
  if (b.isAdmin) return { text: "Админ / PRO", tone: "ok" as const };
  if (b.hasSubscription) return { text: `PRO до ${fmtDate(b.subscriptionUntil || "")}`, tone: "ok" as const };
  if (b.trialUntil && Date.parse(b.trialUntil) > Date.now()) return { text: `Триал до ${fmtDate(b.trialUntil)}`, tone: "warn" as const };
  return { text: "Без подписки", tone: "muted" as const };
}

function StatCard({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="card p-4">
      <div className="text-xs uppercase tracking-[0.18em] text-muted">{label}</div>
      <div className="mt-2 text-2xl font-semibold text-white">{value}</div>
      {hint ? <div className="mt-1 text-xs text-muted">{hint}</div> : null}
    </div>
  );
}

function ProgressChart({ metrics }: { metrics: Metric[] }) {
  const data = [...metrics]
    .filter(m => Number.isFinite(m.weightKg))
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
    .slice(-30);

  if (data.length < 2) {
    return (
      <div className="card p-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-sm font-medium text-white">Динамика веса и талии</div>
            <div className="mt-1 text-xs text-muted">Добавь ещё замеры, чтобы появился график</div>
          </div>
          <div className="h-2 w-2 rounded-full bg-lime shadow-[0_0_16px_rgba(180,248,43,0.9)]" />
        </div>
        <div className="mt-5 h-40 rounded-2xl border border-dashed border-line bg-[#0D100F] flex items-center justify-center text-sm text-muted">
          Пока мало данных
        </div>
      </div>
    );
  }

  const W = 720;
  const H = 280;
  const pad = { l: 42, r: 18, t: 18, b: 34 };
  const innerW = W - pad.l - pad.r;
  const innerH = H - pad.t - pad.b;

  const weights = data.map(d => d.weightKg);
  const waists = data.map(d => d.waistCm).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const minW = Math.min(...weights) - 0.8;
  const maxW = Math.max(...weights) + 0.8;
  const minWaist = waists.length ? Math.min(...waists) - 1 : 60;
  const maxWaist = waists.length ? Math.max(...waists) + 1 : 100;

  const x = (i: number) => pad.l + (i * innerW) / Math.max(1, data.length - 1);
  const yW = (v: number) => pad.t + innerH - ((v - minW) / Math.max(0.1, maxW - minW)) * innerH;
  const yWaist = (v: number) => pad.t + innerH - ((v - minWaist) / Math.max(0.1, maxWaist - minWaist)) * innerH;

  const weightPath = data.map((d, i) => `${i === 0 ? "M" : "L"} ${x(i).toFixed(1)} ${yW(d.weightKg).toFixed(1)}`).join(" ");
  const waistPoints = data.map((d, i) => (typeof d.waistCm === "number" ? { i, v: d.waistCm } : null)).filter(Boolean) as { i: number; v: number }[];
  const waistPath = waistPoints.map((p, idx) => `${idx === 0 ? "M" : "L"} ${x(p.i).toFixed(1)} ${yWaist(p.v).toFixed(1)}`).join(" ");

  const yTicks = [0, 1, 2, 3].map(t => minW + ((maxW - minW) * t) / 3);

  return (
    <div className="card p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-sm font-medium text-white">Динамика веса и талии</div>
          <div className="mt-1 text-xs text-muted">Последние {data.length} замеров</div>
        </div>
        <div className="flex items-center gap-3 text-[11px] text-muted">
          <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-lime" />Вес</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-[#7DD3FC]" />Талия</span>
        </div>
      </div>

      <div className="mt-4 overflow-hidden rounded-2xl bg-[#0D100F] border border-line">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block">
          {yTicks.map((t, i) => {
            const yy = yW(t);
            return (
              <g key={i}>
                <line x1={pad.l} x2={W - pad.r} y1={yy} y2={yy} stroke="#1E2522" strokeDasharray="4 4" />
                <text x={8} y={yy + 4} fill="#7E8883" fontSize="11">{t.toFixed(1)}</text>
              </g>
            );
          })}
          {data.map((d, i) => {
            const show = i === 0 || i === data.length - 1 || i % Math.ceil(data.length / 5) === 0;
            if (!show) return null;
            return <text key={i} x={x(i)} y={H - 10} textAnchor="middle" fill="#7E8883" fontSize="11">{fmtDate(d.createdAt)}</text>;
          })}
          {waistPath ? <path d={waistPath} fill="none" stroke="#7DD3FC" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" /> : null}
          <path d={weightPath} fill="none" stroke="#B4F82B" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          {data.map((d, i) => (
            <g key={i}>
              <circle cx={x(i)} cy={yW(d.weightKg)} r="3.5" fill="#B4F82B" />
              {typeof d.waistCm === "number" ? <circle cx={x(i)} cy={yWaist(d.waistCm)} r="3" fill="#7DD3FC" /> : null}
            </g>
          ))}
        </svg>
      </div>
    </div>
  );
}

function LoginScreen({ onLoggedIn, onDemo }: { onLoggedIn: () => void; onDemo: () => void }) {
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const clean = code.replace(/\D/g, "").slice(0, 6);
    if (clean.length !== 6) { setError("Введи 6-значный код из Telegram-бота"); return; }
    setLoading(true); setError("");
    try {
      const r = await api.auth(clean);
      setToken(r.token);
      onLoggedIn();
    } catch (err: any) {
      setError(err?.message === "invalid_code" ? "Код не подошёл. Проверь и попробуй снова." : "Не удалось войти. Попробуй ещё раз.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-bg px-4 py-8 flex items-center justify-center">
      <div className="w-full max-w-md">
        <div className="mb-8">
          <div className="inline-flex items-center gap-2 rounded-full border border-lime/20 bg-lime/10 px-3 py-1 text-xs text-lime">
            <span className="h-1.5 w-1.5 rounded-full bg-lime" />
            FitBot Mobile
          </div>
          <h1 className="mt-5 text-4xl font-semibold tracking-tight text-white">Твой фитнес.<br /><span className="text-lime">В одном месте.</span></h1>
          <p className="mt-3 text-sm leading-6 text-muted">Войди по коду из Telegram-бота, чтобы видеть прогресс, КБЖУ и общаться с ИИ-тренером.</p>
        </div>

        <div className="card p-5 shadow-glow">
          <form onSubmit={submit} className="space-y-4">
            <div>
              <label className="mb-2 block text-sm text-muted">Код из команды /app</label>
              <input
                className="input text-center text-2xl tracking-[0.35em] font-semibold"
                inputMode="numeric"
                placeholder="000000"
                value={code}
                onChange={e => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              />
            </div>
            {error ? <div className="rounded-2xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-200">{error}</div> : null}
            <button className="btn-primary w-full" type="submit" disabled={loading}>
              {loading ? "Входим..." : "Войти"}
            </button>
          </form>

          <div className="my-4 flex items-center gap-3">
            <div className="h-px flex-1 bg-line" />
            <span className="text-xs text-muted">или</span>
            <div className="h-px flex-1 bg-line" />
          </div>

          <button className="btn-secondary w-full" onClick={onDemo}>Посмотреть демо-режим</button>
        </div>

        <div className="mt-5 text-xs leading-5 text-muted">
          Где взять код: открой Telegram-бота FitBot и отправь команду <span className="text-white">/app</span>.
        </div>
      </div>
    </div>
  );
}

function TopBar({ title, subtitle, onLogout, demo }: { title: string; subtitle?: string; onLogout: () => void; demo: boolean }) {
  return (
    <div className="sticky top-0 z-20 border-b border-line/80 bg-bg/90 backdrop-blur">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-10 w-10 rounded-2xl bg-lime flex items-center justify-center text-black font-black text-sm shadow-[0_0_24px_rgba(180,248,43,0.25)]">FB</div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <div className="text-sm font-semibold text-white truncate">{title}</div>
              {demo ? <span className="rounded-full bg-lime/10 border border-lime/20 px-2 py-0.5 text-[10px] text-lime">ДЕМО</span> : null}
            </div>
            {subtitle ? <div className="text-xs text-muted truncate">{subtitle}</div> : null}
          </div>
        </div>
        <button onClick={onLogout} className="text-xs text-muted hover:text-white transition px-2 py-2">
          {demo ? "Выйти из демо" : "Выйти"}
        </button>
      </div>
    </div>
  );
}

function MacroPill({ label, value, target }: { label: string; value: number; target: number | null }) {
  const pct = target && target > 0 ? clamp((value / target) * 100, 0, 160) : 0;
  return (
    <div className="rounded-2xl bg-[#0D100F] border border-line p-3">
      <div className="flex items-end justify-between gap-2">
        <div className="text-xs text-muted">{label}</div>
        <div className="text-xs text-muted">{target ? `${Math.round(value)}/${target}` : Math.round(value)}</div>
      </div>
      <div className="mt-2 h-1.5 rounded-full bg-[#1A201D] overflow-hidden">
        <div className="h-full rounded-full bg-lime" style={{ width: `${Math.min(100, pct)}%` }} />
      </div>
    </div>
  );
}

export default function App() {
  const [token, setTokenState] = useState<string>(() => getToken());
  const [demo, setDemo] = useState(false);
  const [tab, setTab] = useState<Tab>("progress");
  const [data, setData] = useState<Dashboard | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [weightInput, setWeightInput] = useState("");
  const [waistInput, setWaistInput] = useState("");
  const [savingMetric, setSavingMetric] = useState(false);
  const [metricMsg, setMetricMsg] = useState("");

  const [chat, setChat] = useState<ChatMsg[]>([
    { role: "assistant", text: "Привет! Я ИИ-тренер FitBot. Спрашивай про тренировки, питание, восстановление и прогресс." }
  ]);
  const [question, setQuestion] = useState("");
  const [coachLoading, setCoachLoading] = useState(false);
  const [remaining, setRemaining] = useState<number | null>(null);

  const [foodText, setFoodText] = useState("");
  const [foodLoading, setFoodLoading] = useState(false);
  const [foodMsg, setFoodMsg] = useState("");
  const [payLoading, setPayLoading] = useState(false);

  const chatEndRef = useRef<HTMLDivElement>(null);

  const activeData = demo ? data ?? DEMO : data;

  useEffect(() => {
    if (!token || demo) return;
    let cancelled = false;
    setLoading(true);
    setError("");
    api.dashboard()
      .then((d) => { if (!cancelled) { setData(d); const last = d.metrics[0]; if (last) setWeightInput(String(last.weightKg)); } })
      .catch((e: any) => {
        if (cancelled) return;
        if (String(e?.message) === "unauthorized") {
          clearToken(); setTokenState(""); setError("Сессия истекла. Войди снова по коду из /app.");
        } else {
          setError("Не удалось загрузить данные. Проверь интернет или попробуй позже.");
        }
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [token, demo]);

  useEffect(() => { chatEndRef.current?.scrollIntoView({ behavior: "smooth" }); }, [chat, coachLoading]);

  function logout() {
    clearToken();
    setTokenState("");
    setDemo(false);
    setData(null);
    setChat([{ role: "assistant", text: "Привет! Я ИИ-тренер FitBot. Спрашивай про тренировки, питание, восстановление и прогресс." }]);
    setRemaining(null);
    setError("");
  }

  function enterDemo() {
    setDemo(true);
    setData(DEMO);
    setWeightInput(String(DEMO.metrics[0]?.weightKg ?? DEMO.profile.weightKg));
    setRemaining(2);
    setTab("progress");
  }

  async function submitMetric(e: React.FormEvent) {
    e.preventDefault();
    const weight = Number(weightInput.replace(",", "."));
    const waist = waistInput.trim() ? Number(waistInput.replace(",", ".")) : null;
    if (!Number.isFinite(weight) || weight < 20 || weight > 400) { setMetricMsg("Введи корректный вес."); return; }
    if (waist !== null && (!Number.isFinite(waist) || waist < 30 || waist > 300)) { setMetricMsg("Некорректная талия."); return; }
    setSavingMetric(true); setMetricMsg("");
    try {
      if (demo) {
        const next: Metric = { id: Date.now(), weightKg: weight, waistCm: waist, createdAt: new Date().toISOString() };
        setData(d => {
          const base = d ?? DEMO;
          return { ...base, metrics: [next, ...base.metrics].slice(0, 30), profile: { ...base.profile, weightKg: weight } };
        });
        setMetricMsg("Замер сохранён (демо).");
      } else {
        const r = await api.addMetric({ weight_kg: weight, waist_cm: waist });
        setData(d => d ? { ...d, metrics: r.metrics, profile: { ...d.profile, weightKg: weight } } : d);
        setMetricMsg("Замер сохранён.");
      }
      setWaistInput("");
    } catch {
      setMetricMsg("Не удалось сохранить замер.");
    } finally {
      setSavingMetric(false);
    }
  }

  async function sendQuestion(text: string) {
    const q = text.trim();
    if (!q || coachLoading) return;
    setChat(c => [...c, { role: "user", text: q }]);
    setQuestion("");
    setCoachLoading(true);
    try {
      if (demo) {
        await new Promise(r => setTimeout(r, 700));
        const answer = demoCoachAnswer(q);
        setChat(c => [...c, { role: "assistant", text: answer }]);
        setRemaining(r => (r === null ? null : Math.max(0, r - 1)));
      } else {
        const r = await api.coach(q);
        setChat(c => [...c, { role: "assistant", text: r.answer }]);
        setRemaining(r.remaining);
      }
    } catch (e: any) {
      const msg = String(e?.message || "");
      if (msg === "limit_reached") {
        setChat(c => [...c, { role: "assistant", text: "Лимит на сегодня исчерпан (2 вопроса в день для бесплатного режима). Оформи PRO, чтобы общаться с тренером без ограничений." }]);
        setRemaining(0);
      } else if (msg === "unauthorized") {
        clearToken(); setTokenState(""); setDemo(false);
      } else {
        setChat(c => [...c, { role: "assistant", text: "Не удалось получить ответ. Попробуй ещё раз чуть позже." }]);
      }
    } finally {
      setCoachLoading(false);
    }
  }

  async function submitFood(e: React.FormEvent) {
    e.preventDefault();
    const text = foodText.trim();
    if (!text || foodLoading) return;
    setFoodLoading(true); setFoodMsg("");
    try {
      if (demo) {
        const entry: FoodEntry = { id: Date.now(), description: text, grams: null, kcal: 0, protein: 0, fat: 0, carbs: 0, created_at: new Date().toISOString() };
        setData(d => {
          const base = d ?? DEMO;
          return { ...base, todayFood: [...base.todayFood, entry], todaySummary: { ...base.todaySummary, entries: base.todaySummary.entries + 1 } };
        });
        setFoodMsg("Добавлено в демо (без расчёта КБЖУ). В реальном режиме еду лучше логировать через бота.");
      } else {
        const r = await api.addFood(text);
        setData(d => d ? { ...d, todayFood: r.todayFood, todaySummary: { ...d.todaySummary, ...r.todaySummary } } : d);
        setFoodMsg("Запись добавлена.");
      }
      setFoodText("");
    } catch {
      setFoodMsg("Не удалось добавить запись.");
    } finally {
      setFoodLoading(false);
    }
  }

  async function paySbp() {
    if (demo) { window.alert("В демо-режиме оплата не запускается. Войди по коду из /app."); return; }
    setPayLoading(true);
    try {
      const r = await api.paySbp();
      window.location.href = r.confirmationUrl;
    } catch {
      window.alert("Не удалось создать платёж. Попробуй позже.");
    } finally {
      setPayLoading(false);
    }
  }

  if (!token && !demo) {
    return <LoginScreen onLoggedIn={() => { setTokenState(getToken()); setDemo(false); }} onDemo={enterDemo} />;
  }

  const d = activeData;
  const name = d?.profile.name || "Атлет";
  const status = d ? billingLabel(d) : { text: "", tone: "muted" as const };

  return (
    <div className="min-h-screen bg-bg pb-24">
      <TopBar title={`Привет, ${name}`} subtitle={d ? `${goalLabel(d.profile.goal)} · ${d.profile.weightKg} кг` : "Загружаем профиль..."} onLogout={logout} demo={demo} />

      <main className="mx-auto max-w-5xl px-4 py-5 space-y-4">
        {error ? <div className="rounded-2xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-200">{error}</div> : null}
        {loading && !d ? (
          <div className="card p-8 text-center text-muted">Загружаем данные...</div>
        ) : d ? (
          <>
            {tab === "progress" ? <ProgressTab d={d} weightInput={weightInput} setWeightInput={setWeightInput} waistInput={waistInput} setWaistInput={setWaistInput} onSaveMetric={submitMetric} savingMetric={savingMetric} metricMsg={metricMsg} /> : null}
            {tab === "coach" ? <CoachTab chat={chat} question={question} setQuestion={setQuestion} onSend={sendQuestion} loading={coachLoading} remaining={remaining} isPro={!!d.billing?.hasSubscription || !!d.billing?.isAdmin} chatEndRef={chatEndRef} /> : null}
            {tab === "nutrition" ? <NutritionTab d={d} foodText={foodText} setFoodText={setFoodText} onAddFood={submitFood} foodLoading={foodLoading} foodMsg={foodMsg} onPay={paySbp} payLoading={payLoading} status={status} /> : null}
          </>
        ) : null}
      </main>

      <nav className="fixed bottom-0 left-0 right-0 z-30 border-t border-line/80 bg-[#090B0A]/95 backdrop-blur">
        <div className="mx-auto grid max-w-5xl grid-cols-3 gap-2 px-4 py-3">
          <TabBtn active={tab === "progress"} onClick={() => setTab("progress")} label="Прогресс" icon="📈" />
          <TabBtn active={tab === "coach"} onClick={() => setTab("coach")} label="ИИ-тренер" icon="🤖" />
          <TabBtn active={tab === "nutrition"} onClick={() => setTab("nutrition")} label="Питание" icon="🥗" />
        </div>
      </nav>
    </div>
  );
}

function TabBtn({ active, onClick, label, icon }: { active: boolean; onClick: () => void; label: string; icon: string }) {
  return (
    <button onClick={onClick} className={`rounded-2xl px-3 py-2.5 text-center transition ${active ? "bg-lime text-black shadow-[0_0_20px_rgba(180,248,43,0.18)]" : "bg-card2 text-muted border border-line hover:text-white"}`}>
      <div className="text-base leading-none">{icon}</div>
      <div className="mt-1 text-[11px] font-medium">{label}</div>
    </button>
  );
}

function ProgressTab({ d, weightInput, setWeightInput, waistInput, setWaistInput, onSaveMetric, savingMetric, metricMsg }: {
  d: Dashboard;
  weightInput: string; setWeightInput: (v: string) => void;
  waistInput: string; setWaistInput: (v: string) => void;
  onSaveMetric: (e: React.FormEvent) => void;
  savingMetric: boolean; metricMsg: string;
}) {
  const latest = d.metrics[0];
  const currentWeight = latest?.weightKg ?? d.profile.weightKg;
  const prev = d.metrics[1];
  const delta = prev ? Number((currentWeight - prev.weightKg).toFixed(1)) : null;
  const remainingKcal = d.todaySummary.targetKcal != null ? Math.round(d.todaySummary.targetKcal - d.todaySummary.kcal) : null;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <StatCard label="Текущий вес" value={`${currentWeight.toFixed(1)} кг`} hint={delta == null ? "Первый замер" : `${delta > 0 ? "+" : ""}${delta} кг к прошлому`} />
        <StatCard label="Цель КБЖУ" value={d.todaySummary.targetKcal ? `${d.todaySummary.targetKcal}` : "—"} hint={d.profile.targets ? `Б ${d.profile.targets.protein} · Ж ${d.profile.targets.fat} · У ${d.profile.targets.carbs}` : "Заполни профиль в боте"} />
        <div className="col-span-2 sm:col-span-1">
          <StatCard label="Остаток калорий" value={remainingKcal == null ? "—" : `${remainingKcal} ккал`} hint={remainingKcal != null && remainingKcal < 0 ? "Сегодня выше цели" : "На сегодня"} />
        </div>
      </div>

      <ProgressChart metrics={d.metrics} />

      <div className="card p-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-sm font-medium text-white">Быстрый замер</div>
            <div className="mt-1 text-xs text-muted">Вес — обязательно, талия — по желанию</div>
          </div>
          <div className="rounded-full bg-lime/10 border border-lime/20 px-2.5 py-1 text-[11px] text-lime">1 тап</div>
        </div>
        <form onSubmit={onSaveMetric} className="mt-4 grid grid-cols-2 gap-3">
          <input className="input" inputMode="decimal" placeholder="Вес, кг" value={weightInput} onChange={e => setWeightInput(e.target.value)} />
          <input className="input" inputMode="decimal" placeholder="Талия, см" value={waistInput} onChange={e => setWaistInput(e.target.value)} />
          <button type="submit" disabled={savingMetric} className="btn-primary col-span-2">
            {savingMetric ? "Сохраняем..." : "Сохранить замер"}
          </button>
        </form>
        {metricMsg ? <div className="mt-3 text-sm text-muted">{metricMsg}</div> : null}
      </div>

      <div className="card p-5">
        <div className="text-sm font-medium text-white">Последние тренировки</div>
        <div className="mt-3 space-y-2">
          {d.workouts.length === 0 ? <div className="text-sm text-muted">Пока нет записей. Логируй тренировки в боте.</div> : d.workouts.slice(0, 8).map((w, i) => (
            <div key={i} className="flex items-center justify-between gap-3 rounded-2xl bg-[#0D100F] border border-line px-3 py-3">
              <div className="min-w-0">
                <div className="text-sm text-white truncate">{w.exercise}</div>
                <div className="text-xs text-muted mt-0.5">{fmtDateTime(w.createdAt)}</div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-sm text-lime font-medium">{w.weightKg} кг</div>
                <div className="text-xs text-muted">{w.reps.join(" / ")}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function CoachTab({ chat, question, setQuestion, onSend, loading, remaining, isPro, chatEndRef }: {
  chat: ChatMsg[]; question: string; setQuestion: (v: string) => void;
  onSend: (text: string) => void; loading: boolean; remaining: number | null; isPro: boolean;
  chatEndRef: React.RefObject<HTMLDivElement>;
}) {
  const suggestions = [
    "Как пробить плато в жиме?",
    "Сколько белка нужно на сушке?",
    "Как разогнаться после перерыва?"
  ];

  return (
    <div className="space-y-4">
      <div className="card p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-sm font-medium text-white">ИИ-тренер</div>
            <div className="mt-1 text-xs text-muted">Отвечает по тренировкам, питанию и восстановлению</div>
          </div>
          <div className={`rounded-full px-3 py-1 text-[11px] border ${isPro || remaining === null ? "bg-lime/10 border-lime/20 text-lime" : remaining > 0 ? "bg-[#0D100F] border-line text-muted" : "bg-red-500/10 border-red-500/20 text-red-200"}`}>
            {isPro || remaining === null ? "Безлимит" : `Осталось сегодня: ${remaining}`}
          </div>
        </div>

        <div className="mt-4 h-[46vh] min-h-[320px] overflow-y-auto rounded-2xl bg-[#0D100F] border border-line p-3 space-y-3">
          {chat.map((m, i) => (
            <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-6 whitespace-pre-wrap ${m.role === "user" ? "bg-lime text-black rounded-br-md" : "bg-card2 border border-line text-[#E8ECE9] rounded-bl-md"}`}>
                {m.text}
              </div>
            </div>
          ))}
          {loading ? (
            <div className="flex justify-start">
              <div className="rounded-2xl rounded-bl-md bg-card2 border border-line px-4 py-3 text-sm text-muted">Думаю...</div>
            </div>
          ) : null}
          <div ref={chatEndRef} />
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          {suggestions.map((s) => (
            <button key={s} onClick={() => onSend(s)} className="rounded-full border border-line bg-card2 px-3 py-2 text-xs text-muted hover:text-white hover:border-lime/30 transition">
              {s}
            </button>
          ))}
        </div>

        <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); onSend(question); }}>
          <input className="input flex-1" placeholder="Спроси тренера..." value={question} onChange={e => setQuestion(e.target.value)} />
          <button type="submit" className="btn-primary px-5" disabled={loading || !question.trim()}>
            →
          </button>
        </form>
      </div>
    </div>
  );
}

function NutritionTab({ d, foodText, setFoodText, onAddFood, foodLoading, foodMsg, onPay, payLoading, status }: {
  d: Dashboard;
  foodText: string; setFoodText: (v: string) => void;
  onAddFood: (e: React.FormEvent) => void;
  foodLoading: boolean; foodMsg: string;
  onPay: () => void; payLoading: boolean;
  status: { text: string; tone: "ok" | "warn" | "muted" };
}) {
  const t = d.todaySummary;
  return (
    <div className="space-y-4">
      <div className="card p-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-sm font-medium text-white">Питание за сегодня</div>
            <div className="mt-1 text-xs text-muted">{t.date}</div>
          </div>
          <div className="text-right">
            <div className="text-lg font-semibold text-lime">{t.kcal} <span className="text-sm text-muted font-normal">ккал</span></div>
            <div className="text-xs text-muted">из {t.targetKcal ?? "—"}</div>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2">
          <MacroPill label="Белки" value={t.protein} target={t.targetProtein} />
          <MacroPill label="Жиры" value={t.fat} target={t.targetFat} />
          <MacroPill label="Углеводы" value={t.carbs} target={t.targetCarbs} />
        </div>
      </div>

      <div className="card p-5">
        <div className="text-sm font-medium text-white">Быстро добавить еду</div>
        <div className="mt-1 text-xs text-muted">Запиши, что съел. Точный расчёт КБЖУ можно сделать в Telegram-боте.</div>
        <form onSubmit={onAddFood} className="mt-4 flex gap-2">
          <input className="input flex-1" placeholder="Например: творог 200 г и банан" value={foodText} onChange={e => setFoodText(e.target.value)} />
          <button type="submit" className="btn-primary px-5" disabled={foodLoading || !foodText.trim()}>
            {foodLoading ? "..." : "+"}
          </button>
        </form>
        {foodMsg ? <div className="mt-3 text-sm text-muted">{foodMsg}</div> : null}
      </div>

      <div className="card p-5">
        <div className="text-sm font-medium text-white">Съедено сегодня</div>
        <div className="mt-3 space-y-2">
          {d.todayFood.length === 0 ? <div className="text-sm text-muted">Пока пусто. Добавь первый приём пищи.</div> : d.todayFood.map((f, i) => (
            <div key={f.id ?? i} className="flex items-center justify-between gap-3 rounded-2xl bg-[#0D100F] border border-line px-3 py-3">
              <div className="min-w-0">
                <div className="text-sm text-white truncate">{f.description}</div>
                <div className="text-xs text-muted mt-0.5">{f.grams ? `${Math.round(f.grams)} г · ` : ""}Б {Math.round(f.protein)} / Ж {Math.round(f.fat)} / У {Math.round(f.carbs)}</div>
              </div>
              <div className="text-sm text-lime font-medium shrink-0">{Math.round(f.kcal)} ккал</div>
            </div>
          ))}
        </div>
      </div>

      <div className="card p-5 border-lime/20">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-lime/10 border border-lime/20 px-2.5 py-1 text-[11px] text-lime">FitBot PRO</div>
            <div className="mt-3 text-lg font-semibold text-white">Больше контроля. Меньше рутины.</div>
            <div className="mt-2 text-sm leading-6 text-muted">Безлимитный ИИ-тренер, полный разбор прогресса и спокойствие за свой план.</div>
            <div className="mt-3 text-xs text-muted">Статус: <span className={status.tone === "ok" ? "text-lime" : status.tone === "warn" ? "text-yellow-300" : "text-white"}>{status.text}</span></div>
          </div>
          <div className="text-right shrink-0">
            <div className="text-2xl font-semibold text-white">390 ₽</div>
            <div className="text-xs text-muted">в месяц</div>
          </div>
        </div>
        <button onClick={onPay} disabled={payLoading} className="btn-primary w-full mt-5">
          {payLoading ? "Создаём платёж..." : "Оформить PRO по СБП"}
        </button>
        <div className="mt-3 text-[11px] text-muted">Оплата откроется в браузере через СБП.</div>
      </div>
    </div>
  );
}

function demoCoachAnswer(q: string): string {
  const t = q.toLowerCase();
  if (t.includes("жим") || t.includes("плато")) {
    return "Чтобы пробить плато в жиме: 1) оставь 1–2 повтора в запасе в тяжёлых подходах; 2) добавь объём через вариант (пауза-жим или жим гантелей) 2×8–10; 3) следи за прогрессией нагрузки по неделям (+1–2 повтора или +2.5 кг). Если вес стоит 3 недели — сделай разгрузку на 20–30% и вернись к прогрессии.";
  }
  if (t.includes("белк") || t.includes("сушк")) {
    return "На сушке ориентир по белку: 1.8–2.2 г на кг веса тела. При весе 82 кг это примерно 150–180 г белка в день. Делёж по приёмам пищи: 25–40 г белка на каждый приём, так проще держать сытость и восстановление.";
  }
  return "Хороший вопрос. Базовый принцип: прогрессия нагрузки + достаточный белок + сон 7–8 часов. Если хочешь, уточни цель (сушка/масса/рекомпозиция) и текущие цифры — дам более точный план.";
}
