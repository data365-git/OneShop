import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { STOCK_REASON } from "@/lib/stock";
import { addSupplierLotDebt } from "@/lib/finance";
import { goodsReceived } from "@/lib/bot/notify";

const Receive = z.object({
  catalogProductId: z.string().min(1, "Mahsulotni tanlang"),
  warehouseId: z.string().min(1, "Omborni tanlang"),
  totalWidthMm: z.number().positive("Eni 0 dan katta bo'lsin"),
  totalLengthMm: z.number().positive("Uzunligi 0 dan katta bo'lsin"),
  batchNumber: z.string().trim().max(60).nullish(),
  rollNumber: z.string().trim().max(60).nullish(),
  supplierId: z.string().nullish(),
  receivedDate: z.string().nullish(),
  cost: z.number().min(0).nullish(),
  costCurrency: z.enum(["UZS", "USD", "EUR", "RUB"]).default("UZS"),
});

/** Rulon kirimi: rulon + IN harakati (qty metrda) */
export async function POST(req: Request) {
  try {
    const session = await requireApiPermission("warehouse.write");
    const body = Receive.parse(await req.json());
    const [product, warehouse, supplier] = await Promise.all([
      prisma.catalogProduct.findUnique({ where: { id: body.catalogProductId }, select: { id: true, name: true, status: true } }),
      prisma.warehouse.findUnique({ where: { id: body.warehouseId } }),
      body.supplierId
        ? prisma.counterparty.findFirst({ where: { id: body.supplierId, type: "SUPPLIER", deletedAt: null }, select: { id: true } })
        : Promise.resolve(null),
    ]);
    if (!product) return jsonErr("Mahsulot topilmadi", 404, "NOT_FOUND");
    if (product.status !== "active") return jsonErr("Arxivdagi mahsulotga kirim qilib bo'lmaydi", 409, "ARCHIVED");
    if (!warehouse || !warehouse.isActive) return jsonErr("Ombor topilmadi yoki yopilgan", 404, "NOT_FOUND");
    if (body.supplierId && !supplier) return jsonErr("Yetkazib beruvchi topilmadi", 404, "NOT_FOUND");

    let debtWarning: string | null = null;
    const roll = await prisma.$transaction(async (tx) => {
      const r = await tx.inventoryRoll.create({
        data: {
          catalogProductId: product.id,
          warehouseId: warehouse.id,
          totalWidthMm: body.totalWidthMm,
          totalLengthMm: body.totalLengthMm,
          remainingLengthMm: body.totalLengthMm,
          batchNumber: body.batchNumber || null,
          rollNumber: body.rollNumber || null,
          supplierId: body.supplierId || null,
          receivedDate: body.receivedDate ? new Date(body.receivedDate) : new Date(),
          cost: body.cost ?? null,
          costCurrency: body.costCurrency,
        },
      });
      await tx.stockMovement.create({
        data: {
          catalogProductId: product.id,
          inventoryRollId: r.id,
          warehouseId: warehouse.id,
          type: "IN",
          qty: body.totalLengthMm / 1000,
          cost: body.cost ?? null,
          currency: body.costCurrency,
          reason: `${STOCK_REASON.RECEIPT} (rulon)`,
          createdById: session.id,
        },
      });
      // Ta'minotchidan rulon - unga qarzimiz oshadi (tannarx butun rulon uchun)
      if (supplier && body.cost && body.cost > 0) {
        debtWarning = await addSupplierLotDebt(tx, {
          supplierId: supplier.id,
          lotId: r.id,
          amount: body.cost,
          currency: body.costCurrency,
          userId: session.id,
          label: `${product.name} rulon${body.batchNumber ? `, ${body.batchNumber}` : ""}`,
        });
      }
      return r;
    });
    await prisma.log.create({
      data: {
        userId: session.id,
        screen: "/omborxona",
        action: "CREATE",
        description: `Rulon kirimi: ${product.name} ${body.totalWidthMm}x${body.totalLengthMm}mm (${warehouse.name})`,
      },
    });
    goodsReceived(supplier?.id, `${product.name} - rulon ${body.totalWidthMm} mm × ${body.totalLengthMm / 1000} m`, body.batchNumber);
    return jsonOk({ roll, warning: debtWarning });
  } catch (e) {
    return handleError(e);
  }
}
