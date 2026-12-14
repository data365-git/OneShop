// Mijoz qarzi - YAGONA hisob. Mijozlar ro'yxati, mijoz kartasi,
// Moliya → Qarzdorliklar, bosh sahifa va kredit limiti shu yerdan o'qiydi,
// shuning uchun raqamlar hamma joyda bir xil chiqadi.
//
// Qoida: har bir bekor qilinmagan buyurtma bo'yicha
//   qarz = kelishilgan summa - to'langan (manfiy bo'lsa 0, ortiqcha to'lov
//   boshqa buyurtma qarzini yopmaydi)
// va VALYUTA BO'YICHA alohida yig'iladi (so'm va dollar qo'shilmaydi).

import type { Currency, OrderStatus, Prisma, PrismaClient } from "@prisma/client";
import { formatMoney } from "./utils";

type Db = PrismaClient | Prisma.TransactionClient;

/** Bekor qilinganlardan tashqari barcha buyurtmalar qarz hisobiga kiradi */
export const DEBT_EXCLUDED_STATUSES: OrderStatus[] = ["CANCELLED"];

export type DebtByCurrency = Partial<Record<Currency, number>>;

export interface ClientDebt {
  clientId: string;
  byCurrency: DebtByCurrency;
  /** Qarzi bor buyurtmalar soni */
  orders: number;
}

export function orderDebt(o: { agreedAmount: number | null; paidAmount: number }): number {
  const d = (o.agreedAmount ?? 0) - (o.paidAmount ?? 0);
  return d > 0.009 ? d : 0;
}

/** Mijozlar bo'yicha qarz (clientIds berilmasa - hammasi) */
export async function clientDebts(db: Db, clientIds?: string[]): Promise<Map<string, ClientDebt>> {
  const orders = await db.order.findMany({
    where: {
      status: { notIn: DEBT_EXCLUDED_STATUSES },
      clientId: clientIds ? { in: clientIds } : { not: null },
    },
    select: { clientId: true, agreedAmount: true, paidAmount: true, orderCurrency: true },
  });
  const map = new Map<string, ClientDebt>();
  for (const o of orders) {
    if (!o.clientId) continue;
    const debt = orderDebt(o);
    if (debt <= 0) continue;
    const cur = map.get(o.clientId) ?? { clientId: o.clientId, byCurrency: {}, orders: 0 };
    cur.byCurrency[o.orderCurrency] = (cur.byCurrency[o.orderCurrency] ?? 0) + debt;
    cur.orders += 1;
    map.set(o.clientId, cur);
  }
  return map;
}

export async function clientDebt(db: Db, clientId: string): Promise<ClientDebt> {
  return (await clientDebts(db, [clientId])).get(clientId) ?? { clientId, byCurrency: {}, orders: 0 };
}

export function hasDebt(d: DebtByCurrency | undefined): boolean {
  return !!d && Object.values(d).some((v) => (v ?? 0) > 0.009);
}

/** "1 200 000 so'm + 300 $" ko'rinishida */
export function formatDebt(d: DebtByCurrency | undefined, empty = "-"): string {
  if (!hasDebt(d)) return empty;
  return Object.entries(d!)
    .filter(([, v]) => (v ?? 0) > 0.009)
    .map(([c, v]) => formatMoney(v!, c))
    .join(" + ");
}

/**
 * So'mga keltirilgan qarz (kredit limitini tekshirish uchun). Valyutali
 * qarz berilgan kurs bilan so'mga o'giriladi; kurs bo'lmasa - o'girib
 * bo'lmaydigan qism `unconverted`da qaytadi va chaqiruvchi qaror qiladi.
 */
export function debtInUzs(
  d: DebtByCurrency,
  usdRate: number | null
): { uzs: number; unconverted: DebtByCurrency } {
  let uzs = 0;
  const unconverted: DebtByCurrency = {};
  for (const [c, v] of Object.entries(d) as [Currency, number][]) {
    if (c === "UZS") uzs += v;
    else if (c === "USD" && usdRate) uzs += v * usdRate;
    else unconverted[c] = v;
  }
  return { uzs, unconverted };
}
