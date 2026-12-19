import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { receiveLot } from "@/lib/stock";
import { requirePriceEdit, savePrices } from "@/lib/product-prices";
import type { PriceMap } from "@/lib/product-prices-core";

const money = z.number().min(0, "Manfiy bo'lishi mumkin emas");

const Create = z.object({
  sku: z.string().trim().min(1, "SKU kerak"),
  name: z.string().trim().min(1, "Nomi kerak"),
  categoryId: z.string().nullish(),
  unitType: z.enum(["DONA", "METR", "M2", "MM", "KG", "LITR"]).default("DONA"),
  baseCost: money.nullish(),
  basePrice: money.nullish(),
  // Narx turlari: { DONA, ULGURJI, KOCHA, TANISH, MINIMAL, ... } (kalit = PriceType.key)
  prices: z.record(z.string(), money.nullable()).optional(),
  baseCurrency: z.enum(["UZS", "USD", "EUR", "RUB"]).default("UZS"),
  color: z.string().nullish(),
  lowStockThreshold: z.number().min(0, "Chegara manfiy bo'lishi mumkin emas").default(0),
  isSellable: z.boolean().default(true),
  // Ixtiyoriy boshlang'ich qoldiq (kirim sifatida yoziladi)
  initialQty: z.number().min(0).nullish(),
  initialWarehouseId: z.string().nullish(),
});

export async function POST(req: Request) {
  try {
    const session = await requireApiPermission("warehouse.write");
    const body = Create.parse(await req.json());
    const exists = await prisma.catalogProduct.findUnique({
      where: { sku: body.sku },
    });
    if (exists) return jsonErr(`"${body.sku}" SKU band - boshqa SKU kiriting`, 409, "SKU_TAKEN");
    if (body.initialQty && body.initialQty > 0 && !body.initialWarehouseId) {
      return jsonErr("Boshlang'ich qoldiq uchun omborni tanlang", 422, "VALIDATION");
    }

    // Narxlar: eski basePrice = Dona narxi. 0/bo'sh = narx yo'q
    const priceMap: PriceMap = { ...(body.prices ?? {}) };
    if (priceMap.DONA === undefined && body.basePrice != null) priceMap.DONA = body.basePrice;
    for (const k of Object.keys(priceMap)) if (!priceMap[k]) priceMap[k] = null;
    if (Object.values(priceMap).some((v) => v != null)) requirePriceEdit(session);

    const product = await prisma.$transaction(async (tx) => {
      const p = await tx.catalogProduct.create({
        data: {
          sku: body.sku,
          name: body.name,
          categoryId: body.categoryId || null,
          unitType: body.unitType,
          baseCost: body.baseCost ?? null,
          baseCostCurrency: body.baseCurrency,
          basePrice: null, // savePrices Dona narxi bilan sinxronlaydi
          basePriceCurrency: body.baseCurrency,
          color: body.color || null,
          lowStockThreshold: body.lowStockThreshold,
          isSellable: body.isSellable,
        },
      });
      if (Object.values(priceMap).some((v) => v != null)) {
        await savePrices(tx, { productId: p.id, next: priceMap, currency: body.baseCurrency, userId: session.id });
      }
      if (body.initialQty && body.initialQty > 0 && body.initialWarehouseId) {
        await receiveLot(
          tx,
          {
            catalogProductId: p.id,
            warehouseId: body.initialWarehouseId,
            qty: body.initialQty,
            unitType: p.unitType,
            cost: p.baseCost,
            costCurrency: p.baseCostCurrency,
          },
          session.id
        );
      }
      return p;
    });

    await prisma.log.create({
      data: {
        userId: session.id,
        screen: "/katalog",
        action: "CREATE",
        description: `Mahsulot: ${product.name} (${product.sku})`,
      },
    });
    return jsonOk({ product });
  } catch (e) {
    return handleError(e);
  }
}
