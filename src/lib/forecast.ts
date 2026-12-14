// Ombor prognozi: tugash vaqti, eng ko'p sotilganlar, qotib qolgan tovar,
// buyurtma tavsiyasi.
//
// Ikki qism:
//  1) SOF hisob (`computeForecast`, `consumptionEvents`, `dailySeries`) -
//     bazaga murojaat qilmaydi, vitest bilan testlanadi.
//  2) `loadForecastInput` - Prisma'dan kerakli ma'lumotni yig'adi.
//
// Iste'mol (consumption) = StockMovement OUT/WASTE (ko'chirish va tuzatishsiz)
// minus qaytarilganlari (BOM_RETURN / SALE_RETURN) PLUS ombor harakati yozilmagan
// eski buyurtmalar uchun OrderItem talabi. Buyurtmada SALE_OUT harakati bo'lsa,
// uning OrderItem'i QAYTA sanalmaydi (ikki marta hisoblashdan saqlanish).
// Birliklar hech qachon aralashtirilmaydi (M2 + DONA yo'q).

import type { Currency, Prisma, UnitType } from "@prisma/client";
import { STOCK_REASON } from "./stock";

type Db = Prisma.TransactionClient;

const DAY = 86_400_000;
export const FORECAST_WINDOWS = [14, 30, 60, 90] as const;
export const DEFAULT_LEAD_DAYS = 7;
export const DEFAULT_COVER_DAYS = 30;
const SAFETY_DAYS = 7;
const DEAD_DAYS = 60;
const SLOW_DAYS = 30;

/** Sotuv deb hisoblanadigan buyurtma holatlari (bekor va taklif bosqichlari yo'q) */
export const SOLD_STATUSES = [
  "BUYURTMA_OLINDI",
  "YETKAZILMOQDA",
  "YAKUNLANDI",
  "NEW",
  "PROCESSING",
  "READY",
  "DELIVERED",
] as const;

// ---------- Kirish turlari ----------

export interface FcProduct {
  id: string;
  name: string;
  sku: string;
  unitType: UnitType;
  isSellable: boolean;
  /** Retsepti bor - buyurtma bo'yicha ishlab chiqariladi, ombor qoldig'i yuritilmaydi */
  hasRecipe: boolean;
  lowStockThreshold: number;
  unitQuantity: number;
  baseCost: number | null;
  baseCostCurrency: Currency;
}

export interface FcLot {
  productId: string;
  warehouseId: string;
  qty: number;
  cost: number | null;
  costCurrency: Currency;
  createdAt: Date;
}

export interface FcMovement {
  productId: string;
  warehouseId: string;
  type: "IN" | "OUT" | "ADJUST" | "WASTE";
  reason: string | null;
  qty: number;
  at: Date;
  orderId: string | null;
}

export interface FcOrderItem {
  orderId: string;
  productId: string;
  qty: number;
  unitType: UnitType;
  unitPrice: number;
  currency: Currency;
  at: Date;
  /** Ishlab chiqarish buyurtmasida tayyor mahsulot omborda yuritilmaydi - talabga qo'shilmaydi */
  orderType: string;
}

export interface ForecastInput {
  now: Date;
  windowDays: number;
  leadDays?: number;
  coverDays?: number;
  /** Berilsa: qoldiq va harakatlar faqat shu ombor bo'yicha (sotuv talabi omborga bo'linmaydi) */
  warehouseId?: string | null;
  products: FcProduct[];
  lots: FcLot[];
  movements: FcMovement[];
  orderItems: FcOrderItem[];
  /** SALE_OUT harakati yozilgan buyurtmalar (oynadan tashqaridagilari ham) */
  ordersWithSaleMovement?: Iterable<string>;
  /** Mahsulotning butun tarixdagi oxirgi chiqim/sotuv sanasi */
  lastActivityAt?: Record<string, Date | string>;
}

// ---------- Chiqish turlari ----------

export type RunoutStatus =
  | "out" // qoldiq 0, iste'mol bor
  | "critical" // <= 7 kun
  | "soon" // <= 14 kun
  | "watch" // <= 30 kun
  | "ok"
  | "no_data" // qoldiq bor, tarix yo'q
  | "idle" // qoldiq 0 va iste'mol yo'q - e'tiborga olinmaydi
  | "skip"; // buyurtma bo'yicha ishlab chiqariladigan tayyor mahsulot

export interface ForecastRow {
  id: string;
  name: string;
  sku: string;
  unitType: UnitType;
  stock: number;
  consumed: number;
  dailyRate: number;
  effectiveDays: number;
  consumeEvents: number;
  daysLeft: number | null;
  runOutDate: Date | null;
  status: RunoutStatus;
  /** Ma'lumot kam (3 dan kam hodisa yoki 7 kundan kam tarix) - "Taxminiy" */
  lowConfidence: boolean;
  /** Boshqa birlikdagi buyurtma qatorlari o'tkazib yuborilgan */
  mixedUnits: boolean;
}

export interface FastMover {
  id: string;
  name: string;
  sku: string;
  unitType: UnitType;
  cur: number;
  prev: number;
  orders: number;
  /** null - oldingi davrda sotuv bo'lmagan */
  trendPct: number | null;
  isNew: boolean;
  revenue: Partial<Record<Currency, number>>;
}

export interface FastMoverGroup {
  unitType: UnitType;
  rows: FastMover[];
}

export interface DeadStockRow {
  id: string;
  name: string;
  sku: string;
  unitType: UnitType;
  stock: number;
  tier: "dead" | "slow";
  daysIdle: number;
  /** Qotib qolgan summa valyuta bo'yicha */
  frozenValue: Partial<Record<Currency, number>>;
  valueUnknown: boolean;
}

export interface ReorderRow {
  id: string;
  name: string;
  sku: string;
  unitType: UnitType;
  stock: number;
  dailyRate: number;
  daysLeft: number | null;
  suggestedQty: number;
  basis: "forecast" | "threshold";
  estCost: number | null;
  costCurrency: Currency;
  lowConfidence: boolean;
}

export interface ForecastResult {
  rows: ForecastRow[];
  fastMovers: FastMoverGroup[];
  dead: DeadStockRow[];
  reorder: ReorderRow[];
}

// ---------- Yordamchilar ----------

export interface ConsumptionEvent {
  productId: string;
  /** + iste'mol, - qaytarish */
  qty: number;
  at: Date;
  orderId: string | null;
  source: "movement" | "demand";
}

const startsWith = (s: string | null, p: string) => !!s && s.startsWith(p);

/**
 * Buyurtma qatorining amaldagi birligi. Eski qatorlar birligini yozmagan
 * (doim standart "DONA" qolgan, miqdor esa mahsulotning o'z birligida
 * kiritilgan) - ular mahsulot birligida hisoblanadi. Haqiqiy farq
 * (masalan M2 va KG) o'zgarishsiz qaytadi va aralashtirilmaydi.
 */
export function effectiveLineUnit(productUnit: string, lineUnit: string): string {
  return lineUnit === "DONA" && productUnit !== "DONA" ? productUnit : lineUnit;
}

/** Iste'mol hodisalari + birligi mos kelmagan mahsulotlar */
export function consumptionEvents(input: ForecastInput): {
  events: ConsumptionEvent[];
  mixedUnits: Set<string>;
} {
  const events: ConsumptionEvent[] = [];
  const mixedUnits = new Set<string>();
  const wh = input.warehouseId || null;
  const productUnit = new Map(input.products.map((p) => [p.id, p.unitType]));
  const hasSaleMove = new Set<string>(input.ordersWithSaleMovement ?? []);

  for (const m of input.movements) {
    if (m.reason === STOCK_REASON.SALE_OUT && m.orderId) hasSaleMove.add(m.orderId);
    if (wh && m.warehouseId !== wh) continue;
    if (m.type === "OUT") {
      if (startsWith(m.reason, STOCK_REASON.TRANSFER_OUT)) continue;
      events.push({ productId: m.productId, qty: m.qty, at: m.at, orderId: m.orderId, source: "movement" });
    } else if (m.type === "WASTE") {
      events.push({ productId: m.productId, qty: m.qty, at: m.at, orderId: m.orderId, source: "movement" });
    } else if (m.type === "IN") {
      if (startsWith(m.reason, STOCK_REASON.BOM_RETURN) || startsWith(m.reason, STOCK_REASON.SALE_RETURN)) {
        events.push({ productId: m.productId, qty: -m.qty, at: m.at, orderId: m.orderId, source: "movement" });
      }
    }
    // ADJUST va boshqa IN (kirim, ko'chirish) - iste'mol emas
  }

  // Talab (OrderItem) - faqat ombor harakati yozilmagan buyurtmalar uchun.
  // Omborga bo'lib bo'lmaydi, shuning uchun ombor filtri bo'lsa o'tkazib yuboriladi.
  if (!wh) {
    for (const it of input.orderItems) {
      if (it.orderType === "MANUFACTURING") continue;
      if (hasSaleMove.has(it.orderId)) continue;
      const unit = productUnit.get(it.productId);
      if (!unit) continue;
      if (unit !== effectiveLineUnit(unit, it.unitType)) {
        mixedUnits.add(it.productId);
        continue;
      }
      events.push({ productId: it.productId, qty: it.qty, at: it.at, orderId: it.orderId, source: "demand" });
    }
  }
  return { events, mixedUnits };
}

/** Kunlik iste'mol qatori (Toshkent kuni bo'yicha) - grafik uchun */
export function dailySeries(
  events: ConsumptionEvent[],
  now: Date,
  days: number
): { date: string; qty: number }[] {
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" });
  const out: { date: string; qty: number }[] = [];
  const idx = new Map<string, number>();
  for (let i = days - 1; i >= 0; i--) {
    const d = fmt.format(new Date(now.getTime() - i * DAY));
    idx.set(d, out.length);
    out.push({ date: d, qty: 0 });
  }
  for (const e of events) {
    const k = idx.get(fmt.format(e.at));
    if (k !== undefined) out[k].qty += e.qty;
  }
  return out.map((r) => ({ ...r, qty: Math.max(0, r.qty) }));
}

/** Qoldiq holati: Tugagan / Kam qoldiq / Yetarli (chegara > 0 bo'lsagina "kam") */
export function stockLevel(stock: number, threshold: number): "out" | "low" | "ok" {
  if (stock <= 1e-9) return "out";
  if (threshold > 0 && stock <= threshold) return "low";
  return "ok";
}

/** Tugash tasniflari: kunlar -> bucket */
export function bucketFor(daysLeft: number): RunoutStatus {
  if (daysLeft <= 7) return "critical";
  if (daysLeft <= 14) return "soon";
  if (daysLeft <= 30) return "watch";
  return "ok";
}

function roundUpTo(qty: number, step: number) {
  if (!(step > 1)) return qty;
  return Math.ceil(qty / step) * step;
}

// ---------- Asosiy hisob ----------

export function computeForecast(input: ForecastInput): ForecastResult {
  const { now, windowDays } = input;
  const lead = input.leadDays ?? DEFAULT_LEAD_DAYS;
  const cover = input.coverDays ?? DEFAULT_COVER_DAYS;
  const wh = input.warehouseId || null;
  const winStart = new Date(now.getTime() - windowDays * DAY);
  const prevStart = new Date(now.getTime() - 2 * windowDays * DAY);

  const { events, mixedUnits } = consumptionEvents(input);
  const evByProduct = new Map<string, ConsumptionEvent[]>();
  for (const e of events) {
    const a = evByProduct.get(e.productId);
    if (a) a.push(e);
    else evByProduct.set(e.productId, [e]);
  }
  const lotsByProduct = new Map<string, FcLot[]>();
  for (const l of input.lots) {
    if (wh && l.warehouseId !== wh) continue;
    const a = lotsByProduct.get(l.productId);
    if (a) a.push(l);
    else lotsByProduct.set(l.productId, [l]);
  }

  const rows: ForecastRow[] = [];
  const dead: DeadStockRow[] = [];
  const reorder: ReorderRow[] = [];

  for (const p of input.products) {
    const lots = lotsByProduct.get(p.id) ?? [];
    const stock = Math.max(0, lots.reduce((s, l) => s + Math.max(0, l.qty), 0));
    const evs = evByProduct.get(p.id) ?? [];
    const inWin = evs.filter((e) => e.at >= winStart && e.at <= now);
    const consumed = Math.max(0, inWin.reduce((s, e) => s + e.qty, 0));
    const consumeEvents = inWin.filter((e) => e.qty > 0).length;

    const firstEvent = evs.filter((e) => e.qty > 0).reduce<Date | null>((m, e) => (!m || e.at < m ? e.at : m), null);
    const firstLot = lots.reduce<Date | null>((m, l) => (!m || l.createdAt < m ? l.createdAt : m), null);
    const firstActivity =
      firstEvent && firstLot ? (firstEvent < firstLot ? firstEvent : firstLot) : (firstEvent ?? firstLot);
    const effectiveDays = firstActivity
      ? Math.min(windowDays, Math.max(1, Math.ceil((now.getTime() - firstActivity.getTime()) / DAY)))
      : windowDays;

    const dailyRate = consumed > 0 ? consumed / effectiveDays : 0;
    const daysLeft = dailyRate > 0 ? stock / dailyRate : null;
    const runOutDate = daysLeft !== null ? new Date(now.getTime() + Math.ceil(daysLeft) * DAY) : null;
    const lowConfidence = dailyRate > 0 && (consumeEvents < 3 || effectiveDays < 7);

    let status: RunoutStatus;
    if (p.hasRecipe && lots.length === 0) status = "skip";
    else if (stock <= 1e-9 && dailyRate > 0) status = "out";
    else if (stock <= 1e-9) status = "idle";
    else if (daysLeft === null) status = "no_data";
    else status = bucketFor(daysLeft);

    rows.push({
      id: p.id,
      name: p.name,
      sku: p.sku,
      unitType: p.unitType,
      stock,
      consumed,
      dailyRate,
      effectiveDays,
      consumeEvents,
      daysLeft: status === "out" ? 0 : daysLeft,
      runOutDate: status === "out" ? now : runOutDate,
      status,
      lowConfidence,
      mixedUnits: mixedUnits.has(p.id),
    });

    // --- Qotib qolgan tovar ---
    if (stock > 1e-9 && firstLot) {
      const last = [input.lastActivityAt?.[p.id], ...evs.filter((e) => e.qty > 0).map((e) => e.at)]
        .filter((d): d is Date | string => !!d)
        .map((d) => new Date(d))
        .reduce<Date | null>((m, d) => (!m || d > m ? d : m), null);
      const idleRef = last ?? firstLot;
      const daysIdle = Math.floor((now.getTime() - idleRef.getTime()) / DAY);
      const ageDays = Math.floor((now.getTime() - firstLot.getTime()) / DAY);
      const tier = daysIdle >= DEAD_DAYS && ageDays >= DEAD_DAYS ? "dead" : daysIdle >= SLOW_DAYS && ageDays >= SLOW_DAYS ? "slow" : null;
      if (tier) {
        const frozen: Partial<Record<Currency, number>> = {};
        let unknown = false;
        for (const l of lots) {
          if (l.qty <= 0) continue;
          if (l.cost == null) unknown = true;
          else frozen[l.costCurrency] = (frozen[l.costCurrency] ?? 0) + l.qty * l.cost;
        }
        dead.push({
          id: p.id,
          name: p.name,
          sku: p.sku,
          unitType: p.unitType,
          stock,
          tier,
          daysIdle,
          frozenValue: frozen,
          valueUnknown: unknown,
        });
      }
    }

    // --- Buyurtma tavsiyasi ---
    if (status !== "skip") {
      const forecastTrigger = dailyRate > 0 && (daysLeft ?? Infinity) <= lead + SAFETY_DAYS;
      const low = stockLevel(stock, p.lowStockThreshold) !== "ok" && p.lowStockThreshold > 0;
      if (forecastTrigger || low) {
        const forecastQty = dailyRate > 0 ? Math.max(0, Math.ceil(dailyRate * (lead + cover) - stock)) : 0;
        const thresholdQty = low ? Math.max(0, p.lowStockThreshold * 2 - stock) : 0;
        const useForecast = forecastQty >= thresholdQty && forecastQty > 0;
        const raw = useForecast ? forecastQty : thresholdQty;
        const qty = roundUpTo(raw, p.unitQuantity);
        if (qty > 0) {
          reorder.push({
            id: p.id,
            name: p.name,
            sku: p.sku,
            unitType: p.unitType,
            stock,
            dailyRate,
            daysLeft: status === "out" ? 0 : daysLeft,
            suggestedQty: qty,
            basis: useForecast ? "forecast" : "threshold",
            estCost: p.baseCost != null ? qty * p.baseCost : null,
            costCurrency: p.baseCostCurrency,
            lowConfidence: useForecast && lowConfidence,
          });
        }
      }
    }
  }

  // --- Eng ko'p sotilganlar (joriy davr vs oldingi davr) ---
  const prodById = new Map(input.products.map((p) => [p.id, p]));
  const agg = new Map<string, { cur: number; prev: number; orders: Set<string>; revenue: Partial<Record<Currency, number>> }>();
  for (const it of input.orderItems) {
    const p = prodById.get(it.productId);
    if (!p || p.unitType !== effectiveLineUnit(p.unitType, it.unitType)) continue; // birliklar aralashmaydi
    if (it.at < prevStart || it.at > now) continue;
    let a = agg.get(it.productId);
    if (!a) {
      a = { cur: 0, prev: 0, orders: new Set(), revenue: {} };
      agg.set(it.productId, a);
    }
    if (it.at >= winStart) {
      a.cur += it.qty;
      a.orders.add(it.orderId);
      a.revenue[it.currency] = (a.revenue[it.currency] ?? 0) + it.qty * it.unitPrice;
    } else {
      a.prev += it.qty;
    }
  }
  const byUnit = new Map<UnitType, FastMover[]>();
  for (const [id, a] of agg) {
    if (a.cur <= 0) continue;
    const p = prodById.get(id)!;
    const mover: FastMover = {
      id,
      name: p.name,
      sku: p.sku,
      unitType: p.unitType,
      cur: a.cur,
      prev: a.prev,
      orders: a.orders.size,
      trendPct: a.prev > 0 ? ((a.cur - a.prev) / a.prev) * 100 : null,
      isNew: a.prev <= 0,
      revenue: a.revenue,
    };
    const arr = byUnit.get(p.unitType);
    if (arr) arr.push(mover);
    else byUnit.set(p.unitType, [mover]);
  }
  const fastMovers: FastMoverGroup[] = [...byUnit.entries()]
    .map(([unitType, list]) => ({ unitType, rows: list.sort((x, y) => y.cur - x.cur).slice(0, 10) }))
    .sort((a, b) => b.rows.length - a.rows.length);

  // Tartiblash
  const rank: Record<RunoutStatus, number> = { out: 0, critical: 1, soon: 2, watch: 3, ok: 4, no_data: 5, idle: 6, skip: 7 };
  rows.sort((a, b) => rank[a.status] - rank[b.status] || (a.daysLeft ?? 1e9) - (b.daysLeft ?? 1e9));
  dead.sort((a, b) => b.daysIdle - a.daysIdle);
  reorder.sort((a, b) => (a.daysLeft ?? 1e9) - (b.daysLeft ?? 1e9));

  return { rows, fastMovers, dead, reorder };
}

// ---------- Prisma'dan yuklash ----------

/** Prognoz uchun kerakli ma'lumotni bazadan yig'adi (guruhlangan so'rovlar, N+1 yo'q) */
export async function loadForecastInput(
  db: Db,
  opts: { windowDays?: number; warehouseId?: string | null; productIds?: string[]; now?: Date; leadDays?: number; coverDays?: number } = {}
): Promise<ForecastInput> {
  const now = opts.now ?? new Date();
  const windowDays = opts.windowDays ?? 30;
  const since = new Date(now.getTime() - 2 * windowDays * DAY);
  const idFilter = opts.productIds ? { in: opts.productIds } : undefined;

  const productRows = await db.catalogProduct.findMany({
    where: { status: "active", ...(idFilter ? { id: idFilter } : {}) },
    select: {
      id: true,
      name: true,
      sku: true,
      unitType: true,
      isSellable: true,
      lowStockThreshold: true,
      unitQuantity: true,
      baseCost: true,
      baseCostCurrency: true,
      _count: { select: { recipes: true } },
    },
  });
  const ids = productRows.map((p) => p.id);
  const idIn = { in: ids };

  const [lotRows, moveRows, itemRows, lastOut, lastSale] = await Promise.all([
    db.inventoryLot.findMany({
      where: { catalogProductId: idIn, status: "active", ...(opts.warehouseId ? { warehouseId: opts.warehouseId } : {}) },
      select: { catalogProductId: true, warehouseId: true, qty: true, cost: true, costCurrency: true, createdAt: true },
    }),
    db.stockMovement.findMany({
      where: {
        catalogProductId: idIn,
        createdAt: { gte: since },
        OR: [
          { type: { in: ["OUT", "WASTE"] } },
          { type: "IN", reason: { in: [STOCK_REASON.BOM_RETURN, STOCK_REASON.SALE_RETURN] } },
        ],
      },
      select: { catalogProductId: true, warehouseId: true, type: true, reason: true, qty: true, createdAt: true, orderId: true },
    }),
    db.orderItem.findMany({
      where: { catalogProductId: idIn, order: { status: { in: [...SOLD_STATUSES] }, createdAt: { gte: since } } },
      select: {
        orderId: true,
        catalogProductId: true,
        quantity: true,
        unitType: true,
        unitPrice: true,
        currency: true,
        order: { select: { createdAt: true, type: true } },
      },
    }),
    db.stockMovement.groupBy({
      by: ["catalogProductId"],
      where: {
        catalogProductId: idIn,
        type: { in: ["OUT", "WASTE"] },
        OR: [{ reason: null }, { NOT: { reason: { startsWith: STOCK_REASON.TRANSFER_OUT } } }],
      },
      _max: { createdAt: true },
    }),
    // Oxirgi sotuv sanasi (bekor qilinmagan buyurtmalar)
    db.$queryRaw<{ id: string; last: Date }[]>`
      SELECT oi."catalogProductId" AS id, MAX(o."createdAt") AS last
      FROM "OrderItem" oi JOIN "Order" o ON o.id = oi."orderId"
      WHERE o.status <> 'CANCELLED'
      GROUP BY 1`,
  ]);

  const orderIds = [...new Set(itemRows.map((r) => r.orderId))];
  const saleMoves = orderIds.length
    ? await db.stockMovement.findMany({
        where: { orderId: { in: orderIds }, reason: STOCK_REASON.SALE_OUT },
        select: { orderId: true },
        distinct: ["orderId"],
      })
    : [];

  const lastActivityAt: Record<string, Date> = {};
  for (const r of lastOut) if (r._max.createdAt) lastActivityAt[r.catalogProductId] = r._max.createdAt;
  const idSet = new Set(ids);
  for (const o of lastSale) {
    if (!idSet.has(o.id)) continue;
    const cur = lastActivityAt[o.id];
    if (!cur || o.last > cur) lastActivityAt[o.id] = o.last;
  }

  return {
    now,
    windowDays,
    leadDays: opts.leadDays,
    coverDays: opts.coverDays,
    warehouseId: opts.warehouseId ?? null,
    products: productRows.map((p) => ({
      id: p.id,
      name: p.name,
      sku: p.sku,
      unitType: p.unitType,
      isSellable: p.isSellable,
      hasRecipe: p._count.recipes > 0,
      lowStockThreshold: p.lowStockThreshold,
      unitQuantity: p.unitQuantity,
      baseCost: p.baseCost,
      baseCostCurrency: p.baseCostCurrency,
    })),
    lots: lotRows.map((l) => ({
      productId: l.catalogProductId,
      warehouseId: l.warehouseId,
      qty: l.qty,
      cost: l.cost,
      costCurrency: l.costCurrency,
      createdAt: l.createdAt,
    })),
    movements: moveRows.map((m) => ({
      productId: m.catalogProductId,
      warehouseId: m.warehouseId,
      type: m.type,
      reason: m.reason,
      qty: m.qty,
      at: m.createdAt,
      orderId: m.orderId,
    })),
    orderItems: itemRows.map((r) => ({
      orderId: r.orderId,
      productId: r.catalogProductId,
      qty: r.quantity,
      unitType: r.unitType,
      unitPrice: r.unitPrice,
      currency: r.currency,
      at: r.order.createdAt,
      orderType: r.order.type,
    })),
    ordersWithSaleMovement: saleMoves.map((m) => m.orderId).filter((x): x is string => !!x),
    lastActivityAt,
  };
}

/** Qulay: yuklash + hisoblash */
export async function loadForecast(
  db: Db,
  opts: Parameters<typeof loadForecastInput>[1] = {}
): Promise<{ input: ForecastInput; result: ForecastResult }> {
  const input = await loadForecastInput(db, opts);
  return { input, result: computeForecast(input) };
}

// ---------- Ko'rsatish yordamchilari ----------

export const runoutLabel: Record<RunoutStatus, string> = {
  out: "Tugagan",
  critical: "Tez tugaydi",
  soon: "Yaqinda",
  watch: "Kuzatuv",
  ok: "Yetarli",
  no_data: "Ma'lumot yo'q",
  idle: "-",
  skip: "-",
};

export const runoutChip: Record<RunoutStatus, string> = {
  out: "bg-rose-50 text-rose-700 border border-rose-200",
  critical: "bg-rose-50 text-rose-700 border border-rose-200",
  soon: "bg-amber-50 text-amber-700 border border-amber-200",
  watch: "bg-blue-50 text-blue-700 border border-blue-200",
  ok: "bg-emerald-50 text-emerald-700 border border-emerald-200",
  no_data: "bg-slate-100 text-slate-700 border border-slate-200",
  idle: "bg-slate-100 text-slate-700 border border-slate-200",
  skip: "bg-slate-100 text-slate-700 border border-slate-200",
};

/** "~12 kun" / "Tugagan" / "Ma'lumot yo'q" */
export function daysLeftText(r: Pick<ForecastRow, "status" | "daysLeft">): string {
  if (r.status === "out") return "Tugagan";
  if (r.status === "idle" || r.status === "skip") return "-";
  if (r.daysLeft === null) return "Ma'lumot yo'q";
  const d = Math.ceil(r.daysLeft);
  return d > 365 ? "1 yildan ko'p" : `~${d} kun`;
}
