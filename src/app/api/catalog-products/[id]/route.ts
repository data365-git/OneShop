import { hasPermission } from "@/lib/auth";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { requirePriceEdit, savePrices, setPriceCurrency, currentPriceMap } from "@/lib/product-prices";
import { diffPrices, type PriceMap } from "@/lib/product-prices-core";

const money = z.number().min(0, "Manfiy bo'lishi mumkin emas");

const Patch = z.object({
  sku: z.string().trim().min(1, "SKU kerak").optional(),
  name: z.string().trim().min(1, "Nomi kerak").optional(),
  categoryId: z.string().nullable().optional(),
  unitType: z.enum(["DONA", "METR", "M2", "MM", "KG", "LITR"]).optional(),
  baseCost: money.nullable().optional(),
  basePrice: money.nullable().optional(),
  prices: z.record(z.string(), money.nullable()).optional(),
  baseCurrency: z.enum(["UZS", "USD", "EUR", "RUB"]).optional(),
  color: z.string().nullable().optional(),
  lowStockThreshold: z.number().min(0, "Chegara manfiy bo'lishi mumkin emas").optional(),
  status: z.enum(["active", "inactive"]).optional(),
  isSellable: z.boolean().optional(),
});

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireApiPermission("warehouse.write");
    const { id } = await params;
    const body = Patch.parse(await req.json());
    const old = await prisma.catalogProduct.findUnique({ where: { id } });
    if (!old) return jsonErr("Mahsulot topilmadi", 404, "NOT_FOUND");

    if (body.sku && body.sku !== old.sku) {
      const dup = await prisma.catalogProduct.findUnique({ where: { sku: body.sku } });
      if (dup) return jsonErr(`"${body.sku}" SKU band - boshqa SKU kiriting`, 409, "SKU_TAKEN");
    }

    // Narxni o'zgartirish - alohida ruxsat (catalog.price_edit): odatda faqat rahbar
    const priceChanged =
      (body.basePrice !== undefined && body.basePrice !== old.basePrice) ||
      (body.baseCost !== undefined && body.baseCost !== old.baseCost) ||
      (!!body.baseCurrency && body.baseCurrency !== old.basePriceCurrency);
    if (priceChanged && !hasPermission(session, "catalog.price_edit")) {
      return jsonErr("Narxni o'zgartirish uchun ruxsat yo'q (faqat rahbar yoki ruxsat berilgan xodim)", 403, "PRICE_EDIT_FORBIDDEN");
    }

    const patch: Record<string, unknown> = {};
    if (body.sku) patch.sku = body.sku;
    if (body.name) patch.name = body.name;
    if (body.categoryId !== undefined) patch.categoryId = body.categoryId || null;
    if (body.unitType) patch.unitType = body.unitType;
    if (body.baseCost !== undefined) patch.baseCost = body.baseCost;
    // basePrice endi savePrices orqali (Dona narxi) yoziladi
    if (body.baseCurrency) {
      patch.baseCostCurrency = body.baseCurrency;
      patch.basePriceCurrency = body.baseCurrency;
    }
    if (body.color !== undefined) patch.color = body.color || null;
    if (body.lowStockThreshold !== undefined) patch.lowStockThreshold = body.lowStockThreshold;
    if (body.status) patch.status = body.status;
    if (body.isSellable !== undefined) patch.isSellable = body.isSellable;

    const priceMap: PriceMap = { ...(body.prices ?? {}) };
    if (priceMap.DONA === undefined && body.basePrice !== undefined) priceMap.DONA = body.basePrice;
    for (const k of Object.keys(priceMap)) if (priceMap[k] !== undefined && !priceMap[k]) priceMap[k] = null;
    const currencyChanged = !!body.baseCurrency && body.baseCurrency !== old.basePriceCurrency;

    const product = await prisma.$transaction(async (tx) => {
      // Narxni o'zgartirish faqat catalog.price_edit ruxsati bilan (forma barcha maydonni yuboradi - faqat haqiqiy farq hisobga olinadi)
      const cur = await currentPriceMap(tx, id);
      if (cur.DONA == null && old.basePrice) cur.DONA = old.basePrice;
      if (diffPrices(cur, priceMap).length > 0 || (currencyChanged && (Object.keys(cur).length > 0 || old.basePrice))) {
        requirePriceEdit(session);
      }
      const p = await tx.catalogProduct.update({ where: { id }, data: patch });
      if (currencyChanged) await setPriceCurrency(tx, id, p.basePriceCurrency);
      await savePrices(tx, { productId: id, next: priceMap, currency: p.basePriceCurrency, userId: session.id });
      // Narx tarixi: har o'zgargan maydon uchun bitta qator
      const rows: {
        catalogProductId: string;
        field: string;
        oldValue: number | null;
        newValue: number;
        currency: typeof p.basePriceCurrency;
        changedBy: string;
      }[] = [];
      if (body.baseCost !== undefined && body.baseCost !== null && body.baseCost !== old.baseCost) {
        rows.push({
          catalogProductId: id,
          field: "baseCost",
          oldValue: old.baseCost,
          newValue: body.baseCost,
          currency: p.baseCostCurrency,
          changedBy: session.id,
        });
      }
      if (rows.length) await tx.productPriceHistory.createMany({ data: rows });
      return p;
    });

    const what = body.status === "inactive" ? "arxivlandi" : body.status === "active" ? "tiklandi" : "yangilandi";
    await prisma.log.create({
      data: {
        userId: session.id,
        screen: "/katalog",
        action: "UPDATE",
        description: `Mahsulot ${what}: ${product.name}`,
      },
    });
    return jsonOk({ product });
  } catch (e) {
    return handleError(e);
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireApiPermission("warehouse.write");
    const { id } = await params;
    const product = await prisma.catalogProduct.findUnique({ where: { id }, select: { name: true } });
    if (!product) return jsonErr("Mahsulot topilmadi", 404, "NOT_FOUND");

    const [orders, lots, stockAgg, movements, rolls, remnants, asMaterial, transfers] = await Promise.all([
      prisma.orderItem.count({ where: { catalogProductId: id } }),
      prisma.inventoryLot.count({ where: { catalogProductId: id } }),
      prisma.inventoryLot.aggregate({ where: { catalogProductId: id, status: "active" }, _sum: { qty: true } }),
      prisma.stockMovement.count({ where: { catalogProductId: id } }),
      prisma.inventoryRoll.count({ where: { catalogProductId: id } }),
      prisma.remnant.count({ where: { catalogProductId: id } }),
      prisma.recipeIngredient.count({ where: { materialProductId: id } }),
      prisma.stockTransferItem.count({ where: { catalogProductId: id } }),
    ]);

    const parts: string[] = [];
    if (orders) parts.push(`${orders} ta buyurtma qatori`);
    if (lots) {
      const left = stockAgg._sum.qty ?? 0;
      parts.push(`${lots} ta partiya${left > 0 ? ` (omborda ${+left.toFixed(2)} qoldiq)` : ""}`);
    }
    if (movements) parts.push(`${movements} ta ombor harakati`);
    if (rolls) parts.push(`${rolls} ta rulon`);
    if (remnants) parts.push(`${remnants} ta qoldiq bo'lagi`);
    if (asMaterial) parts.push(`${asMaterial} ta retseptda xomashyo`);
    if (transfers) parts.push(`${transfers} ta o'tkazma qatori`);
    if (parts.length) {
      return jsonErr(
        `"${product.name}" o'chirilmaydi: ${parts.join(", ")} bog'langan. Tarix saqlanishi uchun uni arxivlang.`,
        409,
        "IN_USE",
        { archive: true }
      );
    }

    await prisma.catalogProduct.delete({ where: { id } });
    await prisma.log.create({
      data: {
        userId: session.id,
        screen: "/katalog",
        action: "DELETE",
        description: `Mahsulot o'chirildi: ${product.name}`,
      },
    });
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
