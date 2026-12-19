// Hisob kartalari uchun: "bu oy" o'zgarishi va oxirgi harakat sanasi
import { prisma } from "./prisma";
import {
  CREDITOR_TYPES,
  EFFECTIVE_PAYMENT_WHERE,
  paymentEffects,
  round2,
  tashkentDayStart,
  tashkentToday,
  type DebtRow,
} from "./finance-core";
import { clientDebts, hasDebt } from "./debts";

/** Shuncha kun operatsiyasiz hisob - "harakatsiz" */
export const IDLE_DAYS = 30;

export async function accountActivity(): Promise<{
  monthDelta: Map<string, number>;
  lastActivity: Map<string, Date>;
}> {
  const monthStart = tashkentDayStart(`${tashkentToday().slice(0, 7)}-01`);
  const [month, lastByAccount, lastByTarget] = await Promise.all([
    prisma.payment.findMany({
      where: { ...EFFECTIVE_PAYMENT_WHERE, date: { gte: monthStart } },
      select: {
        type: true,
        amount: true,
        status: true,
        accountId: true,
        targetAccountId: true,
        targetAmount: true,
        deletedAt: true,
        voidedAt: true,
      },
    }),
    prisma.payment.groupBy({ by: ["accountId"], where: { deletedAt: null }, _max: { date: true } }),
    prisma.payment.groupBy({ by: ["targetAccountId"], where: { deletedAt: null }, _max: { date: true } }),
  ]);
  const monthDelta = new Map<string, number>();
  for (const p of month) {
    for (const [id, d] of Object.entries(paymentEffects(p).accounts)) {
      monthDelta.set(id, (monthDelta.get(id) ?? 0) + d);
    }
  }
  const lastActivity = new Map<string, Date>();
  for (const g of [...lastByAccount.map((x) => [x.accountId, x._max.date] as const), ...lastByTarget.map((x) => [x.targetAccountId, x._max.date] as const)]) {
    const [id, d] = g;
    if (!id || !d) continue;
    const cur = lastActivity.get(id);
    if (!cur || cur < d) lastActivity.set(id, d);
  }
  return { monthDelta, lastActivity };
}

/** Hisoblar boshqaruvi uchun: har hisobdagi operatsiyalar soni bilan */
export async function loadManagedAccounts() {
  const [accounts, byAccount, byTarget, effective] = await Promise.all([
    prisma.account.findMany({ orderBy: [{ isActive: "desc" }, { sortOrder: "asc" }, { name: "asc" }] }),
    prisma.payment.groupBy({ by: ["accountId"], _count: true }),
    prisma.payment.groupBy({ by: ["targetAccountId"], _count: true }),
    prisma.payment.findMany({
      where: EFFECTIVE_PAYMENT_WHERE,
      select: {
        type: true,
        amount: true,
        status: true,
        accountId: true,
        targetAccountId: true,
        targetAmount: true,
        deletedAt: true,
        voidedAt: true,
      },
    }),
  ]);
  // Boshlang'ich qoldiq = joriy balans - barcha operatsiyalar ta'siri.
  // Hisob ko'chirmasi sahifasi ham aynan shunday hisoblaydi - ikkala joyda
  // bir xil raqam chiqadi.
  const net = new Map<string, number>();
  for (const p of effective) {
    for (const [id, d] of Object.entries(paymentEffects(p).accounts)) net.set(id, (net.get(id) ?? 0) + d);
  }
  const usage = new Map<string, number>();
  for (const g of byAccount) if (g.accountId) usage.set(g.accountId, (usage.get(g.accountId) ?? 0) + g._count);
  for (const g of byTarget) if (g.targetAccountId) usage.set(g.targetAccountId, (usage.get(g.targetAccountId) ?? 0) + g._count);
  return accounts.map((a) => ({
    id: a.id,
    name: a.name,
    type: a.type,
    currency: a.currency,
    balanceCache: a.balanceCache,
    openingBalance: Math.round((a.balanceCache - (net.get(a.id) ?? 0)) * 100) / 100,
    isActive: a.isActive,
    accountNumber: a.accountNumber,
    color: a.color,
    groupName: a.groupName,
    notes: a.notes,
    sortOrder: a.sortOrder,
    usage: usage.get(a.id) ?? 0,
  }));
}

// ── Qarzdorliklar ───────────────────────────────────────────────

/** Debitorlar: mijoz qarzi - YAGONA hisob `clientDebts` (valyuta bo'yicha alohida) */
export async function loadDebtors(): Promise<DebtRow[]> {
  const debts = await clientDebts(prisma);
  if (debts.size === 0) return [];
  const clients = await prisma.counterparty.findMany({
    where: { id: { in: [...debts.keys()] }, deletedAt: null },
    select: { id: true, name: true, phone: true },
  });
  const rows: DebtRow[] = [];
  for (const c of clients) {
    const d = debts.get(c.id);
    if (!d || !hasDebt(d.byCurrency)) continue;
    const debt: Record<string, number> = {};
    for (const [cur, v] of Object.entries(d.byCurrency)) if ((v ?? 0) > 0.009) debt[cur] = round2(v!);
    rows.push({ id: c.id, name: c.name, href: `/mijozlar/${c.id}`, phone: c.phone, debt, orders: d.orders });
  }
  return rows;
}

/** Kreditorlar: yetkazib beruvchi / qarz beruvchi / boshqa - biz ularga qarzdormiz */
export async function loadCreditors(): Promise<DebtRow[]> {
  const parties = await prisma.counterparty.findMany({
    where: { deletedAt: null, balanceValue: { gt: 0.009 }, type: { in: [...CREDITOR_TYPES] } },
    select: { id: true, name: true, phone: true, balanceValue: true, balanceCurrency: true },
  });
  return parties.map((p) => ({
    id: p.id,
    name: p.name,
    href: `/kontragentlar/${p.id}`,
    phone: p.phone,
    debt: { [p.balanceCurrency]: round2(p.balanceValue) },
    orders: 0,
  }));
}
