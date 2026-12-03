// Byudjet va moliyaviy prognozning sof hisoblari (bazaga murojaat yo'q -
// testlanadi). Moliya yili - kalendar yil, oylar `YYYY-MM`.
import { nextRecurrenceDate, round2, type RecurrenceInterval } from "./finance-core";

export type LineType = "income" | "expense";
export type LineSource = "MANUAL" | "PAYROLL" | "RECURRING";

/** Yilning 12 oyi: 2026 -> 2026-01 ... 2026-12 */
export function yearMonths(year: number): string[] {
  return Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`);
}

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const idx = y * 12 + (m - 1) + n;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`;
}

export function monthLabel(month: string): string {
  const names = ["Yan", "Fev", "Mar", "Apr", "May", "Iyun", "Iyul", "Avg", "Sen", "Okt", "Noy", "Dek"];
  return names[Number(month.slice(5, 7)) - 1] ?? month;
}

// ── Valyuta ─────────────────────────────────────────────────────

/** 1 USD necha birlik: { UZS: 12700, EUR: 0.92, USD: 1 } */
export type UsdRates = Record<string, number>;

/**
 * Summani byudjet valyutasiga o'tkazadi. Operatsiyaning o'z dollar
 * ekvivalenti (`usdAmount`) bo'lsa - o'sha kurs ishlatiladi. Kurs topilmasa - null.
 */
export function makeConverter(rates: UsdRates, target: string) {
  return (amount: number, currency: string, usdAmount?: number | null): number | null => {
    if (currency === target) return amount;
    const usd =
      currency === "USD" ? amount : usdAmount != null ? usdAmount : rates[currency] ? amount / rates[currency] : null;
    if (usd === null) return null;
    if (target === "USD") return usd;
    const r = rates[target];
    return r ? usd * r : null;
  };
}

// ── Takroriy to'lovlar va qarzlar oylar bo'yicha ───────────────

/**
 * Takroriy to'lovning shu yildagi muddatlari: har oyda necha marta.
 * Muddati o'tganlari joriy oyga tushadi; joriy oydan oldingi oylar - 0.
 */
export function recurringCounts(
  nextDueOn: string,
  interval: RecurrenceInterval,
  months: string[],
  current: string
): number[] {
  const counts = months.map(() => 0);
  const last = months[months.length - 1];
  let due = nextDueOn;
  for (let guard = 0; guard < 400; guard++) {
    const m = due.slice(0, 7);
    if (m > last) break;
    const target = m < current ? current : m;
    const i = months.indexOf(target);
    if (i >= 0) counts[i] += 1;
    due = nextRecurrenceDate(due, interval);
  }
  return counts;
}

export interface ReceivableInput {
  remaining: number;
  /** Bo'lib to'lash: oylik summa va keyingi to'lov sanasi */
  installmentMonthly?: number | null;
  installmentNext?: string | null;
  /** Kutilgan sana (yetkazish yoki rejalangan sana) */
  dueDate?: string | null;
}

/**
 * Buyurtma qarzi qaysi oylarda kutiladi. Muddati o'tgani `overdue` ga
 * (joriy oyda kutiladi), yildan keyingisi `later` ga.
 */
export function receivableSchedule(r: ReceivableInput, months: string[], current: string) {
  const byMonth = months.map(() => 0);
  let overdue = 0;
  let later = 0;
  const put = (month: string, amount: number) => {
    if (amount <= 0) return;
    if (month < current) overdue += amount;
    else {
      const i = months.indexOf(month);
      if (i >= 0) byMonth[i] += amount;
      else if (month > months[months.length - 1]) later += amount;
      else overdue += amount; // o'tgan yil
    }
  };
  if (r.remaining <= 0) return { byMonth, overdue: 0, later: 0 };
  if (r.installmentMonthly && r.installmentMonthly > 0 && r.installmentNext) {
    let left = r.remaining;
    let month = r.installmentNext.slice(0, 7);
    for (let guard = 0; left > 0.005 && guard < 240; guard++) {
      const part = Math.min(left, r.installmentMonthly);
      put(month, part);
      left -= part;
      month = addMonths(month, 1);
    }
  } else {
    put(r.dueDate ? r.dueDate.slice(0, 7) : current, r.remaining);
  }
  return { byMonth: byMonth.map(round2), overdue: round2(overdue), later: round2(later) };
}

// ── Byudjet moddasi ─────────────────────────────────────────────

/** Oylik moddasi: manbasi oyliklar yoki nomida oylik/ish haqi */
export const SALARY_PATTERN = /oylik|ish haqi|maosh|salary|xodim/i;

export function isSalaryLine(line: { type: string; source: string; name: string }): boolean {
  return line.type === "expense" && (line.source === "PAYROLL" || SALARY_PATTERN.test(line.name));
}

/** Qo'lda kiritilgan modda rejasi: tanlangan oylarda oylik summa */
export function manualPlan(monthlyAmount: number, selected: string[], months: string[]): number[] {
  const set = new Set(selected);
  return months.map((m) => (set.has(m) ? round2(monthlyAmount) : 0));
}

/** Bajarilish foizi (reja 0 bo'lsa - null) */
export function progressPct(actual: number, plan: number): number | null {
  if (plan <= 0) return null;
  return Math.round((actual / plan) * 100);
}

// ── Prognoz ─────────────────────────────────────────────────────

export interface ForecastMonth {
  month: string;
  incomeActual: number;
  expenseActual: number;
  /** Byudjetdagi kirim moddalari (yangi sotuv rejasi) */
  incomePlan: number;
  /** Byudjetdagi chiqim moddalari */
  expensePlan: number;
  /** Buyurtmalardan kutilayotgan qarz (shu oyda) */
  receivables: number;
  plannedIn: number;
  plannedOut: number;
}

export interface ForecastLine {
  name: string;
  type: LineType;
  source: LineSource;
  plan: number[];
}

export interface ForecastInput {
  months: string[];
  currentMonth: string;
  /** Hozirgi kassalar qoldig'i (byudjet valyutasida) */
  cash: number;
  /** Muddati o'tgan mijoz qarzlari - joriy oyda kutiladi */
  overdueReceivables: number;
  /** Biz to'lashimiz kerak bo'lgan qarzlar (ta'minotchi va b.) - joriy oyda */
  payables: number;
  monthly: ForecastMonth[];
  lines: ForecastLine[];
}

export interface WhatIf {
  /** Qo'shimcha oylik tushum */
  extraIncome: number;
  /** Qaysi oydan */
  fromMonth: string;
  /** Sotuv rejasi o'zgarishi, % */
  salesPct: number;
  /** Oyliklar o'zgarishi, % */
  salaryPct: number;
  /** Boshqa xarajatlar o'zgarishi, % */
  otherPct: number;
}

export const NO_WHAT_IF: WhatIf = { extraIncome: 0, fromMonth: "", salesPct: 0, salaryPct: 0, otherPct: 0 };

export interface ProjectedRow {
  month: string;
  actual: boolean;
  current: boolean;
  income: number;
  expense: number;
  /** Oy oxiridagi kutilayotgan kassa (joriy oydan boshlab) */
  cash: number | null;
}

/**
 * Prognoz: o'tgan oylar - haqiqat; joriy oy - haqiqat + qolgan kutilgani;
 * keyingi oylar - reja. Kassa hozirgi qoldiqdan boshlanadi.
 */
export function project(data: ForecastInput, w: WhatIf = NO_WHAT_IF) {
  const current = data.currentMonth;
  const salary = data.months.map((_, i) =>
    data.lines.filter(isSalaryLine).reduce((s, l) => s + (l.plan[i] ?? 0), 0)
  );
  let cash = data.cash;
  const rows: ProjectedRow[] = data.monthly.map((m, i) => {
    if (m.month < current) {
      return { month: m.month, actual: true, current: false, income: m.incomeActual, expense: m.expenseActual, cash: null };
    }
    const extra = w.fromMonth && m.month >= w.fromMonth ? w.extraIncome : 0;
    const sales = m.incomePlan * (1 + w.salesPct / 100);
    const sal = salary[i] ?? 0;
    const expensePlan = m.expensePlan + (sal * w.salaryPct + (m.expensePlan - sal) * w.otherPct) / 100;
    if (m.month === current) {
      // Kassa joriy oyning haqiqatini allaqachon o'z ichiga oladi - qolgani qo'shiladi
      const restIncome =
        Math.max(0, sales - m.incomeActual) + m.receivables + data.overdueReceivables + m.plannedIn + extra;
      const restExpense = Math.max(0, expensePlan - m.expenseActual) + m.plannedOut + data.payables;
      cash += restIncome - restExpense;
      return {
        month: m.month,
        actual: false,
        current: true,
        income: round2(m.incomeActual + restIncome),
        expense: round2(m.expenseActual + restExpense),
        cash: round2(cash),
      };
    }
    const income = sales + m.receivables + m.plannedIn + extra;
    const expense = expensePlan + m.plannedOut;
    cash += income - expense;
    return { month: m.month, actual: false, current: false, income: round2(income), expense: round2(expense), cash: round2(cash) };
  });
  const income = round2(rows.reduce((s, r) => s + r.income, 0));
  const expense = round2(rows.reduce((s, r) => s + r.expense, 0));
  const salaryPlan = salary.reduce((a, b) => a + b, 0);
  const expensePlanTotal = data.monthly.reduce((s, m) => s + m.expensePlan, 0);
  return {
    rows,
    income,
    expense,
    balance: round2(income - expense),
    endCash: round2(cash),
    salaryShare: expensePlanTotal > 0 ? Math.round((salaryPlan / expensePlanTotal) * 100) : 0,
  };
}

export type Projection = ReturnType<typeof project>;

/**
 * Defitsit tahlili: kassa eng past tushgan oy va uni yopish yo'llari
 * (muddati o'tgan qarzni undirish, xarajatni qisqartirish, qo'shimcha sotuv).
 */
export function deficitAdvice(data: ForecastInput, p: Projection) {
  const future = p.rows.filter((r) => r.cash !== null);
  if (future.length === 0) return null;
  const min = future.reduce((a, b) => ((b.cash ?? 0) < (a.cash ?? 0) ? b : a));
  const firstNegative = future.find((r) => (r.cash ?? 0) < 0) ?? null;
  const deficit = Math.max(0, -(min.cash ?? 0));
  const futureMonths = new Set(future.map((r) => r.month));
  const futureExpense = data.monthly.filter((m) => futureMonths.has(m.month)).reduce((s, m) => s + m.expensePlan, 0);
  const salary = data.months.map((_, i) => data.lines.filter(isSalaryLine).reduce((s, l) => s + (l.plan[i] ?? 0), 0));
  const futureSalary = data.months.reduce((s, m, i) => (futureMonths.has(m) ? s + (salary[i] ?? 0) : s), 0);
  const otherExpense = futureExpense - futureSalary;
  const monthsToFix = firstNegative ? future.filter((r) => r.month <= min.month).length : 0;
  return {
    minMonth: min.month,
    minCash: min.cash ?? 0,
    firstNegativeMonth: firstNegative?.month ?? null,
    deficit: round2(deficit),
    /** Muddati o'tgan qarzni undirish qancha yopadi */
    collectOverdue: round2(Math.min(deficit, data.overdueReceivables)),
    /** Boshqa xarajatlarni necha foiz qisqartirish kerak */
    cutOtherPct: deficit > 0 && otherExpense > 0 ? Math.ceil((deficit / otherExpense) * 100) : null,
    /** Har oy qancha qo'shimcha sotuv kerak (eng past oygacha) */
    extraPerMonth: deficit > 0 && monthsToFix > 0 ? round2(deficit / monthsToFix) : null,
  };
}
