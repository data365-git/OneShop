// Ombor qoldig'ini o'zgartiradigan yagona joy (sotuv, ishlab chiqarish,
// kirim, hisobdan chiqarish, ko'chirish).
//
// Asosiy qoida - NET hisob: buyurtma bo'yicha qaytarish har doim
// "shu buyurtma uchun hali qaytarilmagan miqdor" (OUT - IN, lot bo'yicha)
// asosida qilinadi. Shuning uchun holatni oldinga-orqaga bir necha marta
// o'zgartirish qoldiqni ikki marta ayirmaydi va ikki marta qaytarmaydi.
//
// Yetishmovchilik BLOKLAMAYDI (loyiha qarori, production.ts): lot nolgacha
// ayiriladi, yetmagan qism `shortage` sifatida qaytariladi va chaqiruvchi
// foydalanuvchiga ogohlantirish ko'rsatadi.

import type { Prisma } from "@prisma/client";

type Tx = Prisma.TransactionClient;

/** StockMovement.reason qiymatlari - hisobotlar va prognoz shularga tayanadi */
export const STOCK_REASON = {
  BOM_OUT: "Retsept (BOM) iste'moli",
  BOM_RETURN: "Retsept iste'moli qaytarildi (holat orqaga)",
  SALE_OUT: "Sotuv",
  SALE_RETURN: "Sotuv qaytarildi",
  RECEIPT: "Kirim",
  WRITE_OFF: "Hisobdan chiqarish",
  ADJUST: "Qoldiq tuzatildi",
  TRANSFER_OUT: "Ko'chirish (chiqim)",
  TRANSFER_IN: "Ko'chirish (kirim)",
  /** Ishlab chiqarish: tayyor mahsulot omborga kirdi (READY) */
  PROD_IN: "Ishlab chiqarildi (tayyor mahsulot)",
  /** Ishlab chiqarish orqaga qaytarildi / bekor qilindi - tayyor mahsulot chiqarildi */
  PROD_RETURN: "Ishlab chiqarish qaytarildi",
} as const;

export type StockKind = "BOM" | "SALE";

/**
 * FIFO tartibi: eng eski partiya birinchi. Sanasi yo'q (eski, qo'lda
 * kiritilgan) partiyalar ENG ESKI hisoblanadi - Postgres "asc"da NULL'ni
 * oxiriga qo'yadi, shuning uchun aniq "nulls: first".
 */
const FIFO_ORDER: Prisma.InventoryLotOrderByWithRelationInput[] = [
  { purchaseDate: { sort: "asc", nulls: "first" } },
  { createdAt: "asc" },
];

const KIND_REASONS: Record<StockKind, { out: string; back: string }> = {
  BOM: { out: STOCK_REASON.BOM_OUT, back: STOCK_REASON.BOM_RETURN },
  SALE: { out: STOCK_REASON.SALE_OUT, back: STOCK_REASON.SALE_RETURN },
};

export interface StockLine {
  catalogProductId: string;
  qty: number;
  /** Ogohlantirishda ko'rsatish uchun */
  name?: string;
}

export interface StockShortage {
  catalogProductId: string;
  name: string;
  requested: number;
  missing: number;
}

export interface LowStockAlert {
  catalogProductId: string;
  name: string;
  remaining: number;
  threshold: number;
}

/** Mahsulotlar bo'yicha joriy qoldiq (faol lotlar yig'indisi) */
export async function stockByProduct(
  db: Tx,
  productIds?: string[]
): Promise<Map<string, number>> {
  const rows = await db.inventoryLot.groupBy({
    by: ["catalogProductId"],
    where: {
      status: "active",
      ...(productIds ? { catalogProductId: { in: productIds } } : {}),
    },
    _sum: { qty: true },
  });
  return new Map(rows.map((r) => [r.catalogProductId, r._sum.qty ?? 0]));
}

/**
 * Buyurtma bo'yicha hali qaytarilmagan iste'mol - lot bo'yicha.
 * > 0 bo'lsa, shu buyurtma ombordan shuncha olgan va hali qaytarmagan.
 */
export async function netConsumedByLot(
  db: Tx,
  orderId: string,
  kind: StockKind
): Promise<Map<string, { qty: number; catalogProductId: string; warehouseId: string }>> {
  const r = KIND_REASONS[kind];
  const moves = await db.stockMovement.findMany({
    where: {
      orderId,
      OR: [
        { type: "OUT", reason: r.out },
        { type: "IN", reason: r.back },
      ],
    },
    select: { inventoryLotId: true, catalogProductId: true, warehouseId: true, type: true, qty: true },
  });
  const net = new Map<string, { qty: number; catalogProductId: string; warehouseId: string }>();
  for (const m of moves) {
    if (!m.inventoryLotId) continue;
    const cur = net.get(m.inventoryLotId) ?? {
      qty: 0,
      catalogProductId: m.catalogProductId,
      warehouseId: m.warehouseId,
    };
    cur.qty += m.type === "OUT" ? m.qty : -m.qty;
    net.set(m.inventoryLotId, cur);
  }
  for (const [k, v] of net) if (v.qty <= 1e-9) net.delete(k);
  return net;
}

/** Buyurtma shu turdagi iste'molni allaqachon qilganmi (qaytarilmagan qismi bor) */
export async function hasOpenConsumption(db: Tx, orderId: string, kind: StockKind) {
  return (await netConsumedByLot(db, orderId, kind)).size > 0;
}

/**
 * FIFO bo'yicha ayiradi (eng eski partiyadan). Lot nolgacha tushadi,
 * yetmagan miqdor `missing` sifatida qaytadi.
 */
async function consumeFifo(
  db: Tx,
  line: StockLine,
  opts: { orderId?: string; reason: string; userId?: string; warehouseId?: string; type?: "OUT" | "WASTE" }
): Promise<number> {
  let remaining = line.qty;
  if (remaining <= 0) return 0;
  const lots = await db.inventoryLot.findMany({
    where: {
      catalogProductId: line.catalogProductId,
      status: "active",
      qty: { gt: 0 },
      ...(opts.warehouseId ? { warehouseId: opts.warehouseId } : {}),
    },
    orderBy: FIFO_ORDER,
  });
  for (const lot of lots) {
    if (remaining <= 1e-9) break;
    const take = Math.min(lot.qty, remaining);
    await db.inventoryLot.update({ where: { id: lot.id }, data: { qty: lot.qty - take } });
    await db.stockMovement.create({
      data: {
        catalogProductId: line.catalogProductId,
        inventoryLotId: lot.id,
        warehouseId: lot.warehouseId,
        type: opts.type ?? "OUT",
        qty: take,
        reason: opts.reason,
        orderId: opts.orderId,
        createdById: opts.userId,
      },
    });
    remaining -= take;
  }
  return Math.max(0, remaining);
}

/** Qoldig'i chegaradan pastga tushgan mahsulotlar (CatalogProduct.lowStockThreshold) */
export async function lowStockAfter(db: Tx, productIds: string[]): Promise<LowStockAlert[]> {
  if (productIds.length === 0) return [];
  const [products, stock] = await Promise.all([
    db.catalogProduct.findMany({
      where: { id: { in: productIds }, lowStockThreshold: { gt: 0 } },
      select: { id: true, name: true, lowStockThreshold: true },
    }),
    stockByProduct(db, productIds),
  ]);
  return products
    .map((p) => ({
      catalogProductId: p.id,
      name: p.name,
      remaining: stock.get(p.id) ?? 0,
      threshold: p.lowStockThreshold,
    }))
    .filter((a) => a.remaining <= a.threshold);
}

/**
 * Buyurtma uchun ombordan ayiradi. Idempotent: shu buyurtma shu turdagi
 * iste'molni allaqachon qilgan bo'lsa, hech narsa qilmaydi.
 */
export async function consumeForOrder(
  db: Tx,
  orderId: string,
  kind: StockKind,
  lines: StockLine[],
  userId?: string
): Promise<{ shortages: StockShortage[]; lowStock: LowStockAlert[]; skipped: boolean }> {
  if (await hasOpenConsumption(db, orderId, kind)) {
    return { shortages: [], lowStock: [], skipped: true };
  }
  // Bir mahsulot bir necha qatorda bo'lsa - birlashtiramiz
  const merged = new Map<string, StockLine>();
  for (const l of lines) {
    if (!l.catalogProductId || !(l.qty > 0)) continue;
    const cur = merged.get(l.catalogProductId);
    if (cur) cur.qty += l.qty;
    else merged.set(l.catalogProductId, { ...l });
  }
  const shortages: StockShortage[] = [];
  for (const line of merged.values()) {
    const missing = await consumeFifo(db, line, { orderId, reason: KIND_REASONS[kind].out, userId });
    if (missing > 1e-9) {
      shortages.push({
        catalogProductId: line.catalogProductId,
        name: line.name ?? line.catalogProductId,
        requested: line.qty,
        missing,
      });
    }
  }
  const lowStock = await lowStockAfter(db, [...merged.keys()]);
  return { shortages, lowStock, skipped: false };
}

/** Buyurtma olgan (va hali qaytarmagan) hamma narsani aynan o'sha lotlarga qaytaradi */
export async function restoreForOrder(
  db: Tx,
  orderId: string,
  kind: StockKind,
  userId?: string
): Promise<number> {
  const net = await netConsumedByLot(db, orderId, kind);
  let restored = 0;
  for (const [lotId, v] of net) {
    const lot = await db.inventoryLot.findUnique({ where: { id: lotId } });
    if (!lot) continue;
    await db.inventoryLot.update({ where: { id: lotId }, data: { qty: lot.qty + v.qty } });
    await db.stockMovement.create({
      data: {
        catalogProductId: v.catalogProductId,
        inventoryLotId: lotId,
        warehouseId: lot.warehouseId,
        type: "IN",
        qty: v.qty,
        reason: KIND_REASONS[kind].back,
        orderId,
        createdById: userId,
      },
    });
    restored += v.qty;
  }
  return restored;
}

/** Yangi partiya kirimi: lot + IN harakati */
export async function receiveLot(
  db: Tx,
  data: {
    catalogProductId: string;
    warehouseId: string;
    qty: number;
    unitType?: Prisma.InventoryLotCreateInput["unitType"];
    cost?: number | null;
    costCurrency?: Prisma.InventoryLotCreateInput["costCurrency"];
    supplierId?: string | null;
    invoiceNo?: string | null;
    purchaseDate?: Date | null;
    /** Buyurtma bilan bog'liq kirim (ishlab chiqarish) */
    orderId?: string | null;
  },
  userId?: string,
  reason: string = STOCK_REASON.RECEIPT
) {
  const lot = await db.inventoryLot.create({
    data: {
      catalogProductId: data.catalogProductId,
      warehouseId: data.warehouseId,
      qty: data.qty,
      unitType: data.unitType,
      cost: data.cost ?? null,
      costCurrency: data.costCurrency,
      supplierId: data.supplierId ?? null,
      invoiceNo: data.invoiceNo ?? null,
      purchaseDate: data.purchaseDate ?? new Date(),
    },
  });
  await db.stockMovement.create({
    data: {
      catalogProductId: data.catalogProductId,
      inventoryLotId: lot.id,
      warehouseId: data.warehouseId,
      type: "IN",
      qty: data.qty,
      cost: data.cost ?? null,
      currency: data.costCurrency,
      reason,
      orderId: data.orderId ?? undefined,
      createdById: userId,
    },
  });
  return lot;
}

/**
 * Lot qoldig'ini qo'lda o'zgartirish: kamaysa WASTE (hisobdan chiqarish),
 * ko'paysa IN (tuzatish). Sababsiz o'zgartirish yo'q.
 */
export async function adjustLot(
  db: Tx,
  lotId: string,
  newQty: number,
  reason: string,
  userId?: string
) {
  const lot = await db.inventoryLot.findUnique({ where: { id: lotId } });
  if (!lot) return null;
  const diff = newQty - lot.qty;
  if (Math.abs(diff) < 1e-9) return lot;
  const updated = await db.inventoryLot.update({ where: { id: lotId }, data: { qty: newQty } });
  await db.stockMovement.create({
    data: {
      catalogProductId: lot.catalogProductId,
      inventoryLotId: lot.id,
      warehouseId: lot.warehouseId,
      type: diff < 0 ? "WASTE" : "IN",
      qty: Math.abs(diff),
      reason: `${diff < 0 ? STOCK_REASON.WRITE_OFF : STOCK_REASON.ADJUST}: ${reason}`,
      createdById: userId,
    },
  });
  return updated;
}

/** Ombordan omborga ko'chirish: FIFO chiqim + yangi lot kirimi (tannarx saqlanadi) */
export async function transferStock(
  db: Tx,
  line: StockLine,
  fromWarehouseId: string,
  toWarehouseId: string,
  userId?: string
): Promise<number> {
  let remaining = line.qty;
  const lots = await db.inventoryLot.findMany({
    where: { catalogProductId: line.catalogProductId, warehouseId: fromWarehouseId, status: "active", qty: { gt: 0 } },
    orderBy: FIFO_ORDER,
  });
  for (const lot of lots) {
    if (remaining <= 1e-9) break;
    const take = Math.min(lot.qty, remaining);
    await db.inventoryLot.update({ where: { id: lot.id }, data: { qty: lot.qty - take } });
    await db.stockMovement.create({
      data: {
        catalogProductId: lot.catalogProductId,
        inventoryLotId: lot.id,
        warehouseId: fromWarehouseId,
        type: "OUT",
        qty: take,
        reason: STOCK_REASON.TRANSFER_OUT,
        createdById: userId,
      },
    });
    await receiveLot(
      db,
      {
        catalogProductId: lot.catalogProductId,
        warehouseId: toWarehouseId,
        qty: take,
        unitType: lot.unitType,
        cost: lot.cost,
        costCurrency: lot.costCurrency,
        supplierId: lot.supplierId,
        invoiceNo: lot.invoiceNo,
        purchaseDate: lot.purchaseDate,
      },
      userId,
      STOCK_REASON.TRANSFER_IN
    );
    remaining -= take;
  }
  return Math.max(0, remaining);
}

/**
 * Buyurtma bo'yicha ishlab chiqarilgan (va hali qaytarilmagan) tayyor
 * mahsulot - lot bo'yicha: PROD_IN - PROD_RETURN.
 */
export async function netProducedByLot(db: Tx, orderId: string): Promise<Map<string, number>> {
  const moves = await db.stockMovement.findMany({
    where: {
      orderId,
      OR: [
        { type: "IN", reason: STOCK_REASON.PROD_IN },
        { type: "OUT", reason: STOCK_REASON.PROD_RETURN },
      ],
    },
    select: { inventoryLotId: true, type: true, qty: true },
  });
  const net = new Map<string, number>();
  for (const m of moves) {
    if (!m.inventoryLotId) continue;
    net.set(m.inventoryLotId, (net.get(m.inventoryLotId) ?? 0) + (m.type === "IN" ? m.qty : -m.qty));
  }
  for (const [k, v] of net) if (v <= 1e-9) net.delete(k);
  return net;
}

export interface ProducedLine {
  catalogProductId: string;
  qty: number;
  warehouseId: string;
  unitType?: Prisma.InventoryLotCreateInput["unitType"];
  /** Bir birlik tannarxi (UZS) - sarflangan xomashyo partiyalaridan */
  unitCostUzs: number | null;
}

/**
 * Tayyor mahsulotni omborga kiritadi (yangi partiya, PROD_IN). Idempotent:
 * shu buyurtma uchun ishlab chiqarilgan (qaytarilmagan) partiya bo'lsa - hech
 * narsa qilmaydi.
 */
export async function produceForOrder(
  db: Tx,
  orderId: string,
  lines: ProducedLine[],
  userId?: string
): Promise<boolean> {
  if ((await netProducedByLot(db, orderId)).size > 0) return false;
  let any = false;
  for (const l of lines) {
    if (!(l.qty > 0)) continue;
    await receiveLot(
      db,
      {
        catalogProductId: l.catalogProductId,
        warehouseId: l.warehouseId,
        qty: l.qty,
        unitType: l.unitType,
        cost: l.unitCostUzs,
        costCurrency: "UZS",
        purchaseDate: new Date(),
        orderId,
      },
      userId,
      STOCK_REASON.PROD_IN
    );
    any = true;
  }
  return any;
}

/**
 * Ishlab chiqarishni qaytaradi: shu buyurtma kiritgan tayyor mahsulotni
 * aynan o'sha partiyalardan chiqaradi (nolgacha). Partiyani boshqa sotuv
 * olib ketgan bo'lsa - yetmagan miqdor qaytariladi (ogohlantirish uchun).
 */
export async function unproduceForOrder(db: Tx, orderId: string, userId?: string): Promise<number> {
  const net = await netProducedByLot(db, orderId);
  let missing = 0;
  for (const [lotId, qty] of net) {
    const lot = await db.inventoryLot.findUnique({ where: { id: lotId } });
    if (!lot) {
      missing += qty;
      continue;
    }
    const take = Math.min(lot.qty, qty);
    missing += qty - take;
    if (take <= 1e-9) continue;
    await db.inventoryLot.update({ where: { id: lotId }, data: { qty: { decrement: take } } });
    await db.stockMovement.create({
      data: {
        catalogProductId: lot.catalogProductId,
        inventoryLotId: lotId,
        warehouseId: lot.warehouseId,
        type: "OUT",
        qty: take,
        reason: STOCK_REASON.PROD_RETURN,
        orderId,
        createdById: userId,
      },
    });
  }
  return missing;
}

/** Ogohlantirish matni (foydalanuvchiga) */
export function shortageText(s: StockShortage[]): string | null {
  if (s.length === 0) return null;
  return (
    "Omborda yetarli emas: " +
    s.map((x) => `${x.name} (${+x.missing.toFixed(2)} yetmaydi)`).join("; ")
  );
}

/** Qoldiqdan ko'p so'ralgan qatorlar (sof funksiya - test qilinadi) */
export function findOverStock(
  lines: { catalogProductId: string; qty: number; name?: string }[],
  stock: Map<string, number> | Record<string, number>
): { catalogProductId: string; name: string; requested: number; available: number }[] {
  const get = (id: string) => (stock instanceof Map ? stock.get(id) : stock[id]) ?? 0;
  const merged = new Map<string, { qty: number; name: string }>();
  for (const l of lines) {
    if (!l.catalogProductId || !(l.qty > 0)) continue;
    const cur = merged.get(l.catalogProductId);
    if (cur) cur.qty += l.qty;
    else merged.set(l.catalogProductId, { qty: l.qty, name: l.name ?? l.catalogProductId });
  }
  const out = [];
  for (const [id, m] of merged) {
    const available = Math.max(0, get(id));
    if (m.qty > available + 1e-9) out.push({ catalogProductId: id, name: m.name, requested: m.qty, available });
  }
  return out;
}

export function overStockText(rows: ReturnType<typeof findOverStock>): string {
  return (
    "Omborda yetarli emas: " +
    rows.map((r) => `${r.name} - omborda ${+r.available.toFixed(3)}, so'ralgan ${+r.requested.toFixed(3)}`).join("; ")
  );
}
