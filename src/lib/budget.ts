// Byudjet (smeta), moliyaviy prognoz va rejalangan to'lovlar - server qismi.
//
//  - Moliya yili - kalendar yil. Byudjet versiyalanadi: qoralama ->
//    tasdiqlangan (shu yilning oldingi tasdiqlangani arxivga). Tasdiqlangan
//    versiya o'zgarmaydi - undan nusxa ochiladi.
//  - Modda: oylik summa x tanlangan oylar. "Oyliklar" moddasi oylik
//    hisob-kitoblaridan, "Takroriy to'lovlar" moddasi takroriy to'lovlar
//    jadvalidan hisoblanadi.
//  - Haqiqat: tasdiqlangan operatsiyalar (ko'chirish va balans to'g'rilashsiz).
//    Oylik to'lovlari "Oyliklar" moddasiga, takroriy to'lovga bog'langanlari
//    "Takroriy" moddasiga, qolgani kategoriya bo'yicha moddalarga tushadi.
//  - Prognoz: kassa qoldig'i + buyurtmalardan kutilayotgan qarz + sotuv rejasi
//    + rejalangan to'lovlar - byudjet xarajatlari - ta'minotchilarga qarz.
import { z } from "zod";
import { transactionNumber } from "@/lib/finance-core";
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { ApiError } from "./api";
import { latestUsdRate } from "./finance";
import {
  EFFECTIVE_PAYMENT_WHERE,
  IN_TYPES,
  RECURRENCE_INTERVALS,
  round2,
  tashkentDayEnd,
  tashkentDayStart,
  tashkentToday,
  toTashkentParts,
  type RecurrenceInterval,
} from "./finance-core";
import {
  addMonths,
  makeConverter,
  manualPlan,
  project,
  SALARY_PATTERN,
  receivableSchedule,
  recurringCounts,
  yearMonths,
  type ForecastInput,
  type LineSource,
  type LineType,
  type UsdRates,
} from "./forecast-core";

const CURRENCIES = ["UZS", "USD", "EUR", "RUB"] as const;
type Cur = (typeof CURRENCIES)[number];

// ── Zod ─────────────────────────────────────────────────────────

const monthRe = /^\d{4}-\d{2}$/;

export const budgetLineBody = z.object({
  type: z.enum(["income", "expense"]),
  name: z.string().trim().min(1).max(120),
  note: z.string().trim().max(300).nullable().optional(),
  source: z.enum(["MANUAL", "PAYROLL", "RECURRING"]).default("MANUAL"),
  monthlyAmount: z.number().finite().min(0).max(1e13),
  months: z.array(z.string().regex(monthRe)).max(12),
  categoryIds: z.array(z.string().min(1)).max(50).default([]),
});

export const budgetCreateBody = z.object({
  year: z.number().int().min(2000).max(2100),
  copyFromId: z.string().min(1).nullable().optional(),
  name: z.string().trim().max(120).optional(),
  currency: z.enum(CURRENCIES).optional(),
});

export const budgetUpdateBody = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  note: z.string().trim().max(1000).nullable().optional(),
  currency: z.enum(CURRENCIES).optional(),
  lines: z.array(budgetLineBody).max(200).optional(),
});

export const plannedBody = z.object({
  type: z.enum(["income", "expense"]),
  title: z.string().trim().min(1).max(160),
  amount: z.number().finite().positive().max(1e13),
  currency: z.enum(CURRENCIES).default("UZS"),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  categoryId: z.string().min(1).nullable().optional(),
  note: z.string().trim().max(500).nullable().optional(),
  status: z.enum(["PLANNED", "PAID", "CANCELLED"]).optional(),
});

// ── Yordamchilar ────────────────────────────────────────────────

export async function loadRates(): Promise<UsdRates> {
  const [uzs, eur, rub] = await Promise.all([latestUsdRate("UZS"), latestUsdRate("EUR"), latestUsdRate("RUB")]);
  const rates: UsdRates = { USD: 1 };
  if (uzs) rates.UZS = uzs;
  if (eur) rates.EUR = eur;
  if (rub) rates.RUB = rub;
  return rates;
}

function monthOf(d: Date): string {
  return toTashkentParts(d).date.slice(0, 7);
}

function yearRange(year: number) {
  return { gte: tashkentDayStart(`${year}-01-01`), lte: tashkentDayEnd(`${year}-12-31`) };
}

type Convert = ReturnType<typeof makeConverter>;

const zeros = () => Array.from({ length: 12 }, () => 0);

// ── Haqiqat ─────────────────────────────────────────────────────

export async function actualsForYear(year: number, convert: Convert) {
  const months = yearMonths(year);
  const rows = await prisma.payment.findMany({
    where: {
      ...EFFECTIVE_PAYMENT_WHERE,
      type: { not: "TRANSFER" },
      sourceType: { not: "ADJUSTMENT" },
      date: yearRange(year),
    },
    select: { type: true, amount: true, currency: true, usdAmount: true, date: true, categoryId: true, sourceType: true, recurringPaymentId: true },
  });
  const income = zeros();
  const expense = zeros();
  const payroll = zeros();
  const recurring = zeros();
  const byCategory = new Map<string, { income: number[]; expense: number[] }>();
  let missingRate = 0;
  for (const r of rows) {
    const v = convert(r.amount, r.currency, r.usdAmount);
    if (v === null) {
      missingRate += 1;
      continue;
    }
    const i = months.indexOf(monthOf(r.date));
    if (i < 0) continue;
    const isIn = IN_TYPES.includes(r.type);
    if (isIn) income[i] += v;
    else expense[i] += v;
    if (!isIn && r.sourceType === "PAYROLL") payroll[i] += v;
    else if (!isIn && r.recurringPaymentId) recurring[i] += v;
    else if (r.categoryId) {
      const e = byCategory.get(r.categoryId) ?? { income: zeros(), expense: zeros() };
      e[isIn ? "income" : "expense"][i] += v;
      byCategory.set(r.categoryId, e);
    }
  }
  return { income, expense, payroll, recurring, byCategory, missingRate };
}

/** Oyliklar rejasi: hisoblangan oyliklar, bo'lmasa xodimlar oklad yig'indisi */
async function payrollPlan(year: number, convert: Convert) {
  const months = yearMonths(year);
  const [accruals, employees] = await Promise.all([
    prisma.payrollAccrual.findMany({ where: { period: { in: months } }, select: { period: true, amount: true, currency: true } }),
    prisma.employee.findMany({
      where: { counterparty: { deletedAt: null, status: "active" }, baseSalary: { gt: 0 } },
      select: { baseSalary: true, salaryCurrency: true },
    }),
  ]);
  const accrued = zeros();
  for (const a of accruals) {
    const v = convert(a.amount, a.currency);
    const i = months.indexOf(a.period);
    if (v !== null && i >= 0) accrued[i] += v;
  }
  const estimate = employees.reduce((s, e) => s + (convert(e.baseSalary, e.salaryCurrency) ?? 0), 0);
  return { accrued, estimate: round2(estimate) };
}

/** Takroriy to'lovlar rejasi: faol to'lovlarning shu yildagi muddatlari */
async function recurringPlan(year: number, current: string, convert: Convert) {
  const months = yearMonths(year);
  const rows = await prisma.recurringPayment.findMany({ where: { isActive: true } });
  const plan = zeros();
  for (const r of rows) {
    const v = convert(r.amount, r.currency);
    if (v === null) continue;
    const interval = ((RECURRENCE_INTERVALS as readonly string[]).includes(r.interval) ? r.interval : "monthly") as RecurrenceInterval;
    const counts = recurringCounts(r.nextDueOn.toISOString().slice(0, 10), interval, months, current);
    counts.forEach((c, i) => (plan[i] += c * v));
  }
  return plan;
}

// ── Byudjet ko'rinishi ─────────────────────────────────────────

const budgetInclude = {
  lines: { orderBy: [{ sortOrder: "asc" }, { name: "asc" }] },
  createdBy: { select: { id: true, name: true } },
  approvedBy: { select: { id: true, name: true } },
} satisfies Prisma.BudgetInclude;

export interface BudgetSummary {
  id: string;
  year: number;
  version: number;
  name: string;
  status: "DRAFT" | "APPROVED" | "ARCHIVED";
  currency: string;
  createdAt: string;
  approvedAt: string | null;
  createdByName: string | null;
  approvedByName: string | null;
}

export interface BudgetLineView {
  id: string;
  type: LineType;
  name: string;
  note: string | null;
  source: LineSource;
  monthlyAmount: number;
  months: string[];
  categoryIds: string[];
  plan: number[];
  actual: number[];
  planTotal: number;
  actualTotal: number;
  /** Oylik hisoblanmagan oylarda taxminiy summa olingan */
  estimated: boolean;
}

export interface BudgetView extends BudgetSummary {
  note: string | null;
  basedOnId: string | null;
  months: string[];
  currentMonth: string;
  lines: BudgetLineView[];
  income: { plan: number[]; actual: number[] };
  expense: { plan: number[]; actual: number[]; unlinked: number[] };
  totals: { incomePlan: number; incomeActual: number; expensePlan: number; expenseActual: number };
  missingRate: number;
}

type BudgetRow = Prisma.BudgetGetPayload<{ include: typeof budgetInclude }>;

function summaryOf(b: Pick<BudgetRow, "id" | "year" | "version" | "name" | "status" | "currency" | "createdAt" | "approvedAt"> & {
  createdBy: { name: string } | null;
  approvedBy: { name: string } | null;
}): BudgetSummary {
  return {
    id: b.id,
    year: b.year,
    version: b.version,
    name: b.name,
    status: b.status,
    currency: b.currency,
    createdAt: b.createdAt.toISOString(),
    approvedAt: b.approvedAt?.toISOString() ?? null,
    createdByName: b.createdBy?.name ?? null,
    approvedByName: b.approvedBy?.name ?? null,
  };
}

const sum = (a: number[]) => round2(a.reduce((x, y) => x + y, 0));

export async function budgetView(id: string, rates?: UsdRates): Promise<BudgetView> {
  const b = await prisma.budget.findFirst({ where: { id, deletedAt: null }, include: budgetInclude });
  if (!b) throw new ApiError("Byudjet topilmadi", 404, "BUDGET_NOT_FOUND");
  const r = rates ?? (await loadRates());
  const convert = makeConverter(r, b.currency);
  const months = yearMonths(b.year);
  const current = tashkentToday().slice(0, 7);
  const [real, payroll, recurring] = await Promise.all([
    actualsForYear(b.year, convert),
    payrollPlan(b.year, convert),
    recurringPlan(b.year, current, convert),
  ]);

  const lines: BudgetLineView[] = b.lines.map((l) => {
    const selected = new Set(l.months);
    let plan: number[];
    let actual: number[];
    let estimated = false;
    if (l.source === "PAYROLL") {
      plan = months.map((m, i) => {
        if (!selected.has(m)) return 0;
        if (payroll.accrued[i] > 0) return payroll.accrued[i];
        // Oylik hali hisoblanmagan oy - xodimlar okladi yoki modda summasi
        estimated = true;
        return payroll.estimate > 0 ? payroll.estimate : l.monthlyAmount;
      });
      actual = real.payroll;
    } else if (l.source === "RECURRING") {
      // O'tgan oylarda reja = haqiqat; joriy oydan boshlab jadval bo'yicha
      plan = months.map((m, i) => (!selected.has(m) ? 0 : m < current ? real.recurring[i] : recurring[i]));
      actual = real.recurring;
    } else {
      plan = manualPlan(l.monthlyAmount, l.months, months);
      actual = months.map((_, i) =>
        l.categoryIds.reduce((s, c) => s + (real.byCategory.get(c)?.[l.type === "income" ? "income" : "expense"][i] ?? 0), 0)
      );
    }
    plan = plan.map(round2);
    actual = actual.map(round2);
    return {
      id: l.id,
      type: l.type === "income" ? "income" : "expense",
      name: l.name,
      note: l.note,
      source: l.source,
      monthlyAmount: l.monthlyAmount,
      months: l.months,
      categoryIds: l.categoryIds,
      plan,
      actual,
      planTotal: sum(plan),
      actualTotal: sum(actual),
      estimated,
    };
  });

  const byType = (t: LineType, k: "plan" | "actual") =>
    months.map((_, i) => round2(lines.filter((l) => l.type === t).reduce((s, l) => s + l[k][i], 0)));
  const incomePlan = byType("income", "plan");
  const expensePlan = byType("expense", "plan");
  const linked = byType("expense", "actual");
  return {
    ...summaryOf(b),
    note: b.note,
    basedOnId: b.basedOnId,
    months,
    currentMonth: current,
    lines,
    income: { plan: incomePlan, actual: real.income.map(round2) },
    expense: {
      plan: expensePlan,
      actual: real.expense.map(round2),
      unlinked: months.map((_, i) => round2(Math.max(0, real.expense[i] - linked[i]))),
    },
    totals: {
      incomePlan: sum(incomePlan),
      incomeActual: sum(real.income),
      expensePlan: sum(expensePlan),
      expenseActual: sum(real.expense),
    },
    missingRate: real.missingRate,
  };
}

export async function listBudgets(year?: number): Promise<BudgetSummary[]> {
  const rows = await prisma.budget.findMany({
    where: { deletedAt: null, ...(year ? { year } : {}) },
    orderBy: [{ year: "desc" }, { version: "desc" }],
    include: { createdBy: { select: { name: true } }, approvedBy: { select: { name: true } } },
  });
  return rows.map(summaryOf);
}

/** Tanlangani yoki yilning tasdiqlangani (bo'lmasa eng yangisi) */
export async function budgetForYear(year: number, budgetId?: string | null): Promise<string | null> {
  if (budgetId) {
    const b = await prisma.budget.findFirst({ where: { id: budgetId, deletedAt: null }, select: { id: true } });
    if (b) return b.id;
  }
  const b =
    (await prisma.budget.findFirst({ where: { year, deletedAt: null, status: "APPROVED" }, select: { id: true } })) ??
    (await prisma.budget.findFirst({ where: { year, deletedAt: null }, orderBy: { version: "desc" }, select: { id: true } }));
  return b?.id ?? null;
}

/**
 * Yangi byudjet uchun moddalar: oyliklar, takroriy to'lovlar va har
 * kategoriya - so'nggi 3 to'liq oyning o'rtachasi bilan.
 */
async function defaultLines(year: number, currency: Cur) {
  const months = yearMonths(year);
  const convert = makeConverter(await loadRates(), currency);
  const thisMonth = tashkentToday().slice(0, 7);
  const from = addMonths(thisMonth, -3);
  const rows = await prisma.payment.findMany({
    where: {
      ...EFFECTIVE_PAYMENT_WHERE,
      type: { not: "TRANSFER" },
      sourceType: { notIn: ["ADJUSTMENT", "PAYROLL"] },
      recurringPaymentId: null,
      categoryId: { not: null },
      date: { gte: tashkentDayStart(`${from}-01`), lt: tashkentDayStart(`${thisMonth}-01`) },
    },
    select: { amount: true, currency: true, usdAmount: true, categoryId: true },
  });
  const avg = new Map<string, number>();
  for (const r of rows) {
    const v = convert(r.amount, r.currency, r.usdAmount);
    if (v !== null && r.categoryId) avg.set(r.categoryId, (avg.get(r.categoryId) ?? 0) + v / 3);
  }
  const categories = await prisma.transactionCategory.findMany({
    where: { archivedAt: null, isSystem: false },
    orderBy: [{ type: "desc" }, { sortOrder: "asc" }, { name: "asc" }],
  });
  const round = (v: number) => (currency === "UZS" ? Math.round(v / 1000) * 1000 : Math.round(v));
  const lines: z.infer<typeof budgetLineBody>[] = [
    { type: "expense", name: "Oyliklar", source: "PAYROLL", monthlyAmount: 0, months, categoryIds: [], note: "Oylik hisob-kitoblaridan" },
    { type: "expense", name: "Takroriy to'lovlar", source: "RECURRING", monthlyAmount: 0, months, categoryIds: [], note: "Ijara, obunalar - jadvaldan" },
  ];
  for (const c of categories) {
    // Oylik kategoriyasi "Oyliklar" moddasi bilan takrorlanmasin
    if (c.type !== "income" && SALARY_PATTERN.test(c.name)) continue;
    lines.push({
      type: c.type === "income" ? "income" : "expense",
      name: c.type === "income" ? `Sotuv rejasi: ${c.name}` : c.name,
      source: "MANUAL",
      monthlyAmount: round(avg.get(c.id) ?? 0),
      months,
      categoryIds: [c.id],
      note: null,
    });
  }
  return lines;
}

export async function createBudget(input: z.infer<typeof budgetCreateBody>, userId: string): Promise<string> {
  const source = input.copyFromId
    ? await prisma.budget.findFirst({ where: { id: input.copyFromId, deletedAt: null }, include: { lines: true } })
    : null;
  if (input.copyFromId && !source) throw new ApiError("Nusxa olinadigan byudjet topilmadi", 404, "BUDGET_NOT_FOUND");
  const currency = (input.currency ?? source?.currency ?? "UZS") as Cur;
  // O'chirilganlari ham raqamni band qiladi - versiya raqami takrorlanmaydi
  const last = await prisma.budget.findFirst({ where: { year: input.year }, orderBy: { version: "desc" }, select: { version: true } });
  const version = (last?.version ?? 0) + 1;
  const shift = (m: string) => (source && source.year !== input.year ? `${input.year}${m.slice(4)}` : m);
  const lines = source
    ? source.lines.map((l) => ({
        type: l.type as LineType,
        name: l.name,
        note: l.note,
        source: l.source,
        monthlyAmount: l.monthlyAmount,
        months: l.months.map(shift),
        categoryIds: l.categoryIds,
      }))
    : await defaultLines(input.year, currency);
  const b = await prisma.budget.create({
    data: {
      year: input.year,
      version,
      name: input.name?.trim() || `${input.year} byudjeti, ${version}-versiya`,
      currency,
      note: source?.note ?? null,
      basedOnId: source?.id ?? null,
      createdById: userId,
      lines: { create: lines.map((l, i) => ({ ...l, note: l.note ?? null, sortOrder: i })) },
    },
  });
  return b.id;
}

export async function updateBudget(id: string, input: z.infer<typeof budgetUpdateBody>) {
  const b = await prisma.budget.findFirst({ where: { id, deletedAt: null } });
  if (!b) throw new ApiError("Byudjet topilmadi", 404, "BUDGET_NOT_FOUND");
  if (b.status !== "DRAFT") {
    throw new ApiError("Tasdiqlangan (yoki arxivdagi) versiya o'zgarmaydi - undan yangi versiya oching", 409, "BUDGET_LOCKED");
  }
  const year = String(b.year);
  if (input.lines?.some((l) => l.months.some((m) => !m.startsWith(year)))) {
    throw new ApiError("Moddaning oylari byudjet yiliga tegishli bo'lishi kerak", 422, "BAD_MONTH");
  }
  if (input.lines?.some((l) => l.type === "income" && l.source !== "MANUAL")) {
    throw new ApiError("Kirim moddasi faqat qo'lda kiritiladi", 422, "BAD_SOURCE");
  }
  await prisma.$transaction(async (tx) => {
    await tx.budget.update({
      where: { id },
      data: { name: input.name, note: input.note === undefined ? undefined : input.note || null, currency: input.currency },
    });
    if (input.lines) {
      await tx.budgetLine.deleteMany({ where: { budgetId: id } });
      await tx.budgetLine.createMany({
        data: input.lines.map((l, i) => ({
          budgetId: id,
          type: l.type,
          name: l.name,
          note: l.note || null,
          source: l.source,
          monthlyAmount: l.monthlyAmount,
          months: [...new Set(l.months)].sort(),
          categoryIds: [...new Set(l.categoryIds)],
          sortOrder: i,
        })),
      });
    }
  });
}

export async function approveBudget(id: string, userId: string) {
  const b = await prisma.budget.findFirst({ where: { id, deletedAt: null } });
  if (!b) throw new ApiError("Byudjet topilmadi", 404, "BUDGET_NOT_FOUND");
  if (b.status !== "DRAFT") throw new ApiError("Faqat qoralama tasdiqlanadi", 409, "BUDGET_LOCKED");
  await prisma.$transaction([
    prisma.budget.updateMany({ where: { year: b.year, status: "APPROVED", deletedAt: null }, data: { status: "ARCHIVED" } }),
    prisma.budget.update({ where: { id }, data: { status: "APPROVED", approvedAt: new Date(), approvedById: userId } }),
  ]);
  return b;
}

export async function deleteBudget(id: string) {
  const b = await prisma.budget.findFirst({ where: { id, deletedAt: null } });
  if (!b) throw new ApiError("Byudjet topilmadi", 404, "BUDGET_NOT_FOUND");
  if (b.status !== "DRAFT") throw new ApiError("Faqat qoralama o'chiriladi", 409, "BUDGET_LOCKED");
  await prisma.budget.update({ where: { id }, data: { deletedAt: new Date() } });
  return b;
}

// ── Rejalangan to'lovlar ───────────────────────────────────────

export interface PlannedView {
  id: string;
  type: LineType;
  title: string;
  amount: number;
  currency: string;
  dueDate: string;
  categoryId: string | null;
  categoryName: string | null;
  status: "PLANNED" | "PAID" | "CANCELLED";
  note: string | null;
  paidAt: string | null;
  createdByName: string | null;
  /** Rejani yopgan to'lov raqami (TR-1234), korzinada bo'lsa ham */
  paymentNumber: string | null;
  paymentTrashed: boolean;
}

export async function plannedList(year: number): Promise<PlannedView[]> {
  const rows = await prisma.plannedPayment.findMany({
    where: { deletedAt: null, dueDate: { gte: new Date(`${year}-01-01`), lte: new Date(`${year}-12-31`) } },
    include: {
      category: { select: { name: true } },
      createdBy: { select: { name: true } },
      payment: { select: { seq: true, deletedAt: true, purgedAt: true } },
    },
    orderBy: { dueDate: "asc" },
  });
  return rows.map((r) => ({
    id: r.id,
    type: r.type === "income" ? "income" : "expense",
    title: r.title,
    amount: r.amount,
    currency: r.currency,
    dueDate: r.dueDate.toISOString().slice(0, 10),
    categoryId: r.categoryId,
    categoryName: r.category?.name ?? null,
    status: r.status,
    note: r.note,
    paidAt: r.paidAt?.toISOString() ?? null,
    createdByName: r.createdBy?.name ?? null,
    paymentNumber: r.payment && !r.payment.purgedAt ? transactionNumber(r.payment.seq) : null,
    paymentTrashed: !!r.payment?.deletedAt,
  }));
}

// ── Prognoz ─────────────────────────────────────────────────────

export interface ForecastData extends ForecastInput {
  year: number;
  currency: string;
  budget: BudgetSummary | null;
  budgets: BudgetSummary[];
  planned: PlannedView[];
  /** Yildan keyin kutilayotgan buyurtma qarzlari */
  receivablesLater: number;
  /** Boshlang'ich kassa qayerdan: hozirgi qoldiq yoki oldingi yil oxiri prognozi */
  cashSource: "now" | "prevYear";
  warnings: {
    missingRate: number;
    estimatedPayroll: boolean;
    overdueOrders: { id: string; orderNumber: string; client: string | null; amount: number }[];
    payablesList: { id: string; name: string; amount: number }[];
    noRate: string[];
  };
}

export async function forecast(year: number, opts: { budgetId?: string | null; currency?: string | null } = {}): Promise<ForecastData> {
  const months = yearMonths(year);
  const today = tashkentToday();
  const current = today.slice(0, 7);
  const rates = await loadRates();
  const budgetId = await budgetForYear(year, opts.budgetId);
  const budget = budgetId ? await budgetView(budgetId, rates) : null;
  const currency = (opts.currency && (CURRENCIES as readonly string[]).includes(opts.currency) ? opts.currency : budget?.currency) ?? "UZS";
  const convert = makeConverter(rates, currency);
  const noRate = CURRENCIES.filter((c) => !rates[c]);

  const [real, accounts, orders, creditors, planned, pending, budgets] = await Promise.all([
    actualsForYear(year, convert),
    prisma.account.findMany({ where: { isActive: true }, select: { balanceCache: true, currency: true } }),
    prisma.order.findMany({
      where: { status: { notIn: ["CANCELLED", "YANGI_SOROV", "MASLAHAT_BERILDI", "PROPOSAL"] }, agreedAmount: { gt: 0 } },
      select: {
        id: true,
        orderNumber: true,
        agreedAmount: true,
        paidAmount: true,
        orderCurrency: true,
        installmentMonthlyAmount: true,
        installmentNextPaymentDate: true,
        expectedDeliveryDate: true,
        scheduledAt: true,
        clientNameSnapshot: true,
        client: { select: { name: true } },
      },
    }),
    prisma.counterparty.findMany({
      where: { deletedAt: null, balanceValue: { gt: 0 }, type: { in: ["SUPPLIER", "LENDER", "OTHER"] } },
      select: { id: true, name: true, balanceValue: true, balanceCurrency: true },
      orderBy: { balanceValue: "desc" },
    }),
    plannedList(year),
    prisma.payment.findMany({
      where: { status: "PENDING", deletedAt: null, voidedAt: null, type: { not: "TRANSFER" }, date: { lte: tashkentDayEnd(`${year}-12-31`) } },
      select: { type: true, amount: true, currency: true, usdAmount: true, date: true },
    }),
    listBudgets(year),
  ]);

  let cash = accounts.reduce((s, a) => s + (convert(a.balanceCache, a.currency) ?? 0), 0);
  // Kelgusi yil: kassa joriy yil oxiri prognozidan boshlanadi; muddati o'tgan
  // qarzlar va ta'minotchi qarzlari joriy yilda hisoblangan
  const futureYear = months[0] > current;
  if (futureYear && year > Number(current.slice(0, 4)) + 3) {
    throw new ApiError("Prognoz ko'pi bilan 3 yil oldinga tuziladi", 422, "YEAR_TOO_FAR");
  }
  if (futureYear) {
    const prev = await forecast(year - 1, { currency });
    cash = project(prev).endCash;
  }

  // Buyurtmalar qarzi oylar bo'yicha
  const receivables = zeros();
  let overdue = 0;
  let later = 0;
  const overdueOrders: ForecastData["warnings"]["overdueOrders"] = [];
  for (const o of orders) {
    const remaining = convert(Math.max(0, (o.agreedAmount ?? 0) - o.paidAmount), o.orderCurrency);
    if (!remaining || remaining <= 0.005) continue;
    const due = o.expectedDeliveryDate ?? o.scheduledAt;
    const s = receivableSchedule(
      {
        remaining,
        installmentMonthly: o.installmentMonthlyAmount ? convert(o.installmentMonthlyAmount, o.orderCurrency) : null,
        installmentNext: o.installmentNextPaymentDate ? toTashkentParts(o.installmentNextPaymentDate).date : null,
        dueDate: due ? toTashkentParts(due).date : null,
      },
      months,
      current
    );
    s.byMonth.forEach((v, i) => (receivables[i] += v));
    overdue += s.overdue;
    later += s.later;
    if (s.overdue > 0) {
      overdueOrders.push({ id: o.id, orderNumber: o.orderNumber, client: o.client?.name ?? o.clientNameSnapshot, amount: s.overdue });
    }
  }
  overdueOrders.sort((a, b) => b.amount - a.amount);

  const payablesList = creditors
    .map((c) => ({ id: c.id, name: c.name, amount: round2(convert(c.balanceValue, c.balanceCurrency) ?? 0) }))
    .filter((c) => c.amount > 0);
  const payables = payablesList.reduce((s, c) => s + c.amount, 0);

  // Rejalangan to'lovlar va kutilayotgan (PENDING) operatsiyalar - o'z oyida,
  // muddati o'tgani joriy oyda
  const plannedIn = zeros();
  const plannedOut = zeros();
  const putPlanned = (month: string, type: "income" | "expense", v: number | null) => {
    if (v === null) return;
    const i = months.indexOf(month < current ? current : month);
    if (i < 0) return;
    if (type === "income") plannedIn[i] += v;
    else plannedOut[i] += v;
  };
  for (const p of planned) if (p.status === "PLANNED") putPlanned(p.dueDate.slice(0, 7), p.type, convert(p.amount, p.currency));
  for (const p of pending) {
    putPlanned(monthOf(p.date), IN_TYPES.includes(p.type) ? "income" : "expense", convert(p.amount, p.currency, p.usdAmount));
  }

  // Byudjet boshqa valyutada bo'lsa, rejani prognoz valyutasiga o'tkazamiz
  const k = budget && budget.currency !== currency ? (convert(1, budget.currency) ?? 0) : 1;
  const lines = (budget?.lines ?? []).map((l) => ({ name: l.name, type: l.type, source: l.source, plan: l.plan.map((v) => round2(v * k)) }));

  return {
    year,
    currency,
    months,
    currentMonth: current,
    cash: round2(cash),
    overdueReceivables: futureYear ? 0 : round2(overdue),
    payables: futureYear ? 0 : round2(payables),
    receivablesLater: round2(later),
    cashSource: futureYear ? "prevYear" : "now",
    monthly: months.map((month, i) => ({
      month,
      incomeActual: round2(real.income[i]),
      expenseActual: round2(real.expense[i]),
      incomePlan: round2((budget?.income.plan[i] ?? 0) * k),
      expensePlan: round2((budget?.expense.plan[i] ?? 0) * k),
      receivables: round2(receivables[i]),
      plannedIn: round2(plannedIn[i]),
      plannedOut: round2(plannedOut[i]),
    })),
    lines,
    budget: budget
      ? (({ id, year: y, version, name, status, currency: c, createdAt, approvedAt, createdByName, approvedByName }) => ({
          id, year: y, version, name, status, currency: c, createdAt, approvedAt, createdByName, approvedByName,
        }))(budget)
      : null,
    budgets,
    planned,
    warnings: {
      missingRate: real.missingRate,
      estimatedPayroll: budget?.lines.some((l) => l.estimated) ?? false,
      overdueOrders: overdueOrders.slice(0, 15),
      payablesList: payablesList.slice(0, 15),
      noRate: noRate.filter((c) => c !== currency),
    },
  };
}
