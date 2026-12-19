// Narx turlari: baza qatlami (ProductPrice). Qoidalar product-prices-core.ts da.
import type { Currency, Prisma, PrismaClient } from "@prisma/client";
import { ApiError } from "./api";
import { hasPermission, type SessionUser } from "./auth";
import {
  PRICE_EDIT_DENIED,
  PRICE_EDIT_PERMISSION,
  PRICE_KEY_DONA,
  PRICE_KEY_MINIMAL,
  MIN_PRICE_MSG,
  checkMinimum,
  diffPrices,
  historyField,
  validatePrices,
  type PriceMap,
} from "./product-prices-core";

type Db = PrismaClient | Prisma.TransactionClient;

export function canEditPrices(user: SessionUser | null): boolean {
  return hasPermission(user, PRICE_EDIT_PERMISSION);
}

export function requirePriceEdit(user: SessionUser | null) {
  if (!canEditPrices(user)) throw new ApiError(PRICE_EDIT_DENIED, 403, "PRICE_EDIT_DENIED");
}

export async function loadPriceTypes(db: Db, opts: { all?: boolean } = {}) {
  return db.priceType.findMany({
    where: opts.all ? {} : { isActive: true },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  });
}

/** Mahsulotning hozirgi narxlari: { KEY: price } */
export async function currentPriceMap(db: Db, productId: string): Promise<PriceMap> {
  const rows = await db.productPrice.findMany({
    where: { catalogProductId: productId },
    include: { priceType: { select: { key: true } } },
  });
  const m: PriceMap = {};
  for (const r of rows) m[r.priceType.key] = r.price;
  return m;
}

/**
 * Narxlarni yozadi (tranzaksiya ichida): ProductPrice upsert/o'chirish,
 * eski basePrice/minPrice ustunlari bilan sinxron, o'zgargan har narx uchun
 * ProductPriceHistory qatori. `next` da faqat berilgan kalitlar o'zgaradi;
 * null = narxni olib tashlash. Haqiqatda o'zgargan kalitlar ro'yxatini qaytaradi.
 */
export async function savePrices(
  tx: Prisma.TransactionClient,
  args: {
    productId: string;
    next: PriceMap;
    currency: Currency;
    userId: string;
  }
): Promise<string[]> {
  const types = await tx.priceType.findMany();
  const byKey = new Map(types.map((t) => [t.key, t]));
  const names = Object.fromEntries(types.map((t) => [t.key, t.name]));
  for (const k of Object.keys(args.next)) {
    const t = byKey.get(k);
    if (!t) throw new ApiError(`Noma'lum narx turi: ${k}`, 422, "VALIDATION");
    if (!t.isActive && args.next[k] != null) throw new ApiError(`"${t.name}" narx turi o'chirilgan`, 422, "VALIDATION");
  }
  const current = await currentPriceMap(tx, args.productId);
  const merged: PriceMap = { ...current };
  for (const [k, v] of Object.entries(args.next)) if (v !== undefined) merged[k] = v;
  const bad = validatePrices(merged, names);
  if (bad) throw new ApiError(bad, 422, "VALIDATION");

  const changes = diffPrices(current, args.next);
  for (const c of changes) {
    const t = byKey.get(c.key)!;
    if (c.newValue == null) {
      await tx.productPrice.deleteMany({ where: { catalogProductId: args.productId, priceTypeId: t.id } });
    } else {
      await tx.productPrice.upsert({
        where: { catalogProductId_priceTypeId: { catalogProductId: args.productId, priceTypeId: t.id } },
        create: {
          catalogProductId: args.productId,
          priceTypeId: t.id,
          price: c.newValue,
          currency: args.currency,
          updatedBy: args.userId,
        },
        update: { price: c.newValue, currency: args.currency, updatedBy: args.userId },
      });
      await tx.productPriceHistory.create({
        data: {
          catalogProductId: args.productId,
          field: historyField(c.key),
          oldValue: c.oldValue,
          newValue: c.newValue,
          currency: args.currency,
          changedBy: args.userId,
        },
      });
    }
  }
  // Eski ustunlar bilan sinxron (eski kod basePrice/minPrice o'qiydi)
  const legacy: Prisma.CatalogProductUpdateInput = {};
  for (const c of changes) {
    if (c.key === PRICE_KEY_DONA) legacy.basePrice = c.newValue;
    if (c.key === PRICE_KEY_MINIMAL) legacy.minPrice = c.newValue;
  }
  if (Object.keys(legacy).length) {
    await tx.catalogProduct.update({ where: { id: args.productId }, data: legacy });
  }
  return changes.map((c) => c.key);
}

/** Valyuta o'zgarganda barcha narx qatorlari yangi valyutaga o'tadi (konvertatsiyasiz, forma ogohlantiradi) */
export async function setPriceCurrency(tx: Prisma.TransactionClient, productId: string, currency: Currency) {
  await tx.productPrice.updateMany({ where: { catalogProductId: productId }, data: { currency } });
  await tx.catalogProduct.update({ where: { id: productId }, data: { minPriceCurrency: currency } });
}

export interface MinimalPrice {
  price: number;
  currency: string;
}

/** Mahsulotlar uchun minimal narx (ProductPrice MINIMAL, yo'q bo'lsa eski minPrice) */
export async function minimalPrices(db: Db, ids: string[]): Promise<Map<string, MinimalPrice>> {
  const out = new Map<string, MinimalPrice>();
  if (!ids.length) return out;
  const rows = await db.catalogProduct.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      minPrice: true,
      minPriceCurrency: true,
      prices: { where: { priceType: { key: PRICE_KEY_MINIMAL } }, select: { price: true, currency: true } },
    },
  });
  for (const r of rows) {
    const p = r.prices[0];
    if (p && p.price > 0) out.set(r.id, { price: p.price, currency: p.currency });
    else if (r.minPrice && r.minPrice > 0) out.set(r.id, { price: r.minPrice, currency: r.minPriceCurrency });
  }
  return out;
}

/**
 * Server tomonda: qator narxi minimaldan past bo'lsa rad etadi, faqat
 * `catalog.price_edit` (rahbar) ruxsati bo'lsa o'tkazadi. UI ogohlantirishi
 * bilan bir xil qoida (checkMinimum).
 */
export async function assertMinPrices(
  db: Db,
  user: SessionUser | null,
  items: { catalogProductId: string; productName: string; unitPrice: number }[],
  currency: string,
  rate: number
) {
  if (canEditPrices(user)) return;
  const mins = await minimalPrices(db, [...new Set(items.map((i) => i.catalogProductId))]);
  const bad: string[] = [];
  for (const it of items) {
    const r = checkMinimum(it.unitPrice, currency, mins.get(it.catalogProductId), rate);
    if (r.below && r.min != null) bad.push(MIN_PRICE_MSG(it.productName, it.unitPrice, r.min, currency));
  }
  if (bad.length) throw new ApiError(bad.join("; "), 403, "MIN_PRICE");
}
