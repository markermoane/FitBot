import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { Macros } from "./format.js";

type ResvgCtor = typeof import("@resvg/resvg-js").Resvg;
let ResvgClassPromise: Promise<ResvgCtor> | null = null;
async function getResvg(): Promise<ResvgCtor> {
  if (!ResvgClassPromise) {
    ResvgClassPromise = import("@resvg/resvg-js").then((m: any) => m.Resvg as ResvgCtor);
  }
  return ResvgClassPromise;
}

const W = 720;
const H_FULL = 1180;

function esc(s: string): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function clamp(n: number, min: number, max: number) { return Math.max(min, Math.min(max, n)); }

const fontPathCache = new Map<string, string | null>();
let cachedFontFiles: string[] | null = null;

function findFont(name: string): string | null {
  if (fontPathCache.has(name)) return fontPathCache.get(name) ?? null;
  const candidates = [
    resolve(import.meta.dirname, "../assets/fonts/" + name),
    resolve(import.meta.dirname, "../../assets/fonts/" + name),
    resolve(process.cwd(), "assets/fonts/" + name),
    resolve(process.cwd(), "../assets/fonts/" + name),
  ];
  let found: string | null = null;
  for (const p of candidates) { if (existsSync(p)) { found = p; break; } }
  fontPathCache.set(name, found);
  return found;
}

function fontFiles(): string[] {
  if (cachedFontFiles) return cachedFontFiles;
  cachedFontFiles = [findFont("russoone.ttf"), findFont("ptsans-bold.ttf"), findFont("ptsans-regular.ttf")]
    .filter((p): p is string => !!p);
  return cachedFontFiles;
}

const RENDER_WIDTH = 720;

async function renderSvg(svg: string, width = RENDER_WIDTH): Promise<Buffer> {
  const files = fontFiles();
  const Resvg = await getResvg();
  const resvg = new Resvg(svg, {
    fitTo: { mode: "width", value: width },
    font: { fontFiles: files, loadSystemFonts: false, defaultFontFamily: "PT Sans" }
  });
  return Buffer.from(resvg.render().asPng());
}

const C = {
  bg0: "#070B09",
  bg1: "#0E1512",
  panel: "#121A16",
  panel2: "#151F1A",
  line: "#26362D",
  line2: "#31463A",
  lime: "#B4F82B",
  lime2: "#8EDB1F",
  white: "#F4F7F5",
  muted: "#A7B3AC",
  muted2: "#7E8B84",
  amber: "#F59E0B",
  blue: "#38BDF8",
  red: "#EF4444",
};

function defs(height = H_FULL, idPrefix = "card"): string {
  return `<defs>
    <linearGradient id="${idPrefix}-bg" x1="0" y1="0" x2="0.35" y2="1">
      <stop offset="0%" stop-color="#101814"/>
      <stop offset="55%" stop-color="#0A100D"/>
      <stop offset="100%" stop-color="#060908"/>
    </linearGradient>
    <linearGradient id="${idPrefix}-limeH" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="${C.lime}" stop-opacity="0.95"/>
      <stop offset="100%" stop-color="${C.lime2}" stop-opacity="0.65"/>
    </linearGradient>
    <linearGradient id="${idPrefix}-limeV" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${C.lime}" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="${C.lime}" stop-opacity="0.0"/>
    </linearGradient>
    <radialGradient id="${idPrefix}-glowR" cx="85%" cy="20%" r="45%">
      <stop offset="0%" stop-color="${C.lime}" stop-opacity="0.20"/>
      <stop offset="100%" stop-color="${C.lime}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="${idPrefix}-glowL" cx="15%" cy="85%" r="35%">
      <stop offset="0%" stop-color="${C.lime}" stop-opacity="0.10"/>
      <stop offset="100%" stop-color="${C.lime}" stop-opacity="0"/>
    </radialGradient>
    <pattern id="${idPrefix}-grid" x="0" y="0" width="36" height="36" patternUnits="userSpaceOnUse">
      <path d="M 36 0 L 0 0 0 36" fill="none" stroke="#18231D" stroke-width="1"/>
    </pattern>
    <pattern id="${idPrefix}-dots" x="0" y="0" width="18" height="18" patternUnits="userSpaceOnUse">
      <circle cx="1" cy="1" r="1" fill="#1E2D25"/>
    </pattern>
    <filter id="${idPrefix}-shadow" x="-5%" y="-10%" width="110%" height="130%">
      <feDropShadow dx="0" dy="8" stdDeviation="6" flood-color="#000000" flood-opacity="0.35"/>
    </filter>
  </defs>
  <rect width="${W}" height="${height}" fill="url(#${idPrefix}-bg)"/>
  <rect width="${W}" height="${height}" fill="url(#${idPrefix}-grid)" opacity="0.55"/>
  <rect width="${W}" height="${height}" fill="url(#${idPrefix}-glowR)"/>
  <rect width="${W}" height="${height}" fill="url(#${idPrefix}-glowL)"/>
  <rect x="0" y="0" width="${W}" height="4" fill="url(#${idPrefix}-limeH)"/>
  <rect x="0" y="0" width="10" height="${height}" fill="${C.lime}" opacity="0.06"/>
  <rect x="${W-10}" y="0" width="10" height="${height}" fill="${C.lime}" opacity="0.06"/>`;
}

function panel(x:number,y:number,w:number,h:number,opts?:{r?:number;fill?:string;stroke?:string;glow?:boolean}): string {
  const r = opts?.r ?? 18;
  const fill = opts?.fill ?? C.panel;
  const stroke = opts?.stroke ?? C.line;
  const glow = opts?.glow ? `<rect x="${x}" y="${y}" width="${w}" height="3" rx="1.5" fill="${C.lime}" opacity="0.75"/>` : "";
  return `<g filter="url(#card-shadow)"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" stroke="${stroke}" stroke-width="1.2"/></g>
  <rect x="${x+1}" y="${y+1}" width="${w-2}" height="${Math.max(0,h-2)}" rx="${Math.max(0,r-1)}" fill="url(#card-dots)" opacity="0.08"/>
  ${glow}`;
}

function t(x:number,y:number,text:string,size:number,fill=C.white,opts?:{weight?:number;family?:string;anchor?:"start"|"middle"|"end";opacity?:number;ls?:number}): string {
  const weight = opts?.weight ?? 600;
  const family = opts?.family ?? "PT Sans, sans-serif";
  const anchor = opts?.anchor ?? "start";
  const opacity = opts?.opacity ?? 1;
  const ls = opts?.ls != null ? ` letter-spacing="${opts.ls}"` : "";
  return `<text x="${x}" y="${y}" fill="${fill}" font-size="${size}" font-weight="${weight}" font-family="${family}" text-anchor="${anchor}" opacity="${opacity}"${ls}>${esc(text)}</text>`;
}

function badge(x:number,y:number,textStr:string,opts?:{bg?:string;fg?:string;stroke?:string;size?:number;px?:number;py?:number}): string {
  const safe = String(textStr ?? "");
  const size = opts?.size ?? 18;
  const px = opts?.px ?? 12;
  const py = opts?.py ?? 7;
  const bg = opts?.bg ?? "#151F18";
  const fg = opts?.fg ?? C.lime;
  const stroke = opts?.stroke ?? "rgba(180,248,43,0.35)";
  const w = Math.max(52, safe.length * size * 0.62 + px*2);
  const h = size + py*2;
  return `<g>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h/2}" fill="${bg}" stroke="${stroke}" stroke-width="1"/>
    ${t(x+w/2, y+h/2+size*0.35, safe, size, fg, {weight:700, anchor:"middle", ls:1})}
  </g>`;
}

function iconDumbbell(x:number,y:number,color=C.lime): string {
  return `<g transform="translate(${x} ${y})" stroke="${color}" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round">
    <path d="M-18 0h36"/><path d="M-22-6v12"/><path d="M-18-9v18"/><path d="M22-6v12"/><path d="M18-9v18"/>
  </g>`;
}
function iconFlame(x:number,y:number,color=C.lime): string {
  return `<g transform="translate(${x} ${y})" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M2-14c2 5-1 7-3 10-2 3-2 6 0 9 3 4 10 4 13 0 3-4 2-9-1-13-1 3-3 4-5 4 1-4 0-8-4-10z"/>
    <path d="M2 1c1 2 0 3-1 4-1 2 0 4 2 4 2 0 3-2 2-4 0 1-1 2-2 2 0-2 0-4-1-6z" fill="${color}" opacity="0.25"/>
  </g>`;
}
function iconBolt(x:number,y:number,color=C.lime): string {
  return `<g transform="translate(${x} ${y})" fill="${color}" opacity="0.95"><path d="M2-16L-8 2h8l-2 14L12-2H2z"/></g>`;
}
function iconPerson(x:number,y:number,color=C.lime): string {
  return `<g transform="translate(${x} ${y})" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round">
    <circle cx="0" cy="-6" r="5"/><path d="M-10 14c0-6 4-9 10-9s10 3 10 9"/>
  </g>`;
}
function iconTarget(x:number,y:number,color=C.lime): string {
  return `<g transform="translate(${x} ${y})" fill="none" stroke="${color}" stroke-width="2">
    <circle cx="0" cy="0" r="11"/><circle cx="0" cy="0" r="6"/><circle cx="0" cy="0" r="2" fill="${color}"/>
  </g>`;
}
function iconList(x:number,y:number,color=C.lime): string {
  return `<g transform="translate(${x} ${y})" stroke="${color}" stroke-width="2" stroke-linecap="round">
    <line x1="-8" y1="-8" x2="10" y2="-8"/><line x1="-8" y1="0" x2="10" y2="0"/><line x1="-8" y1="8" x2="10" y2="8"/>
    <circle cx="-13" cy="-8" r="1.5" fill="${color}"/><circle cx="-13" cy="0" r="1.5" fill="${color}"/><circle cx="-13" cy="8" r="1.5" fill="${color}"/>
  </g>`;
}
function iconBell(x:number,y:number,color=C.lime): string {
  return `<g transform="translate(${x} ${y})" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M-8 6V-1a8 8 0 0 1 16 0v7l2 3H-10z"/><path d="M-3 11a3 3 0 0 0 6 0"/>
  </g>`;
}
function iconDiamond(x:number,y:number,color=C.lime): string {
  return `<g transform="translate(${x} ${y})" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round">
    <path d="M-10-2  -4-10h8l6 8-10 12z"/><path d="M-10-2h20"/><path d="M0-10l-3 8 3 12 3-12z"/>
  </g>`;
}

function iconCircle(cx:number, cy:number, r:number, iconSvg:string): string {
  return `<g>
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="#101915" stroke="#24362A" stroke-width="1.2"/>
    <circle cx="${cx}" cy="${cy}" r="${r-4}" fill="none" stroke="rgba(180,248,43,0.10)" stroke-width="1"/>
    ${iconSvg}
  </g>`;
}

function progressBar(x:number,y:number,w:number,h:number,value:number,max:number,color=C.lime,id="pb",labelRight=""): string {
  const ratio = max > 0 ? clamp(value/max, 0, 1) : 0;
  const fillW = Math.max(0, Math.round(w*ratio));
  const pct = Math.round(ratio*100);
  return `<g>
    <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h/2}" fill="#0A120E" stroke="#1E2D25" stroke-width="1"/>
    ${fillW>0 ? `<rect x="${x}" y="${y}" width="${fillW}" height="${h}" rx="${h/2}" fill="url(#${id}-limeH)"/>` : ""}
    ${fillW>10 ? `<rect x="${x+2}" y="${y+2}" width="${Math.max(0,fillW-4)}" height="${Math.max(2,h/3)}" rx="${h/3}" fill="#ECFCCB" opacity="0.18"/>` : ""}
    ${labelRight ? t(x+w, y-10, labelRight, 16, C.muted, {anchor:"end", weight:700}) : t(x+w, y-10, `${pct}%`, 16, C.muted, {anchor:"end", weight:700})}
  </g>`;
}

function ring(cx:number, cy:number, r:number, value:number, max:number, color:string, label:string, sub:string): string {
  const ratio = max > 0 ? clamp(value/max, 0, 1) : 0;
  const circ = 2*Math.PI*r;
  const dash = circ*ratio;
  const pct = Math.round(ratio*100);
  return `<g>
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#17221B" stroke-width="14"/>
    <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${color}" stroke-width="14" stroke-linecap="round"
      stroke-dasharray="${dash.toFixed(1)} ${(circ-dash).toFixed(1)}" transform="rotate(-90 ${cx} ${cy})"/>
    <circle cx="${cx}" cy="${cy}" r="${r-18}" fill="#0B120E" stroke="#1C2A22" stroke-width="1"/>
    ${t(cx, cy+2, `${pct}%`, 30, C.white, {weight:700, anchor:"middle", family:"Russo One, PT Sans, sans-serif"})}
    ${t(cx, cy+28, label, 16, C.muted, {weight:700, anchor:"middle"})}
    ${t(cx, cy + r + 36, sub, 20, C.white, {weight:700, anchor:"middle"})}
  </g>`;
}

function logoBlock(x:number,y:number,subtitle:string): string {
  return `<g>
    ${iconCircle(x+28, y+28, 28, iconDumbbell(x+28, y+28, C.lime))}
    ${t(x+70, y+24, "FITBOT", 34, C.white, {weight:700, family:"Russo One, PT Sans, sans-serif", ls:1})}
    ${t(x+70, y+52, ("// " + subtitle).slice(0, 34), 18, C.lime, {weight:700, family:"PT Sans, sans-serif", ls:1})}
  </g>`;
}

export type MainCardInput = {
  name: string;
  age: number | null;
  heightCm: number | null;
  weightKg: number | null;
  goal: string;
  programName?: string | null;
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
  baseWeights?: string | null;
};

function goalLabel(goal: string): string {
  const g = (goal || "").toLowerCase();
  if (g.includes("похуд") || g.includes("cut") || g.includes("суш")) return "ПОХУДЕНИЕ / СУШКА";
  if (g.includes("поддерж") || g.includes("maintain")) return "ПОДДЕРЖАНИЕ ФОРМЫ";
  if (g.includes("рекомп") || g.includes("recomp") || g.includes("тонус")) return "ТОНУС / РЕКОМПОЗИЦИЯ";
  if (g.includes("набор") || g.includes("bulk") || g.includes("масс")) return "НАБОР МАССЫ";
  return (goal || "НЕ ЗАДАНО").toUpperCase();
}

export async function renderMainCardPng(p: MainCardInput): Promise<Buffer> {
  const H = H_FULL;
  const name = (p.name || "Атлет").toUpperCase().slice(0, 20);
  const age = p.age ? `${p.age} лет` : "—";
  const height = p.heightCm ? `${p.heightCm} см` : "—";
  const weight = p.weightKg ? `${p.weightKg} кг` : "—";
  const goal = goalLabel(p.goal);
  const program = (p.programName || "НЕ ЗАДАНО").toUpperCase().slice(0, 34);
  const base = (p.baseWeights || "Добавь базовые веса в профиле").slice(0, 56);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  ${defs(H, "main")}
  ${logoBlock(54, 40, "ПРОФИЛЬ / ЦЕЛИ / ПРОГРЕСС")}
  ${badge(470, 46, "PRO / ACTIVE", {bg:"rgba(180,248,43,0.10)", fg:C.lime, size:18, px:16, py:10, stroke:"rgba(180,248,43,0.45)"})}

  ${panel(54, 150, 612, 220, {glow:true})}
  ${iconCircle(108, 208, 32, iconPerson(108,208,C.lime))}
  ${t(158, 200, "ПРОФИЛЬ", 20, C.muted, {weight:700, ls:1})}
  ${t(158, 252, name, 54, C.lime, {weight:700, family:"Russo One, PT Sans, sans-serif"})}
  ${t(96, 314, `${age}   /   ${height}   /   ${weight}`, 30, C.white, {weight:700})}
  ${t(96, 348, "ТВОИ ДАННЫЕ ДЛЯ РАСЧЁТА", 16, C.muted, {weight:700, ls:1})}

  ${panel(54, 394, 612, 200)}
  ${iconCircle(108, 452, 32, iconTarget(108,452,C.lime))}
  ${t(158, 444, "ПРОГРАММА / ЦЕЛЬ", 20, C.muted, {weight:700, ls:1})}
  ${t(158, 498, program, 40, C.white, {weight:700, family:"Russo One, PT Sans, sans-serif"})}
  ${iconFlame(100, 550, C.amber)}
  ${t(130, 558, goal.slice(0, 34), 28, C.amber, {weight:700})}

  ${panel(54, 618, 612, 230)}
  ${iconCircle(108, 676, 32, iconFlame(108,676,C.lime))}
  ${t(158, 668, "НОРМА КБЖУ", 20, C.muted, {weight:700, ls:1})}
  ${t(158, 752, String(Math.round(p.kcal || 0)), 74, C.lime, {weight:700, family:"Russo One, PT Sans, sans-serif"})}
  ${t(360, 752, "ккал", 30, C.muted, {weight:700})}
  ${t(96, 812, `Б ${Math.round(p.protein||0)} г     Ж ${Math.round(p.fat||0)} г     У ${Math.round(p.carbs||0)} г`, 32, C.white, {weight:700})}

  ${panel(54, 872, 612, 170)}
  ${iconCircle(108, 930, 32, iconDumbbell(108,930,C.lime))}
  ${t(158, 922, "БАЗОВЫЕ ВЕСА", 20, C.muted, {weight:700, ls:1})}
  ${t(96, 982, base, 28, C.white, {weight:700})}
  ${t(96, 1018, "Обновить: кнопка «Профиль»", 18, C.lime, {weight:700, ls:1})}

  ${panel(54, 1066, 612, 84, {fill:"#0C130F"})}
  <g transform="translate(96,1108) skewX(-18)">
    <rect x="0" y="-18" width="18" height="36" fill="${C.lime}" opacity="0.9"/>
    <rect x="26" y="-18" width="18" height="36" fill="${C.lime}" opacity="0.55"/>
    <rect x="52" y="-18" width="18" height="36" fill="${C.lime}" opacity="0.25"/>
  </g>
  ${t(190, 1114, "ВЫЖМИ МАКСИМУМ", 36, C.white, {weight:700, family:"Russo One, PT Sans, sans-serif", ls:1})}
  </svg>`;
  return renderSvg(svg, W);
}

let cachedMainBanner: Promise<Buffer> | null = null;
export async function renderMainBannerPng(): Promise<Buffer> {
  if (!cachedMainBanner) {
    cachedMainBanner = renderMainCardPng({
      name: "ПОЛЬЗОВАТЕЛЬ", age: null, heightCm: null, weightKg: null,
      goal: "ТВОЯ ЦЕЛЬ", programName: null,
      kcal: 0, protein: 0, fat: 0, carbs: 0, baseWeights: null
    });
  }
  return cachedMainBanner!;
}

let cachedMenuBanner: Promise<Buffer> | null = null;
export async function renderMenuBannerPng(): Promise<Buffer> {
  if (cachedMenuBanner) return cachedMenuBanner;
  const H = H_FULL;
  const items = [
    ["01", "Профиль, цель, КБЖУ", iconPerson],
    ["02", "Дневник еды и фото", iconFlame],
    ["03", "Тренировки и прогресс", iconDumbbell],
    ["04", "Планы тренировок", iconList],
    ["05", "Планы питания", iconBolt],
    ["06", "Пинги / подписка / отчёт", iconBell],
  ] as const;
  const rows = items.map(([n, label, iconFn], i) => {
    const y = 300 + i * 118;
    const yy = y + 40;
    return `
      ${panel(54, y, 612, 96, {fill: i%2===0 ? "#111A15" : "#0E1612", stroke: "#223328", r:14})}
      ${iconCircle(104, yy, 26, iconFn(104, yy, C.lime))}
      ${t(150, yy-2, n + "  //", 20, C.lime, {weight:700, family:"Russo One, PT Sans, sans-serif"})}
      ${t(230, yy+2, label, 30, C.white, {weight:700})}
      ${t(640, yy+2, ">", 28, C.muted, {weight:700, anchor:"end"})}`;
  }).join("");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  ${defs(H, "menu")}
  ${logoBlock(54, 40, "ГЛАВНОЕ МЕНЮ")}
  ${badge(520, 46, "COMMANDS", {size:18})}
  ${t(54, 160, "КОМАНДЫ И МЕНЮ", 50, C.white, {weight:700, family:"Russo One, PT Sans, sans-serif"})}
  ${t(54, 200, "Выбери действие кнопкой ниже. Всё управление — без команд.", 22, C.muted, {weight:400})}
  ${t(54, 236, "Быстро, удобно, с телефона.", 22, C.muted, {weight:400})}
  ${rows}
  <g transform="translate(54,1088) skewX(-18)">
    <rect x="0" y="-14" width="14" height="28" fill="${C.lime}" opacity="0.9"/>
    <rect x="20" y="-14" width="14" height="28" fill="${C.lime}" opacity="0.5"/>
    <rect x="40" y="-14" width="14" height="28" fill="${C.lime}" opacity="0.2"/>
  </g>
  ${t(120, 1094, "ГОТОВ К РАБОТЕ", 24, C.lime, {weight:700, ls:1})}
  </svg>`;
  const p = renderSvg(svg, W);
  cachedMenuBanner = p;
  return p;
}

export async function renderCommandHintPng(title: string, instruction: string, template: string): Promise<Buffer> {
  const H = H_FULL;
  const words = String(instruction).split(/\s+/);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? cur + " " + w : w;
    if (next.length > 34) { if (cur) lines.push(cur); cur = w; } else cur = next;
  }
  if (cur) lines.push(cur);
  const instr = lines.slice(0, 6).map((line, i) => t(96, 420 + i * 40, line, 28, C.white, {weight:400})).join("");

  const rawTpl = String(template).split(/\r?\n/).map(x => x.trimEnd()).filter(Boolean);
  const tLines = (rawTpl.length > 1 ? rawTpl : [template]).slice(0, 10);
  const tmpl = tLines.map((line, i) => t(96, 760 + i * 38, line.slice(0, 42), 26, C.lime, {weight:700, family:"PT Sans, sans-serif"})).join("");
  const tmplPanelH = Math.max(260, 120 + tLines.length * 38);

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  ${defs(H, "hint")}
  ${logoBlock(54, 40, "ПОДСКАЗКА")}
  ${badge(560, 46, "HINT", {size:18})}
  ${t(54, 165, (title || "КОМАНДА").toUpperCase().slice(0, 28), 52, C.white, {weight:700, family:"Russo One, PT Sans, sans-serif"})}
  ${t(54, 205, "Просто отправь сообщение в чат", 24, C.muted, {weight:400})}
  ${t(54, 240, "без команды — бот поймёт по контексту.", 24, C.muted, {weight:400})}

  ${panel(54, 290, 612, 300, {glow:true})}
  ${iconCircle(104, 350, 28, iconList(104,350,C.lime))}
  ${t(150, 344, "КАК СДЕЛАТЬ", 20, C.lime, {weight:700, ls:1})}
  ${instr}

  ${panel(54, 620, 612, tmplPanelH, {fill:"#0C130F"})}
  ${iconCircle(104, 680, 28, iconBolt(104,680,C.lime))}
  ${t(150, 674, "ШАБЛОН / ПРИМЕР", 20, C.lime, {weight:700, ls:1})}
  ${tmpl}

  ${t(54, 1120, "Можно просто написать текстом — кнопки не обязательны.", 20, C.muted, {weight:400})}
  </svg>`;
  return renderSvg(svg, W);
}

export type TodayCardInput = {
  dateLabel: string;
  eaten: Macros;
  target: Macros;
  summary: string;
  foods?: string[];
};

export async function renderTodayCardPng(input: TodayCardInput): Promise<Buffer> {
  const H = H_FULL;
  const { eaten, target } = input;
  const kcalPct = target.kcal > 0 ? Math.round((eaten.kcal / target.kcal) * 100) : 0;
  const leftKcal = Math.round(target.kcal - eaten.kcal);
  const leftText = leftKcal >= 0 ? `Осталось ${leftKcal} ккал` : `Перебор ${Math.abs(leftKcal)} ккал`;
  const foods = (input.foods ?? []).slice(0, 6);
  const foodRows = foods.length ? foods.map((f, i) => {
    const y = 976 + i * 38;
    const parts = String(f).split(" — ");
    const name = (parts[0] || f).slice(0, 34);
    const kcal = (parts[1] || "").slice(0, 16);
    return `
      <rect x="54" y="${y-28}" width="612" height="38" rx="10" fill="${i%2===0 ? "#101915" : "#0C1310"}" stroke="#1B2A22" stroke-width="1"/>
      ${t(76, y-2, name, 24, C.white, {weight:400})}
      ${t(646, y-2, kcal, 24, C.lime, {weight:700, anchor:"end"})}`;
  }).join("") : t(76, 950, "Пока нет записей. Отправь фото или текст.", 26, C.muted, {weight:400});

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  ${defs(H, "today")}
  ${logoBlock(54, 36, "ДНЕВНИК ПИТАНИЯ")}
  ${badge(520, 42, input.dateLabel, {size:18})}
  ${t(54, 150, "СЕГОДНЯ // КБЖУ", 52, C.white, {weight:700, family:"Russo One, PT Sans, sans-serif"})}
  ${t(54, 188, "Твой прогресс по калориям и макросам", 24, C.muted, {weight:400})}

  ${panel(54, 230, 612, 220, {glow:true})}
  ${t(90, 272, "КАЛОРИИ", 20, C.muted, {weight:700, ls:1})}
  ${t(90, 360, String(Math.round(eaten.kcal)), 84, C.lime, {weight:700, family:"Russo One, PT Sans, sans-serif"})}
  ${t(300, 360, `/ ${Math.round(target.kcal)} ккал`, 30, C.white, {weight:700})}
  ${t(636, 300, leftText, 24, leftKcal >= 0 ? C.lime : C.amber, {weight:700, anchor:"end"})}
  ${t(636, 360, `${kcalPct}%`, 52, C.white, {weight:700, anchor:"end", family:"Russo One, PT Sans, sans-serif"})}
  ${progressBar(90, 398, 540, 20, eaten.kcal, target.kcal, C.lime, "today")}

  ${panel(54, 474, 612, 130)}
  ${ring(150, 540, 52, eaten.protein, target.protein, C.lime, "БЕЛКИ", `${Math.round(eaten.protein)}/${Math.round(target.protein)} г`)}
  ${t(240, 520, "Белки", 22, C.muted, {weight:700, ls:1})}
  ${t(240, 568, `${Math.round(eaten.protein)} г`, 44, C.white, {weight:700})}
  ${t(420, 568, `из ${Math.round(target.protein)} г`, 24, C.muted, {weight:400})}

  ${panel(54, 618, 612, 130)}
  ${ring(150, 684, 52, eaten.fat, target.fat, C.amber, "ЖИРЫ", `${Math.round(eaten.fat)}/${Math.round(target.fat)} г`)}
  ${t(240, 664, "Жиры", 22, C.muted, {weight:700, ls:1})}
  ${t(240, 712, `${Math.round(eaten.fat)} г`, 44, C.white, {weight:700})}
  ${t(420, 712, `из ${Math.round(target.fat)} г`, 24, C.muted, {weight:400})}

  ${panel(54, 762, 612, 130)}
  ${ring(150, 828, 52, eaten.carbs, target.carbs, C.blue, "УГЛ.", `${Math.round(eaten.carbs)}/${Math.round(target.carbs)} г`)}
  ${t(240, 808, "Углеводы", 22, C.muted, {weight:700, ls:1})}
  ${t(240, 856, `${Math.round(eaten.carbs)} г`, 44, C.white, {weight:700})}
  ${t(420, 856, `из ${Math.round(target.carbs)} г`, 24, C.muted, {weight:400})}

  ${t(54, 940, "ЗА ДЕНЬ", 20, C.muted, {weight:700, ls:1})}
  ${foodRows}
  </svg>`;
  return renderSvg(svg, W);
}

export type ProgressCardInput = {
  dateLabel: string;
  weightKg: number | null;
  prevWeightKg: number | null;
  waistCm: number | null;
  prevWaistCm: number | null;
  exercises: Array<{ name: string; weightKg: number; reps: string }>;
  weightHistory?: Array<{ dateLabel: string; weightKg: number }>;
};

function trendChart(x:number,y:number,w:number,h:number,points:Array<{dateLabel:string;weightKg:number}>,idPrefix:string): string {
  if (points.length < 2) return `
    ${panel(x,y,w,h+80,{fill:"#0C130F"})}
    ${t(x+28,y+44,"ГРАФИК ВЕСА",20,C.muted,{weight:700,ls:1})}
    ${t(x+28,y+110,"Нужно минимум 2 замера",30,C.white,{weight:700})}
    ${t(x+28,y+154,"Пример: вес 82.4 → потом 78",24,C.muted,{weight:400})}`;
  const vals = points.map(p=>p.weightKg);
  const minV = Math.min(...vals), maxV = Math.max(...vals);
  const pad = Math.max(0.6, (maxV-minV)*0.25);
  const lo = minV-pad, hi = maxV+pad;
  const sx = (i:number) => x + (i*(w-40))/(points.length-1) + 20;
  const sy = (v:number) => y + h - ((v-lo)/(hi-lo))*h;
  const coords = points.map((p,i)=>({x:sx(i), y:sy(p.weightKg), ...p}));
  const line = coords.map((p,i)=>`${i===0?"M":"L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
  const area = `${line} L ${coords[coords.length-1].x.toFixed(1)} ${(y+h).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(y+h).toFixed(1)} Z`;
  const grid = [0,0.25,0.5,0.75,1].map(g=>{
    const yy = y + h*g;
    return `<line x1="${x}" y1="${yy.toFixed(1)}" x2="${x+w}" y2="${yy.toFixed(1)}" stroke="#1C2A22" stroke-width="1"/>`;
  }).join("");
  const dots = coords.map((p)=>`
    <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="6" fill="${C.bg0}" stroke="${C.lime}" stroke-width="2"/>
    <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="2.5" fill="${C.lime}"/>
    ${t(p.x, p.y-14, String(p.weightKg), 18, C.white, {weight:700, anchor:"middle"})}
    ${t(p.x, y+h+30, p.dateLabel, 16, C.muted, {weight:400, anchor:"middle"})}
  `).join("");
  return `
    ${panel(x-20,y-50,w+40,h+100,{fill:"#0C130F"})}
    ${t(x+8,y-10,"ГРАФИК ВЕСА",20,C.muted,{weight:700,ls:1})}
    ${t(x+w-8,y-10,"ПОСЛЕДНИЕ ЗАМЕРЫ",16,C.lime,{weight:700,anchor:"end",ls:1})}
    ${grid}
    <path d="${area}" fill="url(#${idPrefix}-limeV)" opacity="0.35"/>
    <path d="${line}" fill="none" stroke="${C.lime}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="${line}" fill="none" stroke="#ECFCCB" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" opacity="0.45"/>
    ${dots}`;
}

export async function renderProgressCardPng(input: ProgressCardInput): Promise<Buffer> {
  const H = H_FULL;
  const dw = input.weightKg != null && input.prevWeightKg != null ? Math.round((input.weightKg - input.prevWeightKg) * 10) / 10 : null;
  const deltaText = dw == null ? "НЕТ ДАННЫХ" : `${dw > 0 ? "+" : ""}${dw} кг`;
  const deltaColor = dw == null ? C.muted : (dw <= 0 ? C.lime : C.amber);
  const waistDelta = (input.waistCm != null && input.prevWaistCm != null) ? Math.round((input.waistCm - input.prevWaistCm) * 10) / 10 : null;
  const waistDeltaText = waistDelta == null ? "Нет прошлого замера" : `${waistDelta > 0 ? "+" : ""}${waistDelta} см к прошлому`;
  const exercises = (input.exercises ?? []).slice(0, 6);
  const exRows = exercises.length ? exercises.map((ex, i) => {
    const y = 960 + i * 46;
    return `
      ${panel(54, y-30, 612, 40, {fill: i%2===0 ? "#101915" : "#0C1310", r:10, stroke:"#1B2A22"})}
      ${iconDumbbell(88, y-10, C.lime)}
      ${t(118, y-2, ex.name.slice(0, 28), 26, C.white, {weight:700})}
      ${t(520, y-2, `${ex.weightKg} кг`, 26, C.lime, {weight:700, anchor:"end"})}
      ${t(646, y-2, ex.reps, 22, C.muted, {weight:700, anchor:"end"})}`;
  }).join("") : t(88, 980, "Пока нет силовых. Пример: жим 80 5х5", 26, C.muted, {weight:400});

  const weightText = input.weightKg != null ? String(input.weightKg) : "—";
  const weightFont = weightText.length >= 5 ? 64 : 84;
  const weightUnitX = Math.round(86 + weightText.length * weightFont * 0.6 + 12);
  const waistText = input.waistCm != null ? String(input.waistCm) : "—";
  const waistFont = waistText.length >= 4 ? 64 : 74;
  const waistUnitX = 404 + Math.round(waistText.length * waistFont * 0.6 + 12);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  ${defs(H, "prog")}
  ${logoBlock(54, 36, "ПРОГРЕСС")}
  ${badge(520, 42, input.dateLabel, {size:18})}
  ${t(54, 150, "ПРОГРЕСС // ЗАМЕРЫ", 52, C.white, {weight:700, family:"Russo One, PT Sans, sans-serif"})}
  ${t(54, 188, "Вес, талия и силовые — на одном экране", 24, C.muted, {weight:400})}

  ${panel(54, 230, 300, 210, {glow:true})}
  ${t(86, 274, "ТЕКУЩИЙ ВЕС", 20, C.muted, {weight:700, ls:1})}
  ${t(86, 360, weightText, weightFont, C.lime, {weight:700, family:"Russo One, PT Sans, sans-serif"})}
  ${t(weightUnitX, 360, "кг", 30, C.muted, {weight:700})}
  ${badge(86, 386, deltaText, {bg: deltaColor === C.lime ? "rgba(180,248,43,0.12)" : "rgba(245,158,11,0.12)", fg: deltaColor, stroke: deltaColor, size:18})}

  ${panel(372, 230, 294, 210)}
  ${t(404, 274, "ТАЛИЯ", 20, C.muted, {weight:700, ls:1})}
  ${t(404, 360, waistText, waistFont, C.white, {weight:700, family:"Russo One, PT Sans, sans-serif"})}
  ${t(waistUnitX, 360, "см", 30, C.muted, {weight:700})}
  ${t(404, 410, waistDeltaText.slice(0, 24), 20, C.muted, {weight:400})}

  ${trendChart(74, 520, 572, 260, input.weightHistory || [], "prog")}

  ${t(54, 920, "ПОСЛЕДНИЕ СИЛОВЫЕ", 20, C.muted, {weight:700, ls:1})}
  ${exRows}
  </svg>`;
  return renderSvg(svg, W);
}

export async function renderPingsCardPng(input: { enabled: boolean; timezone: string }): Promise<Buffer> {
  const H = H_FULL;
  const status = input.enabled ? "ВКЛЮЧЕНЫ" : "ВЫКЛЮЧЕНЫ";
  const statusColor = input.enabled ? C.lime : C.amber;
  const tz = input.timezone || "Europe/Samara";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  ${defs(H, "pings")}
  ${logoBlock(54, 40, "ПИНГИ")}
  ${badge(560, 46, "REMINDERS", {size:18})}
  ${t(54, 165, "ПИНГИ // НАПОМИНАНИЯ", 50, C.white, {weight:700, family:"Russo One, PT Sans, sans-serif"})}
  ${t(54, 205, "Мягкие напоминания, чтобы не выпадать из режима.", 24, C.muted, {weight:400})}

  ${panel(54, 260, 612, 300, {glow:true})}
  ${iconCircle(112, 330, 34, iconBell(112,330,C.lime))}
  ${t(164, 320, "СТАТУС", 20, C.muted, {weight:700, ls:1})}
  ${t(164, 400, status, 60, statusColor, {weight:700, family:"Russo One, PT Sans, sans-serif"})}
  ${t(100, 470, "Часовой пояс:", 26, C.muted, {weight:400})}
  ${t(290, 470, tz, 26, C.white, {weight:700})}
  ${t(100, 520, "Включить/выключить — кнопкой ниже", 22, C.lime, {weight:700})}

  ${panel(54, 590, 612, 240)}
  ${iconCircle(112, 660, 30, iconBolt(112,660,C.lime))}
  ${t(164, 652, "РАСПИСАНИЕ", 20, C.muted, {weight:700, ls:1})}
  ${t(100, 730, "Вечерний пинг (вода/еда)", 28, C.white, {weight:700})}
  ${t(100, 770, "20:00–22:30   Europe/Samara (UTC+4)", 24, C.lime, {weight:700})}
  ${t(100, 810, "Утренний пинг", 28, C.white, {weight:700})}
  ${t(100, 850, "09:00–12:00   Europe/Samara (UTC+4)", 24, C.amber, {weight:700})}

  ${panel(54, 860, 612, 240, {fill:"#0C130F"})}
  ${t(100, 920, "КОГДА ПРИХОДЯТ", 20, C.lime, {weight:700, ls:1})}
  ${t(100, 970, "Только если за окно не было", 28, C.white, {weight:400})}
  ${t(100, 1010, "активности: еда / вес / запись / шаг.", 28, C.white, {weight:400})}
  ${t(100, 1060, "Не спамим — только мягкое напоминание.", 24, C.muted, {weight:400})}
  </svg>`;
  return renderSvg(svg, W);
}

export async function renderSubscriptionCardPng(input: { status: string; line1: string; line2: string; line3: string; price: string }): Promise<Buffer> {
  const H = H_FULL;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  ${defs(H, "sub")}
  ${logoBlock(54, 40, "ПОДПИСКА")}
  ${badge(580, 46, "PRO", {size:18})}
  ${t(54, 165, "ПОДПИСКА // PRO", 52, C.white, {weight:700, family:"Russo One, PT Sans, sans-serif"})}
  ${t(54, 205, "Доступ к AI-трекеру, лимитам и аналитике", 24, C.muted, {weight:400})}

  ${panel(54, 260, 612, 220, {glow:true})}
  ${iconCircle(112, 330, 34, iconDiamond(112,330,C.lime))}
  ${t(164, 312, "СТАТУС", 20, C.muted, {weight:700, ls:1})}
  ${t(164, 390, (input.status || "СТАТУС").toUpperCase().slice(0, 28), 50, C.white, {weight:700, family:"Russo One, PT Sans, sans-serif"})}
  ${t(164, 440, (input.line1 || "").slice(0, 52), 26, C.muted, {weight:400})}

  ${panel(54, 510, 612, 260)}
  ${t(100, 560, "ЦЕНА", 20, C.muted, {weight:700, ls:1})}
  ${t(100, 640, input.price || "250 ⭐ / 390 ₽", 56, C.lime, {weight:700, family:"Russo One, PT Sans, sans-serif"})}
  ${t(100, 690, "30 дней PRO-доступа", 30, C.white, {weight:700})}
  ${t(100, 736, "AI-лимит увеличен: 30 запросов/день", 24, C.muted, {weight:400})}

  ${panel(54, 800, 612, 260)}
  ${t(100, 850, "ЧТО ВКЛЮЧЕНО", 20, C.muted, {weight:700, ls:1})}
  ${iconFlame(108, 900, C.lime)} ${t(136, 908, "Фото/текст еды с КБЖУ", 28, C.white, {weight:400})}
  ${iconDumbbell(108, 954, C.lime)} ${t(136, 962, "Планы тренировок и питания", 28, C.white, {weight:400})}
  ${iconBolt(108, 1008, C.lime)} ${t(136, 1016, "Разбор и чёткий план", 28, C.white, {weight:400})}

  ${t(54, 1100, (input.line2 || "").slice(0, 60), 22, C.white, {weight:700})}
  ${t(54, 1138, (input.line3 || "").slice(0, 70), 20, C.muted, {weight:400})}
  </svg>`;
  return renderSvg(svg, W);
}

let cachedSupportBanner: Promise<Buffer> | null = null;
export async function renderSupportCardPng(): Promise<Buffer> {
  if (cachedSupportBanner) return cachedSupportBanner;
  const H = H_FULL;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  ${defs(H, "sup")}
  ${logoBlock(54, 40, "ПОДДЕРЖКА")}
  ${badge(540, 46, "SUPPORT", {size:18})}
  ${t(54, 165, "ПОДДЕРЖКА // FAQ", 52, C.white, {weight:700, family:"Russo One, PT Sans, sans-serif"})}
  ${t(54, 205, "Быстрые ответы и связь с админом", 24, C.muted, {weight:400})}

  ${panel(54, 260, 612, 240, {glow:true})}
  ${iconCircle(112, 330, 30, iconList(112,330,C.lime))}
  ${t(164, 322, "КАК ЗАПИСАТЬ ЕДУ", 20, C.lime, {weight:700, ls:1})}
  ${t(100, 390, "Просто напиши текстом:", 28, C.white, {weight:400})}
  ${t(100, 432, "«гречка 200г и курица 150г»", 30, C.lime, {weight:700})}
  ${t(100, 474, "или отправь фото блюда. Бот сам посчитает КБЖУ.", 24, C.muted, {weight:400})}

  ${panel(54, 530, 612, 200)}
  ${iconCircle(112, 600, 30, iconBolt(112,600,C.lime))}
  ${t(164, 592, "КАК УДАЛИТЬ ЗАПИСЬ", 20, C.lime, {weight:700, ls:1})}
  ${t(100, 660, "Открой «Удалить еду» и выбери запись.", 28, C.white, {weight:400})}
  ${t(100, 700, "Можно также командой /del_food", 24, C.muted, {weight:400})}

  ${panel(54, 760, 612, 200)}
  ${iconCircle(112, 830, 30, iconDiamond(112,830,C.lime))}
  ${t(164, 822, "КАК РАБОТАЕТ ПОДПИСКА", 20, C.lime, {weight:700, ls:1})}
  ${t(100, 890, "Пробный период: 3 дня / 15 AI-запросов.", 28, C.white, {weight:400})}
  ${t(100, 930, "PRO: 30 дней, до 30 AI-запросов/день.", 26, C.muted, {weight:400})}

  ${panel(54, 990, 612, 140, {fill:"#0C130F"})}
  ${t(100, 1040, "НУЖНА ПОМОЩЬ", 20, C.lime, {weight:700, ls:1})}
  ${t(100, 1086, "Нажми «Написать в поддержку» и отправь вопрос.", 26, C.white, {weight:700})}
  </svg>`;
  const p = renderSvg(svg, W);
  cachedSupportBanner = p;
  return p;
}

let cachedGuideCard: Promise<Buffer> | null = null;
export async function renderGuideCardPng(): Promise<Buffer> {
  if (cachedGuideCard) return cachedGuideCard;
  const H = H_FULL;
  const rows = [
    ["1", "🍽", "ЗАПИСЬ ЕДЫ", "Фото тарелки или текст:", "«гречка 150г и 2 яйца»"],
    ["2", "🏋️", "ТРЕНИРОВКИ", "Пиши подходы в чат:", "«жим 80 8 8 7»"],
    ["3", "⚖️", "ВЕС / ЗАМЕРЫ", "Просто напиши:", "«вес 82.5»"],
    ["4", "📊", "ИТОГИ ДНЯ", "«Сегодня» → «🌙 Закрыть день»", "ИИ разберёт рацион"],
    ["5", "🧠", "ИИ-ТРЕНЕР", "Вопросы по технике и питанию", "отдельная вкладка"],
  ];
  const body = rows.map((r, i) => {
    const y = 330 + i * 150;
    return `
      ${panel(54, y, 612, 132, {fill: i % 2 === 0 ? "#111A15" : "#0E1612", stroke: "#223328", r:16})}
      ${badge(78, y + 18, r[0], {bg:"rgba(180,248,43,0.12)", fg:C.lime, stroke:"rgba(180,248,43,0.35)", size:18})}
      ${t(150, y + 48, `${r[2]}  ${r[1]}`, 28, C.white, {weight:700, family:"Russo One, PT Sans, sans-serif"})}
      ${t(150, y + 84, r[3], 22, C.muted, {weight:400})}
      ${t(150, y + 114, r[4], 22, C.lime, {weight:700})}
    `;
  }).join("\n");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  ${defs(H, "guide")}
  ${logoBlock(54, 40, "ГАЙД / СТАРТ")}
  ${badge(560, 46, "GUIDE", {size:18})}

  ${t(54, 165, "КАК ПОЛЬЗОВАТЬСЯ", 52, C.white, {weight:700, family:"Russo One, PT Sans, sans-serif"})}
  ${t(54, 205, "5 простых шагов, чтобы получить результат", 24, C.muted, {weight:400})}
  ${t(54, 240, "Ничего сложного — просто пиши в чат.", 24, C.muted, {weight:400})}

  ${body}

  ${panel(54, 1095, 612, 56, {fill:"#0C130F", r:14})}
  ${t(360, 1132, "ГЛАВНОЕ: ОТПРАВЬ ФОТО ЕДЫ ИЛИ ТЕКСТ", 20, C.lime, {weight:700, anchor:"middle", ls:1})}
  </svg>`;
  cachedGuideCard = renderSvg(svg, W);
  return cachedGuideCard;
}

export async function renderAiCoachCardPng(): Promise<Buffer> {
  const H = H_FULL;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  ${defs(H, "aicoach")}
  ${logoBlock(54, 40, "AI COACH")}
  ${badge(540, 46, "PERSONAL", {size:18})}

  ${t(54, 165, "AI-ТРЕНЕР", 58, C.white, {weight:700, family:"Russo One, PT Sans, sans-serif"})}
  ${t(54, 210, "Персональные ответы по фитнесу,", 26, C.muted, {weight:400})}
  ${t(54, 244, "тренировкам, питанию и восстановлению.", 26, C.muted, {weight:400})}

  ${panel(54, 290, 612, 300, {glow:true})}
  ${iconCircle(112, 360, 34, iconBolt(112, 360, C.lime))}
  ${t(164, 352, "ЧТО МОЖНО СПРОСИТЬ", 20, C.lime, {weight:700, ls:1})}
  ${t(100, 430, "• Как улучшить технику упражнения", 30, C.white, {weight:400})}
  ${t(100, 478, "• Что есть, чтобы добрать КБЖУ", 30, C.white, {weight:400})}
  ${t(100, 526, "• Как составить план под твою цель", 30, C.white, {weight:400})}
  ${t(100, 574, "• Сон, восстановление, добавки", 30, C.white, {weight:400})}

  ${panel(54, 620, 612, 220, {fill:C.panel2})}
  ${t(100, 676, "ПРИМЕР", 20, C.lime, {weight:700, ls:1})}
  ${t(100, 736, "«Составь мне рацион на 2500 ккал»,", 28, C.white, {weight:400})}
  ${t(100, 776, "«Как правильно делать жим лёжа?»,", 28, C.white, {weight:400})}
  ${t(100, 816, "«Что сделать, если болит плечо?»", 28, C.white, {weight:400})}

  ${panel(54, 870, 612, 180, {fill:"#0C130F"})}
  ${t(100, 926, "ВАЖНО", 20, C.amber, {weight:700, ls:1})}
  ${t(100, 980, "Отвечаю только по фитнесу, тренировкам", 26, C.white, {weight:400})}
  ${t(100, 1018, "и питанию. Оффтоп — не моя тема.", 26, C.white, {weight:400})}

  ${t(54, 1115, "Напиши вопрос сообщением — отвечу здесь.", 24, C.lime, {weight:700})}
  </svg>`;
  return renderSvg(svg, W);
}

export type PlanPage = { title: string; lines: string[] };
export type PlanBlock = { title: string; lines: string[] };

export function compactPlanBlocks(planText: string): PlanBlock[] {
  const src = String(planText ?? "").replace(/\r\n/g, "\n").trim();
  if (!src) return [{ title: "ПЛАН", lines: ["План пока не задан.", "Нажми «⚡ Сгенерировать ИИ» или «💾 Запомнить свой»."] }];

  const rawLines = src.split("\n").map(l => l.replace(/\s+$/g, ""));
  const headingRe = /^\s*(день\s*\d+|day\s*\d+|завтрак|обед|ужин|перекус|полдник|при[её]м(?:\s*пищи)?\s*\d*|тренировка\s*\d*|понедельник|вторник|среда|четверг|пятница|суббота|воскресенье)(?=[\s:]|$|[—–-])/i;
  const junkLineRe = /^(?:тренер\s*:|coach\s*:|цель\s*:|комментарий\s*:|пояснение\s*:|важно\s*:|примечание\s*:|общие рекомендации|рекомендации\s*:|разминка\s*:|заминка\s*:)/i;
  const dropHeadingRe = /^(?:день\s*отдыха|отдых|rest\s*day|продукты\s+и\s+граммовк\w*|products?\s+and\s+grams?)(?=[\s:]|$|[—–-])/i;
  const sections: Array<{ title: string; lines: string[] }> = [];
  let cur: { title: string; lines: string[] } | null = null;
  let sawHeading = false;

  for (const line of rawLines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (!sawHeading && junkLineRe.test(trimmed)) continue;
    const isHeading = headingRe.test(trimmed) || (/^[^:]{2,60}:$/.test(trimmed) && trimmed.length <= 60);
    if (isHeading) {
      const title = trimmed.replace(/:$/, "").trim();
      if (dropHeadingRe.test(title)) { cur = null; sawHeading = true; continue; }
      if (cur && cur.lines.length) sections.push(cur);
      cur = { title, lines: [] };
      sawHeading = true;
    } else {
      if (!sawHeading && /^(\*\*|#+|[-=]{3,})/.test(trimmed)) continue;
      if (junkLineRe.test(trimmed) && !sawHeading) continue;
      if (!cur) cur = { title: "ПЛАН", lines: [] };
      if (dropHeadingRe.test(trimmed)) continue;
      cur.lines.push(trimmed);
    }
  }
  if (cur && cur.lines.length) sections.push(cur);
  if (!sections.length) {
    const fallback = rawLines.map(x => x.trim()).filter(Boolean).filter(x => !junkLineRe.test(x)).slice(0, 20);
    sections.push({ title: "ПЛАН", lines: fallback.length ? fallback : [src.slice(0, 300)] });
  }

  const normalize = (t: string) => t
    .replace(/^[-*•]\s*/, "")
    .replace(/\s+/g, " ")
    .replace(/\s*[—–]\s*/g, " — ")
    .trim();
  const isMeta = (t: string) => /^(?:подход\w*|повтор\w*|отдых|rir|rpe|вес|темп|примечани\w*|коммент\w*|замен\w*|техника|rest)\b/i.test(t.replace(/^[-*•]\s*/, ""));
  const isItem = (t: string) => /^(?:\d+[.)]|[-*•])\s+/.test(t);

  const compacted: PlanBlock[] = [];
  for (const sec of sections) {
    if (dropHeadingRe.test(sec.title)) continue;
    const out: string[] = [];
    for (let i = 0; i < sec.lines.length; i++) {
      const line = normalize(sec.lines[i]);
      if (!line) continue;
      if (/^(продукты\s+и\s+граммовк\w*|products?\s+and\s+grams?)$/i.test(line)) continue;
      if (!isItem(sec.lines[i].trim()) && out.length && isMeta(line)) {
        const prev = out[out.length - 1];
        const sep = /[—–-]\s*$/.test(prev) ? " " : " — ";
        out[out.length - 1] = `${prev}${sep}${line}`.replace(/\s+/g, " ").trim();
        continue;
      }
      if (!isItem(sec.lines[i].trim()) && out.length && !/^(калории|кбжу|итого|белк|жир|углев|общий)\b/i.test(line) && line.length < 90) {
        out[out.length - 1] = `${out[out.length - 1]} ${line}`.replace(/\s+/g, " ").trim();
        continue;
      }
      out.push(line);
    }
    const cleaned = out.filter(Boolean);
    if (!cleaned.length) continue;
    compacted.push({ title: sec.title, lines: cleaned });
  }
  return compacted.length ? compacted : [{ title: "ПЛАН", lines: ["План пока не задан."] }];
}

// Backward-compatible alias for older imports.
export function splitPlanIntoPages(planText: string): PlanPage[] {
  const blocks = compactPlanBlocks(planText);
  return blocks.map(b => ({ title: b.title, lines: b.lines }));
}

function wrapText(text: string, maxChars: number): string[] {
  const raw = String(text ?? "").trim();
  if (!raw) return [""];
  const words = raw.split(/\s+/);
  const out: string[] = [];
  let cur = words[0] || "";
  for (let i = 1; i < words.length; i++) {
    const w = words[i];
    if ((cur + " " + w).length <= maxChars) cur += " " + w;
    else { out.push(cur); cur = w; }
  }
  out.push(cur);
  return out;
}

type RenderPlanOpts = { kind: "train" | "food"; blocks: PlanBlock[]; pageIndex?: number; totalPages?: number };

function estimatePlanHeight(blocks: PlanBlock[]): number {
  const maxChars = 46;
  const lineH = 29;
  const titleFontH = 42;
  const sectionGap = 12;
  let h = 220;
  for (const b of blocks) {
    h += titleFontH;
    for (const line of b.lines) h += wrapText(line, maxChars).length * lineH;
    h += sectionGap;
  }
  return h + 60;
}

async function renderPlanCardPngInternal(input: RenderPlanOpts): Promise<Buffer> {
  const blocks = input.blocks;
  const isTrain = input.kind === "train";
  const accent = isTrain ? C.lime : C.blue;
  const accentSoft = isTrain ? "rgba(180,248,43,0.12)" : "rgba(56,189,248,0.12)";
  const accentStroke = isTrain ? "rgba(180,248,43,0.35)" : "rgba(56,189,248,0.35)";
  const title = isTrain ? "ПЛАН ТРЕНИРОВОК" : "ПЛАН ПИТАНИЯ";
  const pageIndex = input.pageIndex ?? 0;
  const totalPages = input.totalPages ?? 1;
  const subtitle = totalPages > 1
    ? (isTrain ? "Все упражнения, подходы и RIR — на карточках" : "Все приёмы пищи и КБЖУ — на карточках")
    : (isTrain ? "Все дни и упражнения на одной карточке" : "Все приёмы пищи на одной карточке");

  const contentX = 54;
  const maxChars = 46;
  const lineH = 29;
  const fontSize = 22;
  const titleFont = 25;
  const sectionGap = 12;

  type RLine = { kind: "title" | "text"; text: string };
  const rlines: RLine[] = [];
  for (const b of blocks) {
    rlines.push({ kind: "title", text: b.title.toUpperCase() });
    for (const line of b.lines) {
      const wrapped = wrapText(line, maxChars);
      for (const w of wrapped) rlines.push({ kind: "text", text: w });
    }
    rlines.push({ kind: "text", text: "" });
  }

  const H = H_FULL; // strict fullscreen mobile card
  let body = "";
  let cursorY = 210;
  for (const l of rlines) {
    if (cursorY > H - 56) break;
    if (l.kind === "title") {
      body += `<text x="${contentX}" y="${cursorY + 24}" font-size="${titleFont}" fill="${accent}" font-family="Russo One, PT Sans, sans-serif" font-weight="700">${esc(l.text)}</text>\n`;
      cursorY += 42;
    } else if (l.text === "") {
      cursorY += sectionGap;
    } else {
      const isBullet = /^\s*(?:[-•*]|\d+[.)])\s+/.test(l.text);
      const x = contentX + (isBullet ? 8 : 0);
      body += `<text x="${x}" y="${cursorY + 20}" font-size="${fontSize}" fill="${C.white}" font-family="PT Sans, sans-serif" font-weight="400">${esc(l.text)}</text>\n`;
      cursorY += lineH;
    }
  }

  const badgeText = totalPages > 1 ? `${pageIndex + 1} / ${totalPages}` : "PLAN";

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  ${defs(H, isTrain ? `plantr${pageIndex}` : `planfd${pageIndex}`)}
  ${logoBlock(54, 34, isTrain ? "ТРЕНИРОВКИ" : "ПИТАНИЕ")}
  ${badge(560, 40, badgeText, {size:16, bg:accentSoft, fg:accent, stroke:accentStroke})}
  ${t(54, 128, title, 50, C.white, {weight:700, family:"Russo One, PT Sans, sans-serif"})}
  ${t(54, 160, subtitle, 22, C.muted, {weight:400})}
  ${panel(40, 180, 640, Math.max(200, H - 220), {fill:C.panel2, stroke:accentStroke})}
  <rect x="40" y="180" width="6" height="${Math.max(200, H - 220)}" rx="3" fill="${accent}" opacity="0.9"/>
  ${body}
  </svg>`;
  return renderSvg(svg, W);
}

function splitBlocksForCards(blocks: PlanBlock[]): PlanBlock[][] {
  if (!blocks.length) return [[{ title: "ПЛАН", lines: ["План пока не задан."] }]];
  const total = estimatePlanHeight(blocks);
  const shouldSplit = blocks.length >= 4 || (total > H_FULL - 20 && blocks.length > 1);
  if (!shouldSplit) return [blocks];

  let bestIdx = Math.ceil(blocks.length / 2);
  let bestDiff = Number.POSITIVE_INFINITY;
  for (let i = 1; i < blocks.length; i++) {
    const h1 = estimatePlanHeight(blocks.slice(0, i));
    const h2 = estimatePlanHeight(blocks.slice(i));
    const overflowPenalty = (h1 > H_FULL ? (h1 - H_FULL) * 5 : 0) + (h2 > H_FULL ? (h2 - H_FULL) * 5 : 0);
    const diff = Math.abs(h1 - h2) + overflowPenalty;
    if (diff < bestDiff) { bestDiff = diff; bestIdx = i; }
  }
  const left = blocks.slice(0, bestIdx);
  const right = blocks.slice(bestIdx);
  if (!right.length) return [left];
  return [left, right];
}

export async function renderPlanCardsPng(input: { kind: "train" | "food"; planText?: string | null }): Promise<Buffer[]> {
  const blocks = compactPlanBlocks(String(input.planText ?? ""));
  const chunks = splitBlocksForCards(blocks);
  const out: Buffer[] = [];
  for (let i = 0; i < chunks.length; i++) {
    out.push(await renderPlanCardPngInternal({ kind: input.kind, blocks: chunks[i], pageIndex: i, totalPages: chunks.length }));
  }
  return out;
}

export async function renderPlanCardPng(input: { kind: "train" | "food"; planText?: string | null }): Promise<Buffer> {
  const cards = await renderPlanCardsPng(input);
  return cards[0];
}

export function trimCaption(text: string, max = 1024): string {
  const s = String(text ?? "");
  if (s.length <= max) return s;
  let cut = s.slice(0, max - 1);
  const lastNl = cut.lastIndexOf("\n");
  if (lastNl > 120) cut = cut.slice(0, lastNl);
  const lt = cut.lastIndexOf("<");
  const gt = cut.lastIndexOf(">");
  if (lt > gt) cut = cut.slice(0, lt);
  return cut.trimEnd() + "…";
}
