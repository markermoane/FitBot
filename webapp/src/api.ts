import type { Dashboard, Metric, FoodEntry, TodaySummary } from "./types";

const TOKEN_KEY = "fitbot_app_token";

export function getToken(): string {
  return localStorage.getItem(TOKEN_KEY) || "";
}
export function setToken(token: string) {
  localStorage.setItem(TOKEN_KEY, token);
}
export function clearToken() {
  localStorage.removeItem(TOKEN_KEY);
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers = new Headers(init.headers || {});
  if (!headers.has("Content-Type") && init.body) headers.set("Content-Type", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const res = await fetch(path, { ...init, headers });
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { error: "invalid_json", raw: text }; }
  if (!res.ok) {
    const msg = data?.error || `http_${res.status}`;
    throw new Error(msg);
  }
  return data as T;
}

export const api = {
  auth(code: string) {
    return request<{ token: string; userId: string }>("/api/app?action=auth", {
      method: "POST",
      body: JSON.stringify({ code })
    });
  },
  dashboard() {
    return request<Dashboard>("/api/app?action=dashboard");
  },
  addMetric(payload: { weight_kg: number; waist_cm?: number | null }) {
    return request<{ ok: boolean; metrics: Metric[] }>("/api/app?action=metric", {
      method: "POST",
      body: JSON.stringify(payload)
    });
  },
  coach(question: string) {
    return request<{ answer: string; remaining: number | null }>("/api/app?action=coach", {
      method: "POST",
      body: JSON.stringify({ question })
    });
  },
  paySbp() {
    return request<{ confirmationUrl: string }>("/api/app?action=pay_sbp", {
      method: "POST",
      body: JSON.stringify({})
    });
  },
  addFood(description: string) {
    return request<{ ok: boolean; todayFood: FoodEntry[]; todaySummary: TodaySummary }>("/api/app?action=food_add", {
      method: "POST",
      body: JSON.stringify({ description })
    });
  }
};
