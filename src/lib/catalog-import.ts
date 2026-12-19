// Katalog + qoldiq importi: fayl o'qish, kontekst yuklash, yozish, qaytarish (server).
import { createHash } from "node:crypto";
import * as XLSX from "xlsx";
import type { Prisma, PrismaClient } from "@prisma/client";
import { ApiError } from "./api";
import {
  IMPORT_LOT_PREFIX,
  MAX_IMPORT_BYTES,
  planImport,
  type ExistingProduct,
  type ImportContext,
  type ImportPlan,
} from "./catalog-import-core";
import { loadPriceTypes, savePrices } from "./product-prices";
import { receiveLot } from "./stock";

type Db = PrismaClient | Prisma.TransactionClient;

export const IMPORT_REASON = "Import (Excel/CSV)";

export function fileHash(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}

/** Excel (.xlsx/.xls) yoki CSV faylni matritsaga aylantiradi (birinchi varaq). Hamma qiymat matn sifatida o'qiladi: SKU "00123" buzilmaydi */
export function readMatrix(buf: Buffer, fileName: string): unknown[][] {
  if (buf.length === 0) throw new ApiError("Fayl bo'sh", 422, "VALIDATION");
  if (buf.length > MAX_IMPORT_BYTES) throw new ApiError(`Fayl katta (${Math.round(buf.length / 1024 / 1024)} MB). Chegara: 5 MB`, 413, "TOO_LARGE");
  const isCsv = /\.(csv|txt)$/i.test(fileName);
  let wb: XLSX.WorkBook;
  try {
    wb = isCsv
      ? XLSX.read(buf.toString("utf8").replace(/^\uFEFF/, ""), { type: "string", raw: true })
      : XLSX.read(buf, { type: "buffer", raw: true });
  } catch {
    throw new ApiError("Faylni o'qib bo'lmadi. Excel (.xlsx) yoki CSV bo'lsin", 422, "BAD_FILE");
  }
  const sheet = wb.Sheets[wb.SheetNames[0]];
  if (!sheet) throw new ApiError("Faylda varaq topilmadi", 422, "BAD_FILE");
  return XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: "", blankrows: false });
}

export async function loadContext(db: Db, opts: { canEditPrices: boolean; defaultWarehouseId?: string | null }): Promise<ImportContext> {
  const [products, cats, whs, types, impLots] = await Promise.all([
    db.catalogProduct.findMany({
      select: {
        id: true, sku: true, name: true, baseCost: true, baseCostCurrency: true, lowStockThreshold: true, categoryId: true,
        prices: { select: { price: true, priceType: { select: { key: true } } } },
      },
    }),
    db.productCategory.findMany({ select: { id: true, name: true } }),
    db.warehouse.findMany({ where: { isActive: true }, select: { id: true, name: true } }),
    loadPriceTypes(db),
    db.inventoryLot.findMany({
      where: { invoiceNo: { startsWith: IMPORT_LOT_PREFIX } },
      select: { catalogProductId: true, warehouseId: true },
    }),
  ]);
  const existing = new Map<string, ExistingProduct>();
  const namesToSku = new Map<string, string>();
  for (const p of products) {
    const prices: Record<string, number> = {};
    for (const r of p.prices) prices[r.priceType.key] = r.price;
    existing.set(p.sku.toLowerCase(), {
      id: p.id, sku: p.sku, name: p.name, baseCost: p.baseCost, currency: p.baseCostCurrency,
      lowStockThreshold: p.lowStockThreshold, categoryId: p.categoryId, prices,
    });
    namesToSku.set(p.name.toLowerCase(), p.sku);
  }
  return {
    existing,
    namesToSku,
    categories: new Map(cats.map((c) => [c.name.toLowerCase(), c.id])),
    warehouses: new Map(whs.map((w) => [w.name.toLowerCase(), w.id])),
    priceTypes: types.map((t) => ({ key: t.key, name: t.name })),
    canEditPrices: opts.canEditPrices,
    defaultWarehouseId: opts.defaultWarehouseId ?? null,
    importedStock: new Set(impLots.map((l) => `${l.catalogProductId}|${l.warehouseId}`)),
  };
}

export interface ApplyResult {
  batchId: string;
  created: number;
  updated: number;
  unchanged: number;
  skipped: number;
  lots: number;
}

/** Xatosiz qatorlarni bitta tranzaksiyada yozadi. Xatoli qatorlar o'tkazib yuboriladi va hisobotda qoladi. */
export async function applyPlan(
  prisma: PrismaClient,
  plan: ImportPlan,
  meta: { fileName: string; hash: string; userId: string }
): Promise<ApplyResult> {
  const good = plan.rows.filter((r) => r.action !== "error");
  return prisma.$transaction(
    async (tx) => {
      const batch = await tx.importBatch.create({
        data: { kind: "catalog", fileName: meta.fileName, fileHash: meta.hash, summary: {}, details: {}, createdBy: meta.userId },
      });
      const details = {
        createdProducts: [] as string[],
        lots: [] as { id: string; productId: string; qty: number }[],
        priceBefore: {} as Record<string, Record<string, number | null>>,
      };
      let created = 0, updated = 0, lots = 0;
      for (const r of good) {
        let productId = r.existingId;
        let unitType = r.unitType;
        let cost = r.baseCost;
        let currency = r.currency;
        if (r.action === "create") {
          const p = await tx.catalogProduct.create({
            data: {
              sku: r.sku, name: r.name, categoryId: r.categoryId, unitType: r.unitType,
              baseCost: r.baseCost, baseCostCurrency: r.currency, basePriceCurrency: r.currency, minPriceCurrency: r.currency,
              lowStockThreshold: r.lowStockThreshold ?? 0,
            },
          });
          productId = p.id;
          details.createdProducts.push(p.id);
          created++;
          if (Object.keys(r.prices).length) {
            await savePrices(tx, { productId: p.id, next: r.prices, currency: r.currency, userId: meta.userId });
          }
        } else if (r.action === "update") {
          const old = await tx.catalogProduct.findUniqueOrThrow({
            where: { id: r.existingId! },
            include: { prices: { select: { price: true, priceType: { select: { key: true } } } } },
          });
          unitType = old.unitType;
          currency = old.baseCostCurrency;
          cost = r.baseCost ?? old.baseCost;
          const patch: Prisma.CatalogProductUpdateInput = {};
          if (r.baseCost != null && r.baseCost !== old.baseCost) {
            patch.baseCost = r.baseCost;
            await tx.productPriceHistory.create({
              data: { catalogProductId: old.id, field: "baseCost", oldValue: old.baseCost, newValue: r.baseCost, currency: old.baseCostCurrency, changedBy: meta.userId },
            });
          }
          if (r.lowStockThreshold != null && r.lowStockThreshold !== old.lowStockThreshold) patch.lowStockThreshold = r.lowStockThreshold;
          if (r.categoryId !== old.categoryId) patch.category = r.categoryId ? { connect: { id: r.categoryId } } : { disconnect: true };
          if (Object.keys(patch).length) await tx.catalogProduct.update({ where: { id: old.id }, data: patch });
          if (Object.keys(r.prices).length) {
            const before: Record<string, number | null> = {};
            for (const k of Object.keys(r.prices)) before[k] = old.prices.find((x) => x.priceType.key === k)?.price ?? null;
            details.priceBefore[old.id] = before;
            await savePrices(tx, { productId: old.id, next: r.prices, currency: old.basePriceCurrency, userId: meta.userId });
          }
          updated++;
        }
        if (r.qtyAction === "receive" && r.qty && r.warehouseId && productId) {
          const lot = await receiveLot(
            tx,
            { catalogProductId: productId, warehouseId: r.warehouseId, qty: r.qty, unitType, cost, costCurrency: currency, invoiceNo: `${IMPORT_LOT_PREFIX}${batch.id}` },
            meta.userId,
            IMPORT_REASON
          );
          details.lots.push({ id: lot.id, productId, qty: r.qty });
          lots++;
        }
      }
      const unchanged = good.filter((r) => r.action === "unchanged").length;
      const summary = { total: plan.counts.total, created, updated, unchanged, errors: plan.counts.error, lots };
      await tx.importBatch.update({ where: { id: batch.id }, data: { summary, details } });
      await tx.log.create({
        data: {
          userId: meta.userId, screen: "/katalog/import", action: "CREATE",
          description: `Import: ${meta.fileName} - ${created} yangi, ${updated} yangilandi, ${lots} kirim, ${plan.counts.error} xato`,
          metadata: { batchId: batch.id },
        },
      });
      return { batchId: batch.id, created, updated, unchanged, skipped: plan.counts.error, lots };
    },
    { timeout: 120_000, maxWait: 10_000 }
  );
}

/** Importni qaytarish: faqat kirim hali tegilmagan bo'lsa (partiya qoldig'i o'zgarmagan, boshqa harakat yo'q) */
export async function undoBatch(prisma: PrismaClient, batchId: string, userId: string) {
  return prisma.$transaction(
    async (tx) => {
      const b = await tx.importBatch.findUnique({ where: { id: batchId } });
      if (!b) throw new ApiError("Import topilmadi", 404, "NOT_FOUND");
      if (b.status !== "APPLIED") throw new ApiError("Bu import allaqachon qaytarilgan", 409, "ALREADY_UNDONE");
      const d = b.details as { createdProducts: string[]; lots: { id: string; productId: string; qty: number }[]; priceBefore: Record<string, Record<string, number | null>> };

      // 1) Partiyalar tegilmagan bo'lishi kerak
      for (const l of d.lots) {
        const lot = await tx.inventoryLot.findUnique({ where: { id: l.id }, include: { stockMovements: { select: { id: true, type: true } } } });
        if (!lot) continue;
        const touched = lot.qty !== l.qty || lot.stockMovements.some((m) => m.type !== "IN") || lot.stockMovements.length !== 1;
        if (touched) {
          throw new ApiError(`Qaytarib bo'lmaydi: import qoldig'i ishlatilgan yoki o'zgartirilgan (partiya ${l.id.slice(-6)}). Avval ombor harakatlarini to'g'rilang.`, 409, "LOT_TOUCHED");
        }
      }
      // 2) Yangi mahsulotlar boshqa joyda ishlatilmagan bo'lishi kerak
      for (const pid of d.createdProducts) {
        const [orders, otherLots, recipes, transfers] = await Promise.all([
          tx.orderItem.count({ where: { catalogProductId: pid } }),
          tx.inventoryLot.count({ where: { catalogProductId: pid, id: { notIn: d.lots.map((l) => l.id) } } }),
          tx.recipeIngredient.count({ where: { materialProductId: pid } }),
          tx.stockTransferItem.count({ where: { catalogProductId: pid } }),
        ]);
        if (orders || otherLots || recipes || transfers) {
          throw new ApiError("Qaytarib bo'lmaydi: import qilingan mahsulot buyurtma, partiya yoki retseptda ishlatilgan", 409, "IN_USE");
        }
      }
      const lotIds = d.lots.map((l) => l.id);
      await tx.stockMovement.deleteMany({ where: { inventoryLotId: { in: lotIds } } });
      await tx.inventoryLot.deleteMany({ where: { id: { in: lotIds } } });
      await tx.catalogProduct.deleteMany({ where: { id: { in: d.createdProducts } } });
      for (const [pid, before] of Object.entries(d.priceBefore)) {
        const p = await tx.catalogProduct.findUnique({ where: { id: pid }, select: { basePriceCurrency: true } });
        if (p) await savePrices(tx, { productId: pid, next: before, currency: p.basePriceCurrency, userId });
      }
      await tx.importBatch.update({ where: { id: batchId }, data: { status: "UNDONE", undoneAt: new Date() } });
      await tx.log.create({
        data: { userId, screen: "/katalog/import", action: "UPDATE", description: `Import qaytarildi: ${b.fileName}`, metadata: { batchId } },
      });
      return { removedProducts: d.createdProducts.length, removedLots: lotIds.length };
    },
    { timeout: 120_000, maxWait: 10_000 }
  );
}
