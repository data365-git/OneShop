import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { receiveLot } from "@/lib/stock";

const money = z.number().min(0, "Manfiy bo'lishi mumkin emas");

const Create = z.object({
  sku: z.string().trim().min(1, "SKU kerak"),
  name: z.string().trim().min(1, "Nomi kerak"),
  categoryId: z.string().nullish(),
  unitType: z.enum(["DONA", "METR", "M2", "MM", "KG", "LITR"]).default("DONA"),
  baseCost: money.nullish(),
  basePrice: money.nullish(),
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

    const product = await prisma.$transaction(async (tx) => {
      const p = await tx.catalogProduct.create({
        data: {
          sku: body.sku,
          name: body.name,
          categoryId: body.categoryId || null,
          unitType: body.unitType,
          baseCost: body.baseCost ?? null,
          baseCostCurrency: body.baseCurrency,
          basePrice: body.basePrice ?? null,
          basePriceCurrency: body.baseCurrency,
          color: body.color || null,
          lowStockThreshold: body.lowStockThreshold,
          isSellable: body.isSellable,
        },
      });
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
