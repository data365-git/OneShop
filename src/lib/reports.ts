// Hisobotlar va bosh sahifa uchun YAGONA hisob-kitob. Bosh sahifa ham,
// Hisobotlar ham, Mijoz marja hisoboti ham shu yerdan o'qiydi - shuning uchun
// bir oy uchun raqamlar hamma joyda bir xil chiqadi.
//
// Qoidalar:
//  - Savdo = bekor qilinmagan buyurtmalar, summa SO'MGA saqlangan kurs
//    (exchangeRateSnapshot) bo'yicha o'giriladi.
//  - Kirim/chiqim = tasdiqlangan, bekor qilinmagan, korzinada bo'lmagan
//    to'lovlar; hisoblar orasidagi ko'chirishlar kirimga ham, chiqimga ham
//    kirmaydi; valyutalar ALOHIDA yig'iladi (so'm va dollar qo'shilmaydi).
//  - Tannarx taxminiy: mahsulot tannarxi (baseCost) yoki retsept bo'yicha
//    xomashyo tannarxi x buyurtmadagi miqdor.

import { Prisma } from "@prisma/client";
import type { Currency, OrderStatus, UnitType } from "@prisma/client";
import { prisma } from "./prisma";
import { attendanceSummary, parseWorkSchedule, type WorkDay } from "./staff-core";
import { clientDebts, type DebtByCurrency } from "./debts";
import { shiftDay, tashkentToday } from "./finance-core";
import { stockByProduct, STOCK_REASON } from "./stock";

// ── Vaqt ────────────────────────────────────────────────────────

/** O'zbekiston - UTC+5, yozgi vaqt yo'q */
export const TK_OFFSET_MS = 5 * 60 * 60 * 1000;
export const DAY_MS = 24 * 60 * 60 * 1000;

export const MONTHS_UZ = ["Yan", "Fev", "Mar", "Apr", "May", "Iyn", "Iyl", "Avg", "Sen", "Okt", "Noy", "Dek"];

/** "createdAt" vaqt mintaqasisiz UTC ustun; parametrni aniq UTC'ga keltiramiz */
export function utc(d: Date) {
  return Prisma.sql`(${d}::timestamptz AT TIME ZONE 'UTC')`;
}

/** Toshkent bo'yicha joriy oy boshi, o'tgan oy boshi, "shu davrgacha" nuqtasi, bugun boshi */
export function tashkentBounds(nowMs = Date.now()) {
  const tkNow = new Date(nowMs + TK_OFFSET_MS);
  const y = tkNow.getUTCFullYear();
  const m = tkNow.getUTCMonth();
  const monthStart = new Date(Date.UTC(y, m, 1) - TK_OFFSET_MS);
  const prevMonthStart = new Date(Date.UTC(y, m - 1, 1) - TK_OFFSET_MS);
  const prevSamePoint = new Date(
    Math.min(prevMonthStart.getTime() + (nowMs - monthStart.getTime()), monthStart.getTime())
  );
  const todayStart = Date.UTC(y, m, tkNow.getUTCDate()) - TK_OFFSET_MS;
  return { tkNow, monthStart, prevMonthStart, prevSamePoint, todayStart };
}

export const REPORT_PERIODS = [
  { key: "month", label: "Shu oy" },
  { key: "prev", label: "O'tgan oy" },
  { key: "quarter", label: "Oxirgi 3 oy" },
  { key: "year", label: "Shu yil" },
] as const;
export type ReportPeriodKey = (typeof REPORT_PERIODS)[number]["key"];

/** Hisobot davri: [from, to) - Toshkent oy chegaralari (UTC'da) */
export function reportPeriodRange(key: ReportPeriodKey, todayIso = tashkentToday()): { from: Date; to: Date } {
  const [y, m] = todayIso.split("-").map(Number);
  const at = (yy: number, mm: number) => new Date(Date.UTC(yy, mm - 1, 1) - TK_OFFSET_MS);
  if (key === "prev") return { from: at(y, m - 1), to: at(y, m) };
  if (key === "quarter") return { from: at(y, m - 2), to: at(y, m + 1) };
  if (key === "year") return { from: at(y, 1), to: at(y + 1, 1) };
  return { from: at(y, m), to: at(y, m + 1) };
}

/** [from, to) -> Toshkent kunlari `YYYY-MM-DD` (to - oxirgi kun, ichida) - havolalar uchun */
export function rangeDays(range: { from: Date; to: Date }): { from: string; to: string } {
  const day = (d: Date) => new Date(d.getTime() + TK_OFFSET_MS).toISOString().slice(0, 10);
  return { from: day(range.from), to: day(new Date(range.to.getTime() - 1)) };
}

/** Oy kaliti (`YYYY-MM`) -> shu oyning birinchi va oxirgi kuni */
export function monthDays(key: string): { from: string; to: string } {
  const [y, m] = key.split("-").map(Number);
  const first = `${key}-01`;
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  return { from: first, to: last };
}

export { shiftDay };

// ── SQL bo'laklari ──────────────────────────────────────────────

/**
 * Buyurtma summasini so'mga keltirish: dollar va boshqa valyutadagi
 * buyurtmalar o'zida saqlangan kurs bo'yicha o'giriladi. Aks holda 5 000 $
 * "5 000 so'm" bo'lib qo'shilib ketardi.
 */
/**
 * Kurs snapshoti yo'q valyutali buyurtmalar uchun joriy kurs (fallback) ishlatiladi;
 * aks holda ular tushumga 0 bo'lib tushib qolardi. UZS buyurtma - kurs 1.
 */
const fxExpr = (fallback: number | null, col = '"exchangeRateSnapshot"') =>
  Prisma.sql`COALESCE(NULLIF(${Prisma.raw(col)}, 0), ${fallback ?? 0}::float)`;
export const agreedUzs = (fallback: number | null) =>
  Prisma.sql`(CASE WHEN "orderCurrency" = 'UZS' THEN COALESCE("agreedAmount", 0) ELSE COALESCE("agreedAmount", 0) * ${fxExpr(fallback)} END)`;
export const paidUzs = (fallback: number | null) =>
  Prisma.sql`(CASE WHEN "orderCurrency" = 'UZS' THEN "paidAmount" ELSE "paidAmount" * ${fxExpr(fallback)} END)`;

/** Eski ko'chirishlar (OUT+IN juft yozuv) - ular kirim/chiqim emas */
const LEGACY_TRANSFER_EXCLUDE = Prisma.sql`NOT ("sourceType" = 'MANUAL' AND "counterpartyId" IS NULL
  AND ("description" LIKE 'Ko''chirish → %' OR "description" LIKE 'Ko''chirish ← %'))`;

const PAYMENT_EFFECTIVE = Prisma.sql`"voidedAt" IS NULL AND "deletedAt" IS NULL AND status = 'CONFIRMED'`;

/** Sotuvchi faqat o'z buyurtmalarini ko'radi */
export function sellerScopeSql(sellerUserId?: string | null) {
  if (!sellerUserId) return Prisma.empty;
  return Prisma.sql`AND "sellerEmployeeId" IN (SELECT "counterpartyId" FROM "Employee" WHERE "userId" = ${sellerUserId})`;
}

function rangeSql(col: string, range: { from: Date; to?: Date | null }) {
  // col - tayyor SQL ustun nomi, masalan "createdAt" yoki o."createdAt" (foydalanuvchi kiritmaydi)
  const c = Prisma.raw(col);
  return range.to
    ? Prisma.sql`${c} >= ${utc(range.from)} AND ${c} < ${utc(range.to)}`
    : Prisma.sql`${c} >= ${utc(range.from)}`;
}

// ── Savdo (buyurtmalar) ─────────────────────────────────────────

export interface Range {
  from: Date;
  to?: Date | null;
}

/** Bekor qilinmagan buyurtmalar summasi (so'mda) va soni */
export async function salesTotals(range: Range, sellerUserId?: string | null) {
  const fx = await currentUsdRate();
  const r = await prisma.$queryRaw<{ s: number; n: number }[]>`
    SELECT COALESCE(SUM(${agreedUzs(fx)}), 0)::float AS s, COUNT(*)::int AS n
    FROM "Order"
    WHERE status <> 'CANCELLED' AND ${rangeSql('"createdAt"', range)} ${sellerScopeSql(sellerUserId)}
  `;
  return { amount: r[0]?.s ?? 0, count: r[0]?.n ?? 0 };
}

/** Kunlar bo'yicha (Toshkent): savdo summasi va yangi buyurtmalar */
export async function dailySales(from: Date, sellerUserId?: string | null) {
  const fx = await currentUsdRate();
  return prisma.$queryRaw<{ d: string; amount: number; n: number }[]>`
    SELECT to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Tashkent', 'YYYY-MM-DD') AS d,
           COALESCE(SUM(${agreedUzs(fx)}), 0)::float AS amount,
           COUNT(*)::int AS n
    FROM "Order"
    WHERE status <> 'CANCELLED' AND "createdAt" >= ${utc(from)} ${sellerScopeSql(sellerUserId)}
    GROUP BY 1
  `;
}

/** Buyurtma bo'yicha yig'ilgan/kelishilgan summa (so'mda) - to'lov ulushi uchun */
export async function collectionTotals(sellerUserId?: string | null) {
  const fx = await currentUsdRate();
  const r = await prisma.$queryRaw<{ agreed: number; paid: number; n: number }[]>`
    SELECT COALESCE(SUM(${agreedUzs(fx)}), 0)::float AS agreed,
           COALESCE(SUM(${paidUzs(fx)}), 0)::float AS paid,
           COUNT(*)::int AS n
    FROM "Order"
    WHERE status <> 'CANCELLED' ${sellerScopeSql(sellerUserId)}
  `;
  return { agreed: r[0]?.agreed ?? 0, paid: r[0]?.paid ?? 0, orders: r[0]?.n ?? 0 };
}

export async function topClientsByAmount(limit: number, sellerUserId?: string | null) {
  const fx = await currentUsdRate();
  return prisma.$queryRaw<{ clientId: string; s: number }[]>`
    SELECT "clientId", COALESCE(SUM(${agreedUzs(fx)}), 0)::float AS s
    FROM "Order"
    WHERE status <> 'CANCELLED' AND "clientId" IS NOT NULL ${sellerScopeSql(sellerUserId)}
    GROUP BY "clientId"
    HAVING COALESCE(SUM(${agreedUzs(fx)}), 0) > 0
    ORDER BY s DESC
    LIMIT ${limit}
  `;
}

export async function salesByStatus(range: Range) {
  const fx = await currentUsdRate();
  return prisma.$queryRaw<{ status: OrderStatus; n: number; s: number }[]>`
    SELECT status::text AS status, COUNT(*)::int AS n, COALESCE(SUM(${agreedUzs(fx)}), 0)::float AS s
    FROM "Order"
    WHERE ${rangeSql('"createdAt"', range)}
    GROUP BY status
    ORDER BY n DESC
  `;
}

export async function salesBySeller(range: Range, limit = 10) {
  const fx = await currentUsdRate();
  return prisma.$queryRaw<{ sellerId: string; n: number; s: number }[]>`
    SELECT "sellerEmployeeId" AS "sellerId", COUNT(*)::int AS n, COALESCE(SUM(${agreedUzs(fx)}), 0)::float AS s
    FROM "Order"
    WHERE status <> 'CANCELLED' AND "sellerEmployeeId" IS NOT NULL AND ${rangeSql('"createdAt"', range)}
    GROUP BY "sellerEmployeeId"
    ORDER BY s DESC
    LIMIT ${limit}
  `;
}

/** Eng ko'p sotilgan mahsulotlar (tushum bo'yicha), miqdor o'z birligida */
export async function topProductsByRevenue(range: Range, limit = 10) {
  const fx = await currentUsdRate();
  return prisma.$queryRaw<{ id: string; unit: UnitType; qty: number; revenue: number }[]>`
    SELECT i."catalogProductId" AS id, i."unitType"::text AS unit,
           SUM(i.quantity)::float AS qty,
           COALESCE(SUM(i.quantity * i."unitPrice" * (CASE WHEN i.currency = 'UZS' THEN 1 ELSE ${fxExpr(fx, 'o."exchangeRateSnapshot"')} END)), 0)::float AS revenue
    FROM "OrderItem" i JOIN "Order" o ON o.id = i."orderId"
    WHERE o.status <> 'CANCELLED' AND ${rangeSql('o."createdAt"', range)}
    GROUP BY i."catalogProductId", i."unitType"
    ORDER BY revenue DESC, qty DESC
    LIMIT ${limit}
  `;
}

/**
 * Filiallar (ombor) bo'yicha savdo. Buyurtmada ombor ustuni yo'q, shuning uchun filial -
 * buyurtmadan chiqqan tovar (StockMovement OUT) eng ko'p olingan ombor. Ombor harakati
 * yo'q buyurtmalar id=null ("Ombor aniqlanmagan") qatoriga tushadi.
 */
export async function salesByBranch(range: Range) {
  const fx = await currentUsdRate();
  return prisma.$queryRaw<{ id: string | null; name: string | null; n: number; s: number }[]>`
    WITH wh AS (
      SELECT DISTINCT ON (m."orderId") m."orderId", m."warehouseId"
      FROM "StockMovement" m
      WHERE m.type = 'OUT' AND m."orderId" IS NOT NULL
      GROUP BY m."orderId", m."warehouseId"
      ORDER BY m."orderId", SUM(m.qty) DESC
    )
    SELECT w.id, w.name, COUNT(*)::int AS n, COALESCE(SUM(${agreedUzs(fx)}), 0)::float AS s
    FROM "Order"
    LEFT JOIN wh ON wh."orderId" = "Order".id
    LEFT JOIN "Warehouse" w ON w.id = wh."warehouseId"
    WHERE "Order".status <> 'CANCELLED' AND ${rangeSql('"Order"."createdAt"', range)}
    GROUP BY w.id, w.name
    ORDER BY (w.id IS NULL), s DESC, n DESC
  `;
}

/** Davr bo'yicha kechikishlar: xodim, kechikkan kunlar va jami daqiqa (jadval va 5 daq. imtiyoz davomat sahifasi bilan bir xil) */
export async function lateEmployeesReport(range: Range) {
  const rows = await prisma.attendance.findMany({
    where: { clockIn: { gte: range.from, ...(range.to ? { lt: range.to } : {}) } },
    select: {
      employeeId: true,
      clockIn: true,
      clockOut: true,
      totalHours: true,
      employee: { select: { workSchedule: true, counterparty: { select: { name: true } } } },
    },
  });
  const by = new Map<string, { name: string; schedule: WorkDay[]; rows: typeof rows }>();
  for (const r of rows) {
    const g = by.get(r.employeeId) ?? { name: r.employee.counterparty.name, schedule: parseWorkSchedule(r.employee.workSchedule), rows: [] };
    g.rows.push(r);
    by.set(r.employeeId, g);
  }
  return [...by.entries()]
    .map(([id, g]) => ({ id, name: g.name, ...attendanceSummary(g.rows, g.schedule) }))
    .filter((x) => x.lateDays > 0)
    .sort((a, b) => b.lateDays - a.lateDays || b.lateMinutes - a.lateMinutes || a.name.localeCompare(b.name));
}

// ── Pul oqimi (to'lovlar) ───────────────────────────────────────

export type CashflowByCurrency = Partial<Record<Currency, { income: number; expense: number }>>;

/** Davr bo'yicha kirim/chiqim - valyuta bo'yicha alohida, ko'chirishlarsiz */
export async function cashflowByCurrency(range: Range): Promise<CashflowByCurrency> {
  const rows = await prisma.$queryRaw<{ c: Currency; income: number; expense: number }[]>`
    SELECT currency::text AS c,
           COALESCE(SUM(CASE WHEN type IN ('CASH_IN', 'BANK_IN') THEN amount END), 0)::float AS income,
           COALESCE(SUM(CASE WHEN type IN ('CASH_OUT', 'BANK_OUT') THEN amount END), 0)::float AS expense
    FROM "Payment"
    WHERE ${PAYMENT_EFFECTIVE} AND ${LEGACY_TRANSFER_EXCLUDE} AND ${rangeSql('"date"', range)}
    GROUP BY currency
  `;
  const out: CashflowByCurrency = {};
  for (const r of rows) {
    if (r.income === 0 && r.expense === 0) continue;
    out[r.c] = { income: r.income, expense: r.expense };
  }
  return out;
}

/** Oxirgi 12 oy (Toshkent oylari), faqat so'm; ko'chirishlarsiz */
export async function cashflowMonthly(months = 12) {
  const rows = await prisma.$queryRaw<{ m: string; income: number; expense: number }[]>`
    SELECT to_char(date_trunc('month', ("date" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Tashkent'), 'YYYY-MM') AS m,
           COALESCE(SUM(CASE WHEN type IN ('CASH_IN', 'BANK_IN') THEN amount END), 0)::float AS income,
           COALESCE(SUM(CASE WHEN type IN ('CASH_OUT', 'BANK_OUT') THEN amount END), 0)::float AS expense
    FROM "Payment"
    WHERE ${PAYMENT_EFFECTIVE} AND currency = 'UZS' AND ${LEGACY_TRANSFER_EXCLUDE}
      AND "date" >= (date_trunc('month', now() AT TIME ZONE 'Asia/Tashkent') - ${`${months - 1} months`}::interval) AT TIME ZONE 'Asia/Tashkent' AT TIME ZONE 'UTC'
    GROUP BY 1
  `;
  return rows;
}

// ── Qarz ────────────────────────────────────────────────────────

/** Barcha mijozlar qarzi: valyuta bo'yicha yig'indi (lib/debts.ts - yagona hisob) */
export async function debtTotals() {
  const map = await clientDebts(prisma);
  const total: DebtByCurrency = {};
  for (const d of map.values()) {
    for (const [c, v] of Object.entries(d.byCurrency) as [Currency, number][]) {
      total[c] = (total[c] ?? 0) + v;
    }
  }
  return { byCurrency: total, debtors: map.size };
}

// ── Kam qoldiq (mahsulot darajasida) ────────────────────────────

export interface LowStockProduct {
  id: string;
  name: string;
  sku: string;
  unitType: UnitType;
  remaining: number;
  threshold: number;
}

/** Qoldig'i chegaradan past (<=) mahsulotlar - eng kami birinchi. Lot emas, mahsulot */
export async function lowStockProducts(): Promise<LowStockProduct[]> {
  const products = await prisma.catalogProduct.findMany({
    where: { lowStockThreshold: { gt: 0 }, status: "active" },
    select: { id: true, name: true, displayName: true, sku: true, unitType: true, lowStockThreshold: true },
  });
  if (products.length === 0) return [];
  const stock = await stockByProduct(
    prisma,
    products.map((p) => p.id)
  );
  return products
    .map((p) => ({
      id: p.id,
      name: p.displayName || p.name,
      sku: p.sku,
      unitType: p.unitType,
      remaining: stock.get(p.id) ?? 0,
      threshold: p.lowStockThreshold,
    }))
    .filter((p) => p.remaining <= p.threshold)
    .sort((a, b) => a.remaining / a.threshold - b.remaining / b.threshold);
}

/** Kuzatiladigan (chegarasi qo'yilgan) mahsulotlar soni */
export async function trackedProductCount() {
  return prisma.catalogProduct.count({ where: { lowStockThreshold: { gt: 0 }, status: "active" } });
}

// ── Tannarx (taxminiy) ──────────────────────────────────────────

/** Summani so'mga o'giradi; o'girib bo'lmasa (kurs yo'q) null */
export function toUzs(amount: number, currency: string, usdRate: number | null): number | null {
  if (currency === "UZS") return amount;
  if (currency === "USD" && usdRate && usdRate > 0) return amount * usdRate;
  return null;
}

export interface LotCost {
  qty: number;
  cost: number | null;
  costCurrency: string;
}

/** Partiyalarning o'rtacha tannarxi (qoldiq bo'yicha tortilgan, bo'lmasa oddiy o'rtacha), so'mda */
export function avgLotCostUzs(lots: LotCost[], usdRate: number | null): number | null {
  const priced = lots
    .filter((l) => (l.cost ?? 0) > 0)
    .map((l) => ({ qty: l.qty, cost: toUzs(l.cost as number, l.costCurrency, usdRate) }))
    .filter((l): l is { qty: number; cost: number } => l.cost !== null);
  if (priced.length === 0) return null;
  const withQty = priced.filter((l) => l.qty > 0);
  if (withQty.length > 0) {
    const q = withQty.reduce((s, l) => s + l.qty, 0);
    return withQty.reduce((s, l) => s + l.qty * l.cost, 0) / q;
  }
  return priced.reduce((s, l) => s + l.cost, 0) / priced.length;
}

export interface CostedProduct {
  baseCost: number | null;
  baseCostCurrency: string;
  lots: LotCost[];
}

/** Mahsulot (xomashyo) bir birligining tannarxi: avval baseCost, keyin partiyalar o'rtachasi */
export function productUnitCostUzs(p: CostedProduct, usdRate: number | null): number | null {
  if ((p.baseCost ?? 0) > 0) {
    const v = toUzs(p.baseCost as number, p.baseCostCurrency, usdRate);
    if (v !== null) return v;
  }
  return avgLotCostUzs(p.lots, usdRate);
}

export interface CostedRecipe {
  outputQty: number;
  laborCost: number | null;
  laborCostCurrency: string;
  ingredients: { quantity: number; wastePercent: number; material: CostedProduct }[];
}

/**
 * Retsept bo'yicha tayyor mahsulot 1 birligining tannarxi:
 * (sum xomashyo miqdori x (1 + chiqindi%) x xomashyo tannarxi) / chiqish miqdori + ish haqi.
 * Tannarxi yo'q xomashyo `missing` ga sanaladi (narxi 0 deb olinadi).
 */
export function recipeUnitCostUzs(r: CostedRecipe, usdRate: number | null): { cost: number; missing: number } {
  let sum = 0;
  let missing = 0;
  for (const ing of r.ingredients) {
    const unit = productUnitCostUzs(ing.material, usdRate);
    if (unit === null) {
      missing += 1;
      continue;
    }
    sum += ing.quantity * (1 + (ing.wastePercent ?? 0) / 100) * unit;
  }
  const out = r.outputQty > 0 ? r.outputQty : 1;
  const labor = (r.laborCost ?? 0) > 0 ? (toUzs(r.laborCost as number, r.laborCostCurrency, usdRate) ?? 0) : 0;
  return { cost: sum / out + labor, missing };
}

export interface CostedItem {
  quantity: number;
  recipeId: string | null;
  product: CostedProduct & { recipes: (CostedRecipe & { id: string })[] };
}

/** Buyurtma qatori tannarxi (butun miqdor uchun). `missing` - tannarx topilmadi */
export function itemCostUzs(item: CostedItem, usdRate: number | null): { cost: number; missing: boolean } {
  const recipe =
    item.product.recipes.find((r) => r.id === item.recipeId) ?? (item.recipeId ? undefined : item.product.recipes[0]);
  if (recipe) {
    const r = recipeUnitCostUzs(recipe, usdRate);
    if (r.cost > 0 && r.missing === 0) return { cost: r.cost * item.quantity, missing: false };
    // Retsept to'liq narxlanmagan - mahsulotning o'z tannarxiga o'tamiz
    const own = productUnitCostUzs(item.product, usdRate);
    if (own !== null) return { cost: own * item.quantity, missing: false };
    return { cost: r.cost * item.quantity, missing: true };
  }
  const own = productUnitCostUzs(item.product, usdRate);
  if (own !== null) return { cost: own * item.quantity, missing: false };
  return { cost: 0, missing: true };
}

/** Buyurtma summasi so'mda (SQL bilan bir xil qoida: valyutali buyurtma kursi yo'q bo'lsa 0) */
export function orderAmountUzs(
  o: { agreedAmount: number | null; orderCurrency: string; exchangeRateSnapshot: number | null },
  fallbackRate: number | null = null
): number {
  const a = o.agreedAmount ?? 0;
  return o.orderCurrency === "UZS" ? a : a * (o.exchangeRateSnapshot && o.exchangeRateSnapshot > 0 ? o.exchangeRateSnapshot : (fallbackRate ?? 0));
}

export interface CostMovement {
  type: string;
  qty: number;
  reason: string | null;
  inventoryLot: { cost: number | null; costCurrency: string } | null;
}

/**
 * Buyurtmaning haqiqiy tannarxi: ombor harakatlari (StockMovement) bo'yicha
 * sof miqdor (OUT - IN) x partiya tannarxi. MANUFACTURING buyurtmada faqat xomashyo
 * (BOM), qolgan turlarda sotuv (SALE) hisoblanadi - tayyor mahsulot ikki marta sanalmasin.
 * Harakat yo'q bo'lsa null (eski ma'lumot - taxminiy hisobga o'tiladi).
 */
export function movementCostUzs(
  orderType: string,
  movements: CostMovement[],
  usdRate: number | null
): { cost: number; missing: boolean } | null {
  const out = orderType === "MANUFACTURING" ? STOCK_REASON.BOM_OUT : STOCK_REASON.SALE_OUT;
  const back = orderType === "MANUFACTURING" ? STOCK_REASON.BOM_RETURN : STOCK_REASON.SALE_RETURN;
  let cost = 0;
  let missing = false;
  let any = false;
  for (const m of movements) {
    const sign = m.reason === out && m.type === "OUT" ? 1 : m.reason === back && m.type === "IN" ? -1 : 0;
    if (sign === 0) continue;
    any = true;
    const c = m.inventoryLot?.cost ?? 0;
    const u = c > 0 ? toUzs(c, m.inventoryLot?.costCurrency ?? "UZS", usdRate) : null;
    if (u === null) {
      missing = true;
      continue;
    }
    cost += sign * m.qty * u;
  }
  return any ? { cost, missing } : null;
}

export function marginPercent(revenue: number, profit: number): number {
  return revenue > 0 ? (profit / revenue) * 100 : 0;
}

// ── Mijoz marjasi ───────────────────────────────────────────────

export interface ClientMarginRow {
  /** null - mijozsiz (kassa/chakana) buyurtmalar */
  clientId: string | null;
  clientName: string;
  ordersCount: number;
  revenue: number;
  cogs: number;
  discount: number;
  delivery: number;
  profit: number;
  marginPct: number;
  /** Tannarxi topilmagan qatorlar soni */
  missingCost: number;
}

export async function currentUsdRate(): Promise<number | null> {
  const s = await prisma.setting.findUnique({ where: { key: "exchange_rate_usd" } });
  const rate = (s?.value as { rate?: number } | null)?.rate;
  return rate && rate > 0 ? rate : null;
}

export async function clientMarginRows(range: { from: Date; to: Date }): Promise<{ rows: ClientMarginRow[]; usdRate: number | null }> {
  const usdRate = await currentUsdRate();
  const orders = await prisma.order.findMany({
    where: { status: { not: "CANCELLED" }, createdAt: { gte: range.from, lte: range.to } },
    select: {
      clientId: true,
      clientNameSnapshot: true,
      agreedAmount: true,
      orderCurrency: true,
      exchangeRateSnapshot: true,
      discountAmount: true,
      deliveryCost: true,
      deliveryCostCurrency: true,
      client: { select: { name: true } },
      type: true,
      stockMovements: {
        where: { reason: { in: [STOCK_REASON.BOM_OUT, STOCK_REASON.BOM_RETURN, STOCK_REASON.SALE_OUT, STOCK_REASON.SALE_RETURN] } },
        select: { type: true, qty: true, reason: true, inventoryLot: { select: { cost: true, costCurrency: true } } },
      },
      items: {
        select: {
          quantity: true,
          recipeId: true,
          catalogProduct: {
            select: {
              baseCost: true,
              baseCostCurrency: true,
              lots: { where: { status: "active" }, select: { qty: true, cost: true, costCurrency: true } },
              recipes: {
                where: { isActive: true },
                orderBy: { createdAt: "asc" },
                select: {
                  id: true,
                  outputQty: true,
                  laborCost: true,
                  laborCostCurrency: true,
                  ingredients: {
                    select: {
                      quantity: true,
                      wastePercent: true,
                      materialProduct: {
                        select: {
                          baseCost: true,
                          baseCostCurrency: true,
                          lots: { where: { status: "active" }, select: { qty: true, cost: true, costCurrency: true } },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  });

  const map = new Map<string, ClientMarginRow>();
  for (const o of orders) {
    const key = o.clientId ?? "__none__";
    const rate = o.exchangeRateSnapshot && o.exchangeRateSnapshot > 0 ? o.exchangeRateSnapshot : usdRate;
    const revenue = orderAmountUzs(o, usdRate);
    let cogs = 0;
    let missingCost = 0;
    // Haqiqiy sarf (ombor harakatlari) bo'lsa - shu; yo'q bo'lsa taxminiy hisob
    const real = movementCostUzs(o.type, o.stockMovements, rate);
    for (const it of real ? [] : o.items) {
      const p = it.catalogProduct;
      const res = itemCostUzs(
        {
          quantity: it.quantity,
          recipeId: it.recipeId,
          product: {
            baseCost: p.baseCost,
            baseCostCurrency: p.baseCostCurrency,
            lots: p.lots,
            recipes: p.recipes.map((r) => ({
              id: r.id,
              outputQty: r.outputQty,
              laborCost: r.laborCost,
              laborCostCurrency: r.laborCostCurrency,
              ingredients: r.ingredients.map((g) => ({
                quantity: g.quantity,
                wastePercent: g.wastePercent,
                material: g.materialProduct,
              })),
            })),
          },
        },
        rate
      );
      cogs += res.cost;
      if (res.missing) missingCost += 1;
    }
    if (real) {
      cogs = real.cost;
      if (real.missing) missingCost += 1;
    }
    const delivery =
      (o.deliveryCost ?? 0) > 0 ? (toUzs(o.deliveryCost as number, o.deliveryCostCurrency ?? "UZS", rate) ?? 0) : 0;
    // agreedAmount chegirmadan keyingi summa - chegirma alohida ayirilmaydi
    const discount = toUzs(o.discountAmount, o.orderCurrency, rate) ?? 0;
    const profit = revenue - cogs - delivery;
    const row = map.get(key) ?? {
      clientId: o.clientId,
      clientName: o.client?.name ?? (o.clientId ? "-" : "Mijozsiz (kassa, chakana)"),
      ordersCount: 0,
      revenue: 0,
      cogs: 0,
      discount: 0,
      delivery: 0,
      profit: 0,
      marginPct: 0,
      missingCost: 0,
    };
    row.ordersCount += 1;
    row.revenue += revenue;
    row.cogs += cogs;
    row.discount += discount;
    row.delivery += delivery;
    row.profit += profit;
    row.missingCost += missingCost;
    row.marginPct = marginPercent(row.revenue, row.profit);
    map.set(key, row);
  }
  return { rows: Array.from(map.values()), usdRate };
}

/** Valyutalar bo'yicha summa: "1 200 000 so'm + $300" - bo'sh bo'lsa `empty` */
export function sumByCurrencyText(
  d: Partial<Record<Currency, number>>,
  fmt: (n: number, c: string) => string,
  empty = "-"
): string {
  const parts = (Object.entries(d) as [Currency, number][]).filter(([, v]) => Math.abs(v) > 0.009).map(([c, v]) => fmt(v, c));
  return parts.length ? parts.join(" + ") : empty;
}
