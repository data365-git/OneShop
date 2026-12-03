// Moliya operatsiyalarining sof (bazaga tegmaydigan) mantig'i. Server ham,
// brauzer ham, testlar ham shu fayldan foydalanadi.

import type { AccountType, PaymentStatus, PaymentTxType } from "@prisma/client";

/** Operatsiya yo'nalishi: kirim, chiqim yoki hisoblar orasida ko'chirish */
export type Direction = "IN" | "OUT" | "TRANSFER";

export const IN_TYPES: PaymentTxType[] = ["CASH_IN", "BANK_IN"];
export const OUT_TYPES: PaymentTxType[] = ["CASH_OUT", "BANK_OUT"];

/**
 * Balans va hisobotlarga kiradigan operatsiyalar: bekor qilinmagan,
 * korzinada emas va tasdiqlangan. Boshqa sahifalar ham shu shartni oladi.
 */
export const EFFECTIVE_PAYMENT_WHERE = {
  voidedAt: null,
  deletedAt: null,
  status: "CONFIRMED" as PaymentStatus,
};

export function directionOf(type: PaymentTxType): Direction {
  if (type === "TRANSFER") return "TRANSFER";
  return IN_TYPES.includes(type) ? "IN" : "OUT";
}

/** Hisob turi va yo'nalishdan operatsiya turi: naqd kassaga kirim - CASH_IN ... */
export function txTypeFor(accountType: AccountType, dir: Direction): PaymentTxType {
  if (dir === "TRANSFER") return "TRANSFER";
  if (accountType === "CASH") return dir === "IN" ? "CASH_IN" : "CASH_OUT";
  return dir === "IN" ? "BANK_IN" : "BANK_OUT";
}

/** Ekrandagi raqam: TR-1001 */
export function transactionNumber(seq: number): string {
  return `TR-${seq}`;
}

/** Chek / hujjat raqami: kirim CHK, chiqim EXP, ko'chirish TRF, to'g'rilash ADJ */
export function receiptLabel(p: {
  seq: number;
  type: PaymentTxType;
  sourceType?: string | null;
  receiptNumber?: string | null;
}): string {
  if (p.receiptNumber) return p.receiptNumber;
  const prefix =
    p.sourceType === "ADJUSTMENT"
      ? "ADJ"
      : p.type === "TRANSFER"
        ? "TRF"
        : IN_TYPES.includes(p.type)
          ? "CHK"
          : "EXP";
  return `${prefix}-${p.seq}`;
}

/** Ko'pi bilan ikki kasr (tiyin). 598.19 * 100 = 59818.99999 bo'lgani uchun aniq tenglik emas */
export function hasAtMostTwoDecimals(value: number): boolean {
  return Math.abs(Math.round(value * 100) - value * 100) < 1e-6;
}

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

// ── Balansga ta'sir ─────────────────────────────────────────────

export interface EffectInput {
  type: PaymentTxType;
  amount: number;
  status: PaymentStatus;
  accountId: string | null;
  targetAccountId?: string | null;
  targetAmount?: number | null;
  orderId?: string | null;
  deletedAt?: Date | string | null;
  voidedAt?: Date | string | null;
}

export interface Effects {
  /** hisob id -> balansga qo'shiladigan summa (manfiy - ayiriladi) */
  accounts: Record<string, number>;
  /** buyurtma id -> paidAmount ga qo'shiladigan summa */
  orders: Record<string, number>;
}

function add(map: Record<string, number>, key: string | null | undefined, value: number) {
  if (!key || value === 0) return;
  map[key] = round2((map[key] ?? 0) + value);
  if (map[key] === 0) delete map[key];
}

/** Operatsiya hisoblarga va buyurtmaga qanday ta'sir qiladi */
export function paymentEffects(p: EffectInput | null): Effects {
  const out: Effects = { accounts: {}, orders: {} };
  if (!p || p.status !== "CONFIRMED" || p.deletedAt || p.voidedAt) return out;
  const dir = directionOf(p.type);
  if (dir === "IN") {
    add(out.accounts, p.accountId, p.amount);
    add(out.orders, p.orderId, p.amount);
  } else if (dir === "OUT") {
    add(out.accounts, p.accountId, -p.amount);
  } else {
    add(out.accounts, p.accountId, -p.amount);
    add(out.accounts, p.targetAccountId, p.targetAmount ?? p.amount);
  }
  return out;
}

/** Eski holatdan yangisiga o'tishda nimani qo'shib-ayirish kerak */
export function diffEffects(before: EffectInput | null, after: EffectInput | null): Effects {
  const a = paymentEffects(before);
  const b = paymentEffects(after);
  const out: Effects = { accounts: {}, orders: {} };
  for (const [k, v] of Object.entries(b.accounts)) add(out.accounts, k, v);
  for (const [k, v] of Object.entries(a.accounts)) add(out.accounts, k, -v);
  for (const [k, v] of Object.entries(b.orders)) add(out.orders, k, v);
  for (const [k, v] of Object.entries(a.orders)) add(out.orders, k, -v);
  return out;
}

// ── Valyuta kursi ───────────────────────────────────────────────

/**
 * Dollar ekvivalenti. `rate` - 1 USD necha hisob valyutasida. Dollar
 * hisobida kurs kerak emas; kurs berilmasa - null (dollar hisobiga kirmaydi).
 */
export function usdAmountFor(amount: number, currency: string, rate?: number | null): number | null {
  if (currency === "USD") return round2(amount);
  if (!rate || rate <= 0) return null;
  return round2(amount / rate);
}

/** Kursi kiritilmagan (dollar bo'lmagan va usdAmount yo'q) operatsiya */
export function missingRate(p: { currency: string; usdAmount: number | null; type: PaymentTxType }): boolean {
  return p.type !== "TRANSFER" && p.currency !== "USD" && p.usdAmount === null;
}

// ── Bo'lingan to'lov ────────────────────────────────────────────

export interface SplitPart {
  categoryId?: string | null;
  subcategoryId?: string | null;
  amount: number;
}

/** Qismlar yig'indisi umumiy summaga teng bo'lishi kerak; xato bo'lsa matnini qaytaradi */
export function validateSplit(parts: SplitPart[], total?: number): string | null {
  if (parts.length === 0) return "Kamida bitta qism bo'lishi kerak";
  if (parts.length > 10) return "Ko'pi bilan 10 ta qism";
  for (const p of parts) {
    if (!(p.amount > 0)) return "Har bir qism summasi noldan katta bo'lishi kerak";
    if (!hasAtMostTwoDecimals(p.amount)) return "Summada ko'pi bilan ikki kasr bo'lishi mumkin";
  }
  if (total !== undefined) {
    const sum = round2(parts.reduce((s, p) => s + p.amount, 0));
    if (Math.abs(sum - round2(total)) > 0.001) {
      return `Qismlar yig'indisi (${sum}) umumiy summaga (${round2(total)}) teng emas`;
    }
  }
  return null;
}

// ── Takroriylik ─────────────────────────────────────────────────

export const RECURRENCE_INTERVALS = ["daily", "weekly", "monthly", "yearly"] as const;
export type RecurrenceInterval = (typeof RECURRENCE_INTERVALS)[number];

export const recurrenceLabel: Record<RecurrenceInterval, string> = {
  daily: "Har kuni",
  weekly: "Har hafta",
  monthly: "Har oy",
  yearly: "Har yil",
};

/** `YYYY-MM-DD` sanadan keyingi muddat. Oy oxiri: 31-yanvar -> 28/29-fevral */
export function nextRecurrenceDate(iso: string, interval: RecurrenceInterval): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (interval === "daily" || interval === "weekly") {
    const dt = new Date(Date.UTC(y, m - 1, d + (interval === "daily" ? 1 : 7)));
    return dt.toISOString().slice(0, 10);
  }
  const addMonths = interval === "monthly" ? 1 : 12;
  const targetMonthIndex = m - 1 + addMonths;
  const ty = y + Math.floor(targetMonthIndex / 12);
  const tm = targetMonthIndex % 12;
  const lastDay = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
  const dt = new Date(Date.UTC(ty, tm, Math.min(d, lastDay)));
  return dt.toISOString().slice(0, 10);
}

/** Bugundan necha kun qolgan (manfiy - muddati o'tgan) */
export function daysUntil(iso: string, todayIso: string): number {
  const [ty, tm, td] = todayIso.split("-").map(Number);
  const [y, m, d] = iso.split("-").map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(ty, tm - 1, td)) / 86_400_000);
}

// ── Ko'chirma ───────────────────────────────────────────────────

export interface LedgerInput {
  id: string;
  /** shu hisobga ta'siri (manfiy - chiqim) */
  delta: number;
}

/**
 * Har operatsiyadan keyingi qoldiq. `entries` - eskisidan yangisiga.
 * Natija ham shu tartibda.
 */
export function runningBalances(opening: number, entries: LedgerInput[]): { id: string; delta: number; balance: number }[] {
  let bal = opening;
  return entries.map((e) => {
    bal = round2(bal + e.delta);
    return { id: e.id, delta: e.delta, balance: bal };
  });
}

// ── Sana yordamchilari (Toshkent) ───────────────────────────────

export const TASHKENT_TZ = "Asia/Tashkent";
/** Toshkent UTC+5, yozgi vaqt yo'q */
const TASHKENT_OFFSET_MIN = 5 * 60;

export function tashkentToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TASHKENT_TZ }).format(now);
}

export function shiftDay(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Toshkentdagi `YYYY-MM-DD` va `HH:MM` -> UTC Date */
export function tashkentDateTime(date: string, time: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  return new Date(Date.UTC(y, m - 1, d, hh, mm) - TASHKENT_OFFSET_MIN * 60_000);
}

/** UTC Date -> Toshkentdagi `YYYY-MM-DD` va `HH:MM` */
export function toTashkentParts(dt: Date): { date: string; time: string } {
  const local = new Date(dt.getTime() + TASHKENT_OFFSET_MIN * 60_000);
  const iso = local.toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16) };
}

/** Toshkentdagi kun boshi (UTC) */
export function tashkentDayStart(date: string): Date {
  return tashkentDateTime(date, "00:00");
}

/** Toshkentdagi kun oxiri (UTC), shu kunning oxirgi millisekundi */
export function tashkentDayEnd(date: string): Date {
  return new Date(tashkentDateTime(shiftDay(date, 1), "00:00").getTime() - 1);
}

/** Tayyor davrlar filtri */
export const PERIODS = ["today", "yesterday", "this_week", "this_month", "last_month", "this_year"] as const;
export type Period = (typeof PERIODS)[number];

export const periodLabel: Record<Period, string> = {
  today: "Bugun",
  yesterday: "Kecha",
  this_week: "Shu hafta",
  this_month: "Shu oy",
  last_month: "O'tgan oy",
  this_year: "Shu yil",
};

/** Davr -> [boshlanish, tugash] (`YYYY-MM-DD`, ikkalasi ham ichida) */
export function periodRange(period: Period, today: string): [string, string] {
  const [y, m] = today.split("-").map(Number);
  switch (period) {
    case "today":
      return [today, today];
    case "yesterday": {
      const d = shiftDay(today, -1);
      return [d, d];
    }
    case "this_week": {
      const [yy, mm, dd] = today.split("-").map(Number);
      const dow = new Date(Date.UTC(yy, mm - 1, dd)).getUTCDay(); // 0 - yakshanba
      const fromMonday = (dow + 6) % 7;
      return [shiftDay(today, -fromMonday), today];
    }
    case "this_month":
      return [`${today.slice(0, 7)}-01`, today];
    case "last_month": {
      const first = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 10);
      const last = new Date(Date.UTC(y, m - 1, 0)).toISOString().slice(0, 10);
      return [first, last];
    }
    case "this_year":
      return [`${y}-01-01`, today];
  }
}

/** Qidiruvdagi "TR-123" yoki "123" dan tartib raqami */
export function parseSeqQuery(q: string): number | null {
  const m = q.trim().match(/^(?:tr|chk|exp|trf|adj)?-?\s*(\d{1,9})$/i);
  return m ? Number(m[1]) : null;
}
