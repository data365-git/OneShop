// Sana filtri tezkor tanlovlari (Bugun, hafta, oy, kvartal, yil). Toshkent vaqti (UTC+5).
// Sof funksiyalar: filters.tsx va testlar shu yerdan oladi.

export interface FilterDates {
  from: string;
  to: string;
}
export const NO_DATES: FilterDates = { from: "", to: "" };

// Toshkent vaqti bo'yicha bugungi sana (UTC+5, yozgi vaqt yo'q)
export function tashkentToday(now = new Date()): Date {
  return new Date(now.getTime() + 5 * 3600_000);
}
const iso = (d: Date) => d.toISOString().slice(0, 10);
const pad = (n: number) => String(n).padStart(2, "0");

export function datePreset(kind: "today" | "week" | "month", now = new Date()): FilterDates {
  const t = tashkentToday(now);
  const today = iso(t);
  if (kind === "today") return { from: today, to: today };
  if (kind === "week") {
    const monday = new Date(t);
    monday.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
    return { from: iso(monday), to: today };
  }
  return { from: `${today.slice(0, 8)}01`, to: today };
}

/** Kvartal (1-4): 1-yanvar...31-mart va hokazo. To'liq chorak (kelajak kunlari ham kiradi) */
export function quarterRange(year: number, quarter: 1 | 2 | 3 | 4): FilterDates {
  const m1 = (quarter - 1) * 3 + 1;
  const m3 = m1 + 2;
  const lastDay = new Date(Date.UTC(year, m3, 0)).getUTCDate();
  return { from: `${year}-${pad(m1)}-01`, to: `${year}-${pad(m3)}-${pad(lastDay)}` };
}

export function yearRange(year: number): FilterDates {
  return { from: `${year}-01-01`, to: `${year}-12-31` };
}

/** Joriy yil (Toshkent) */
export function currentYear(now = new Date()): number {
  return tashkentToday(now).getUTCFullYear();
}

/** Tanlangan oraliq qaysi kvartalga to'liq to'g'ri keladi (yo'q bo'lsa null) */
export function matchQuarter(v: FilterDates): { year: number; quarter: 1 | 2 | 3 | 4 } | null {
  const y = Number(v.from.slice(0, 4));
  if (!y || !v.from || !v.to) return null;
  for (const q of [1, 2, 3, 4] as const) {
    const r = quarterRange(y, q);
    if (r.from === v.from && r.to === v.to) return { year: y, quarter: q };
  }
  return null;
}

export function matchYear(v: FilterDates): number | null {
  const y = Number(v.from.slice(0, 4));
  if (!y) return null;
  const r = yearRange(y);
  return r.from === v.from && r.to === v.to ? y : null;
}

/** Oraliq to'g'rimi: "dan" "gacha"dan katta bo'lmasin */
export function validDates(v: FilterDates): boolean {
  return !v.from || !v.to || v.from <= v.to;
}

export function datesLabel(label: string, value: FilterDates): string {
  const dot = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
  const q = matchQuarter(value);
  if (q) return `${label}: ${q.quarter}-chorak ${q.year}`;
  const y = matchYear(value);
  if (y) return `${label}: ${y}-yil`;
  if (value.from && value.to) {
    return value.from === value.to ? `${label}: ${dot(value.from)}` : `${label}: ${dot(value.from)} - ${dot(value.to)}`;
  }
  if (value.from) return `${label}: ${dot(value.from)} dan`;
  return `${label}: ${dot(value.to)} gacha`;
}
