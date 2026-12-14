// Muddati o'tgan qarz eslatmasi. Buyurtmada to'lov muddati maydoni yo'q,
// shuning uchun "muddati o'tgan" = buyurtma OVERDUE_DAYS kundan oldin
// yaratilgan va hali to'liq to'lanmagan. Moliya ruxsati bor xodimlarga
// kuniga bir marta; summa valyuta bo'yicha alohida (so'm va dollar qo'shilmaydi).
import type { Currency } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { DEBT_EXCLUDED_STATUSES, formatDebt, orderDebt, type DebtByCurrency } from "@/lib/debts";
import { notifyUsersOncePerDay, usersWithPermission } from "./notify";

export const OVERDUE_DAYS = 30;
export const OVERDUE_DEBT_TITLE = "Muddati o'tgan qarz";

export async function runOverdueDebtJob(): Promise<{ debtors: number; notified: number }> {
  const before = new Date(Date.now() - OVERDUE_DAYS * 24 * 3600_000);
  const orders = await prisma.order.findMany({
    where: { status: { notIn: DEBT_EXCLUDED_STATUSES }, clientId: { not: null }, createdAt: { lt: before } },
    select: { clientId: true, agreedAmount: true, paidAmount: true, orderCurrency: true },
  });
  const clients = new Set<string>();
  const total: DebtByCurrency = {};
  for (const o of orders) {
    const d = orderDebt(o);
    if (d <= 0 || !o.clientId) continue;
    clients.add(o.clientId);
    const c = o.orderCurrency as Currency;
    total[c] = (total[c] ?? 0) + d;
  }
  if (clients.size === 0) return { debtors: 0, notified: 0 };
  const users = await usersWithPermission("finance.read");
  const notified = await notifyUsersOncePerDay(users, {
    type: "DANGER",
    title: OVERDUE_DEBT_TITLE,
    body: `${clients.size} ta mijozning ${OVERDUE_DAYS} kundan oshgan qarzi bor: ${formatDebt(total)}`,
    link: "/moliya/qarzdorliklar",
  });
  return { debtors: clients.size, notified };
}
