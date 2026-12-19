// Ishlab chiqarish - retsept (BOM) asosida xomashyo iste'moli.
//
// Acham-fashion'dan o'rganilgan naqshlar (backend/src/routes/entries.ts):
//  - Retsept HAR DOIM jonli o'qiladi (snapshot emas) - ingredient miqdorini
//    o'zgartirsangiz, hali iste'mol qilinmagan buyurtmalarga ta'sir qiladi.
//  - Yetishmovchilik BLOKLAMAYDI - clamp-at-zero, faqat ogohlantiradi
//    (meeting: "Yetmasa - ogohlantirish", Acham: Math.max(0, ...)).
//  - Iste'mol FIZIK voqeaga bog'langan (bizda: READY bosqichiga o'tish),
//    status maydonining o'ziga emas - qayta-qayta chaqirilsa ham xato
//    bo'lmasligi uchun faqat holat chegarasidan o'tganda ishga tushadi.
//  - Bekor qilinsa / orqaga qaytarilsa - TESKARI qaytariladi (Acham buni
//    qilmagan - bu bizning ustunligimiz).

import type { Prisma } from "@prisma/client";
import { consumeForOrder, restoreForOrder, netConsumedByLot, type ProducedLine, type StockShortage } from "./stock";

export interface MaterialRequirement {
  materialProductId: string;
  materialName: string;
  unit: string;
  requiredQty: number;
  availableQty: number;
  shortage: number; // > 0 bo'lsa yetishmaydi
  /** Buyurtma qatori birligi retsept birligiga mos kelmadi va aylantirib bo'lmadi - miqdor taxminiy */
  unitMismatch?: boolean;
}

/** Buyurtma qatori birligidan retsept chiqish birligiga aylantirish (faqat metr <-> mm ma'lum) */
function convertQty(qty: number, from: string, to: string): number | null {
  if (from === to) return qty;
  if (from === "METR" && to === "MM") return qty * 1000;
  if (from === "MM" && to === "METR") return qty / 1000;
  return null;
}

/**
 * Buyurtma mahsulotlari uchun retsept asosida qancha xomashyo kerakligini
 * hisoblaydi va joriy ombordagi miqdor bilan solishtiradi.  Faqat o'qiydi -
 * hech narsani o'zgartirmaydi.  PROCESSING bosqichiga o'tishda ogohlantirish
 * uchun ishlatiladi.
 */
export async function computeRecipeRequirements(
  tx: Prisma.TransactionClient,
  orderId: string
): Promise<MaterialRequirement[]> {
  const items = await tx.orderItem.findMany({
    where: { orderId },
    select: { catalogProductId: true, quantity: true, recipeId: true, unitType: true },
  });

  // materialProductId -> required qty (jamlangan)
  const needed = new Map<string, number>();
  const mismatched = new Set<string>();

  for (const item of items) {
    // Zakazda aynan qaysi variant tanlangan bo'lsa - o'shani ishlatamiz
    // (masalan "arzonroq"/"qimmatroq" formulasi). Tanlanmagan bo'lsa -
    // eski xatti-harakat: mahsulotning birinchi faol retsepti.
    const recipe = item.recipeId
      ? await tx.recipe.findUnique({
          where: { id: item.recipeId },
          include: { ingredients: true },
        })
      : await tx.recipe.findFirst({
          where: { catalogProductId: item.catalogProductId, isActive: true },
          orderBy: { createdAt: "asc" },
          include: { ingredients: true },
        });
    if (!recipe) continue; // retsept yo'q - xomashyo talab qilinmaydi (masalan, savdo tovarlari)

    // Birlik tekshiruvi (WH-24): M2 dagi buyurtma DONA dagi retseptga ko'paytirilsa,
    // iste'mol jimgina noto'g'ri chiqardi. Aylantirib bo'lmasa - belgilab qo'yamiz.
    const converted = convertQty(item.quantity, item.unitType, recipe.outputUnit);
    const qtyForScale = converted ?? item.quantity;
    const unitBad = converted === null;
    const scale = qtyForScale / (recipe.outputQty || 1);
    for (const ing of recipe.ingredients) {
      if (unitBad) mismatched.add(ing.materialProductId);
      const withWaste = ing.quantity * (1 + ing.wastePercent / 100) * scale;
      needed.set(
        ing.materialProductId,
        (needed.get(ing.materialProductId) ?? 0) + withWaste
      );
    }
  }

  if (needed.size === 0) return [];

  const materialIds = Array.from(needed.keys());
  const [materials, lots] = await Promise.all([
    tx.catalogProduct.findMany({
      where: { id: { in: materialIds } },
      select: { id: true, name: true, unitType: true },
    }),
    tx.inventoryLot.groupBy({
      by: ["catalogProductId"],
      // Faqat faol partiyalar - iste'mol (consumeFifo) ham faqat shularni oladi
      where: { catalogProductId: { in: materialIds }, status: "active" },
      _sum: { qty: true },
    }),
  ]);

  const availableMap = new Map(
    lots.map((l) => [l.catalogProductId, l._sum.qty ?? 0])
  );
  const materialMap = new Map(materials.map((m) => [m.id, m]));

  return materialIds.map((id) => {
    const required = needed.get(id) ?? 0;
    const available = availableMap.get(id) ?? 0;
    const mat = materialMap.get(id);
    return {
      materialProductId: id,
      materialName: mat?.name ?? id,
      unit: mat?.unitType ?? "DONA",
      requiredQty: required,
      availableQty: available,
      shortage: Math.max(0, required - available),
      ...(mismatched.has(id) ? { unitMismatch: true } : {}),
    };
  });
}

/**
 * Xomashyoni haqiqatda ayiradi (StockMovement OUT) - READY bosqichiga
 * o'tganda chaqiriladi.  Lotlarni FIFO (eng eski birinchi) tartibda
 * kamaytiradi, InventoryLot.qty manfiy bo'lib qolmasligi uchun 0 da
 * to'xtaydi (Acham naqshi).  Yetmagan qism jimgina hisobdan chiqadi -
 * chunki bu bosqichda ogohlantirish allaqachon PROCESSING'da berilgan.
 */
export interface LowStockHit {
  materialName: string;
  remainingQty: number;
  unit: string;
}

export async function consumeMaterialsForOrder(
  tx: Prisma.TransactionClient,
  orderId: string,
  userId?: string
): Promise<{ lowStock: LowStockHit[]; shortages: StockShortage[] }> {
  // Idempotent va net hisobli umumiy yordamchi (lib/stock.ts): buyurtma
  // xomashyoni allaqachon olgan bo'lsa, ikkinchi marta ayirilmaydi.
  const reqs = await computeRecipeRequirements(tx, orderId);
  const units = new Map(reqs.map((r) => [r.materialProductId, r.unit]));
  const { lowStock, shortages } = await consumeForOrder(
    tx,
    orderId,
    "BOM",
    reqs.map((r) => ({ catalogProductId: r.materialProductId, qty: r.requiredQty, name: r.materialName })),
    userId
  );
  // Yetishmovchilik BLOKLAMAYDI, lekin READY bosqichida ham qaytariladi -
  // chaqiruvchi ogohlantiradi va bildirishnoma yozadi.
  return {
    lowStock: lowStock.map((a) => ({
      materialName: a.name,
      remainingQty: a.remaining,
      unit: units.get(a.catalogProductId) ?? "",
    })),
    shortages,
  };
}

/**
 * Iste'mol qilingan xomashyoni aynan o'sha lotlarga qaytaradi - faqat shu
 * buyurtma uchun HALI QAYTARILMAGAN miqdorni (OUT - IN). Avval har safar
 * barcha OUT harakatlari qaytarilardi va oldinga-orqaga o'tishda qoldiq
 * ikki baravar ko'payib ketardi.
 */
export async function restoreMaterialsForOrder(
  tx: Prisma.TransactionClient,
  orderId: string,
  userId?: string
): Promise<void> {
  await restoreForOrder(tx, orderId, "BOM", userId);
}

/**
 * Tayyor mahsulot kirimi rejasi: retsepti bor har bir buyurtma qatori
 * omborga shu miqdorda kiradi. Tannarx (UZS, bir birlik) - shu buyurtma
 * HAQIQATDA sarflagan xomashyo partiyalari narxidan, qatorlar orasida
 * retsept bo'yicha taqsimlanadi. USD partiya `usdRate` bilan aylantiriladi;
 * kurs yo'q bo'lsa yoki partiya narxi noma'lum bo'lsa - tannarx null.
 */
export async function planProduction(
  tx: Prisma.TransactionClient,
  orderId: string,
  usdRate: number | null
): Promise<ProducedLine[]> {
  const items = await tx.orderItem.findMany({
    where: { orderId },
    select: {
      catalogProductId: true,
      quantity: true,
      recipeId: true,
      unitType: true,
      catalogProduct: { select: { warehouseId: true, unitType: true } },
    },
  });

  // Sarflangan xomashyo: material -> { qty, costUzs, known }
  const consumed = await netConsumedByLot(tx, orderId, "BOM");
  const lots = consumed.size
    ? await tx.inventoryLot.findMany({
        where: { id: { in: [...consumed.keys()] } },
        select: { id: true, cost: true, costCurrency: true, warehouseId: true },
      })
    : [];
  const lotMap = new Map(lots.map((l) => [l.id, l]));
  const perMat = new Map<string, { qty: number; cost: number; known: boolean }>();
  let fallbackWarehouse: string | null = null;
  for (const [lotId, v] of consumed) {
    const lot = lotMap.get(lotId);
    fallbackWarehouse ??= lot?.warehouseId ?? v.warehouseId;
    const cur = perMat.get(v.catalogProductId) ?? { qty: 0, cost: 0, known: true };
    cur.qty += v.qty;
    const rate = lot?.costCurrency === "USD" ? usdRate : 1;
    if (lot?.cost == null || rate == null) cur.known = false;
    else cur.cost += v.qty * lot.cost * rate;
    perMat.set(v.catalogProductId, cur);
  }
  if (!fallbackWarehouse) {
    const wh = await tx.warehouse.findFirst({ where: { isActive: true }, orderBy: { createdAt: "asc" }, select: { id: true } });
    fallbackWarehouse = wh?.id ?? null;
  }

  const lines: ProducedLine[] = [];
  for (const item of items) {
    if (!item.catalogProductId || !(item.quantity > 0)) continue;
    const recipe = item.recipeId
      ? await tx.recipe.findUnique({ where: { id: item.recipeId }, include: { ingredients: true } })
      : await tx.recipe.findFirst({
          where: { catalogProductId: item.catalogProductId, isActive: true },
          orderBy: { createdAt: "asc" },
          include: { ingredients: true },
        });
    if (!recipe) continue; // retseptsiz qator ishlab chiqarilmaydi (savdo tovari)
    const warehouseId = item.catalogProduct?.warehouseId ?? fallbackWarehouse;
    if (!warehouseId) continue;

    const converted = convertQty(item.quantity, item.unitType, recipe.outputUnit);
    const scale = (converted ?? item.quantity) / (recipe.outputQty || 1);
    let cost = 0;
    let known = recipe.ingredients.length > 0;
    for (const ing of recipe.ingredients) {
      const need = ing.quantity * (1 + ing.wastePercent / 100) * scale;
      const m = perMat.get(ing.materialProductId);
      if (!m || !m.known || m.qty <= 0) {
        known = false;
        continue;
      }
      cost += need * (m.cost / m.qty);
    }
    lines.push({
      catalogProductId: item.catalogProductId,
      qty: item.quantity,
      warehouseId,
      unitType: item.unitType ?? item.catalogProduct?.unitType,
      unitCostUzs: known ? Math.round((cost / item.quantity) * 100) / 100 : null,
    });
  }
  return lines;
}
