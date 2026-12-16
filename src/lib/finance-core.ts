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

// ── Kreditorlar: "biz kimga qarzdormiz" ─────────────────────────
//
// Kontragent balansi (`Counterparty.balanceValue`) yetkazib beruvchi, qarz
// beruvchi va boshqalar uchun "biz ularga qancha qarzdormiz" degani.
// Ularga chiqim - qarzni kamaytiradi; qarz beruvchidan kirim (olingan qarz)
// - oshiradi. Mijozlar qarzi bu yerda emas, buyurtmalardan hisoblanadi.

export const CREDITOR_TYPES = ["SUPPLIER", "LENDER", "OTHER"] as const;

export interface CreditorPayment {
  type: PaymentTxType;
  amount: number;
  status: PaymentStatus;
  currency: string;
  counterpartyId?: string | null;
  /** To'lov paytidagi dollar ekvivalenti - boshqa valyutadagi qarzga aylantirish uchun */
  usdAmount?: number | null;
  deletedAt?: Date | string | null;
  voidedAt?: Date | string | null;
}

export interface CreditorParty {
  type: string;
  balanceCurrency: string;
  /** Qarz valyutasining kursi (1 USD = ?), qarz dollarda bo'lmasa */
  usdRate?: number | null;
}

/** To'lov summasini kontragent qarzi valyutasiga o'tkazadi (imkoni bo'lmasa null) */
export function amountInPartyCurrency(p: CreditorPayment, party: CreditorParty): number | null {
  if (party.balanceCurrency === p.currency) return p.amount;
  const usd = p.currency === "USD" ? p.amount : p.usdAmount;
  if (usd == null || !(usd > 0)) return null;
  if (party.balanceCurrency === "USD") return round2(usd);
  if (!party.usdRate || party.usdRate <= 0) return null;
  return round2(usd * party.usdRate);
}

export interface CreditorEffects {
  /** kontragent id -> "biz qarzdormiz" summasiga qo'shiladigan miqdor */
  deltas: Record<string, number>;
  /** Hisobga olinmagan sabablar (valyuta mos emas) */
  warnings: string[];
}

/** Bitta operatsiyaning kreditor balansiga ta'siri (bo'sh bo'lishi mumkin) */
export function creditorEffects(
  p: CreditorPayment | null,
  parties: Record<string, CreditorParty | undefined>,
  partyNames: Record<string, string> = {}
): CreditorEffects {
  const out: CreditorEffects = { deltas: {}, warnings: [] };
  if (!p || !p.counterpartyId) return out;
  if (p.status !== "CONFIRMED" || p.deletedAt || p.voidedAt) return out;
  const party = parties[p.counterpartyId];
  if (!party || !(CREDITOR_TYPES as readonly string[]).includes(party.type)) return out;
  const dir = directionOf(p.type);
  if (dir !== "OUT" && !(dir === "IN" && party.type === "LENDER")) return out;
  // Boshqa valyutadagi to'lov to'lov kursi bo'yicha qarz valyutasiga aylantiriladi
  const amount = amountInPartyCurrency(p, party);
  if (amount == null) {
    const name = partyNames[p.counterpartyId] ?? "Kontragent";
    out.warnings.push(
      `${name} qarzi ${party.balanceCurrency}da yuritiladi, to'lov ${p.currency}da va kurs noma'lum - qarz balansiga qo'shilmadi`
    );
    return out;
  }
  add(out.deltas, p.counterpartyId, dir === "OUT" ? -amount : amount);
  return out;
}

/** Eski holatdan yangisiga o'tishda kreditor balansiga nima qo'shiladi */
export function diffCreditorEffects(
  before: CreditorPayment | null,
  after: CreditorPayment | null,
  parties: Record<string, CreditorParty | undefined>,
  partyNames: Record<string, string> = {}
): CreditorEffects {
  const a = creditorEffects(before, parties, partyNames);
  const b = creditorEffects(after, parties, partyNames);
  const out: CreditorEffects = { deltas: {}, warnings: [...new Set(b.warnings)] };
  for (const [k, v] of Object.entries(b.deltas)) add(out.deltas, k, v);
  for (const [k, v] of Object.entries(a.deltas)) add(out.deltas, k, -v);
  return out;
}

// ── Buyurtmaga to'lov ───────────────────────────────────────────

export interface OrderPaymentCheck {
  code: "ORDER_CURRENCY_MISMATCH" | "ORDER_OVERPAY";
  message: string;
}

/**
 * Mijozdan buyurtma uchun kirim: hisob valyutasi buyurtma valyutasiga teng
 * bo'lishi shart; qolgan qarzdan ko'p bo'lsa - `allowOverpay` kerak.
 * `previousAmount` - tahrirlashda shu operatsiyaning eski summasi (qarzga qaytadi).
 */
export function checkOrderPayment(
  order: { orderNumber?: string | null; orderCurrency: string; agreedAmount: number | null; paidAmount: number },
  accountCurrency: string,
  amount: number,
  opts: { allowOverpay?: boolean; previousAmount?: number } = {}
): OrderPaymentCheck | null {
  const label = order.orderNumber ?? "Buyurtma";
  if (order.orderCurrency !== accountCurrency) {
    return {
      code: "ORDER_CURRENCY_MISMATCH",
      message: `${label} ${order.orderCurrency}da, tanlangan hisob esa ${accountCurrency}da - valyutasi mos hisobni tanlang`,
    };
  }
  const remaining = round2((order.agreedAmount ?? 0) - order.paidAmount + (opts.previousAmount ?? 0));
  if (!opts.allowOverpay && amount - Math.max(0, remaining) > 0.009) {
    return {
      code: "ORDER_OVERPAY",
      message: `${label} bo'yicha qolgan qarz ${Math.max(0, remaining).toLocaleString("ru-RU")} ${order.orderCurrency}, siz ${amount.toLocaleString("ru-RU")} kiritdingiz - ortiqcha to'lovni tasdiqlang`,
    };
  }
  return null;
}

// ── Qarzdorliklar ro'yxati (debitor / kreditor qatorlari) ───────

export interface DebtRow {
  id: string;
  name: string;
  /** Ism bosilganda boriladigan sahifa */
  href: string;
  phone: string | null;
  /** valyuta -> qarz summasi (so'm va dollar qo'shilmaydi) */
  debt: Record<string, number>;
  /** Qarzi bor buyurtmalar soni (kreditorda 0) */
  orders: number;
}

export const DEBT_SORTS = ["amount_desc", "amount_asc", "name_asc", "name_desc", "orders_desc"] as const;
export type DebtSort = (typeof DEBT_SORTS)[number];

/** Qidiruv (ism / telefon) va valyuta bo'yicha saralash */
export function filterDebtRows(rows: DebtRow[], f: { q?: string; cur?: string }): DebtRow[] {
  const q = f.q?.trim().toLowerCase();
  const digits = q?.replace(/\D/g, "");
  return rows.filter((r) => {
    if (f.cur && !((r.debt[f.cur] ?? 0) > 0.009)) return false;
    if (!q) return true;
    if (r.name.toLowerCase().includes(q)) return true;
    return !!digits && digits.length >= 3 && (r.phone ?? "").replace(/\D/g, "").includes(digits);
  });
}

/** Tartiblash uchun taxminiy so'm ekvivalenti (faqat tartib uchun, ko'rsatilmaydi) */
function debtSortKey(r: DebtRow, usdRate: number | null): number {
  let sum = 0;
  for (const [c, v] of Object.entries(r.debt)) {
    if (c === "UZS") sum += v;
    else if (c === "USD") sum += v * (usdRate ?? 12_000);
    else sum += v;
  }
  return sum;
}

export function sortDebtRows(rows: DebtRow[], sort: string | undefined, usdRate: number | null = null): DebtRow[] {
  const out = [...rows];
  const byName = (a: DebtRow, b: DebtRow) => a.name.localeCompare(b.name, "uz");
  switch (sort) {
    case "amount_asc":
      return out.sort((a, b) => debtSortKey(a, usdRate) - debtSortKey(b, usdRate) || byName(a, b));
    case "name_asc":
      return out.sort(byName);
    case "name_desc":
      return out.sort((a, b) => byName(b, a));
    case "orders_desc":
      return out.sort((a, b) => b.orders - a.orders || debtSortKey(b, usdRate) - debtSortKey(a, usdRate));
    default:
      return out.sort((a, b) => debtSortKey(b, usdRate) - debtSortKey(a, usdRate) || byName(a, b));
  }
}

/** Valyuta bo'yicha jami (har valyuta alohida) */
export function debtTotals(rows: DebtRow[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const r of rows) {
    for (const [c, v] of Object.entries(r.debt)) {
      if (v > 0.009) out[c] = round2((out[c] ?? 0) + v);
    }
  }
  return out;
}
