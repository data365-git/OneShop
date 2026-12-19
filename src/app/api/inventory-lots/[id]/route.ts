import { z } from "zod";
import { reverseSupplierLotDebt } from "@/lib/finance";
import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { adjustLot, STOCK_REASON } from "@/lib/stock";

const Currency = z.enum(["UZS", "USD", "EUR", "RUB"]);

const Patch = z.object({
  cost: z.number().min(0).nullable().optional(),
  costCurrency: Currency.optional(),
  price: z.number().min(0).nullable().optional(),
  priceCurrency: Currency.optional(),
  supplierId: z.string().nullable().optional(),
  invoiceNo: z.string().trim().max(60).nullable().optional(),
  purchaseDate: z.string().nullable().optional(),
  /** Qoldiqni qo'lda o'zgartirish - sabab majburiy (kamaysa hisobdan chiqarish, ko'paysa tuzatish) */
  adjust: z
    .object({
      newQty: z.number().min(0, "Qoldiq manfiy bo'lishi mumkin emas"),
      reason: z.string().trim().min(2, "Sababni yozing"),
    })
    .optional(),
});

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireApiPermission("warehouse.write");
    const { id } = await params;
    const body = Patch.parse(await req.json());
    const lot = await prisma.inventoryLot.findUnique({
      where: { id },
      include: { catalogProduct: { select: { name: true } } },
    });
    if (!lot) return jsonErr("Partiya topilmadi", 404, "NOT_FOUND");

    if (body.supplierId) {
      const sup = await prisma.counterparty.findFirst({
        where: { id: body.supplierId, type: "SUPPLIER", deletedAt: null },
        select: { id: true },
      });
      if (!sup) return jsonErr("Yetkazib beruvchi topilmadi", 404, "NOT_FOUND");
    }
    let purchaseDate: Date | null | undefined;
    if (body.purchaseDate !== undefined) {
      purchaseDate = body.purchaseDate ? new Date(body.purchaseDate) : null;
      if (purchaseDate && Number.isNaN(purchaseDate.getTime())) return jsonErr("Sana noto'g'ri", 422, "VALIDATION");
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (body.adjust) {
        await adjustLot(tx, id, body.adjust.newQty, body.adjust.reason, session.id);
      }
      return tx.inventoryLot.update({
        where: { id },
        data: {
          cost: body.cost,
          costCurrency: body.costCurrency,
          price: body.price,
          priceCurrency: body.priceCurrency,
          supplierId: body.supplierId,
          invoiceNo: body.invoiceNo === undefined ? undefined : body.invoiceNo || null,
          purchaseDate,
        },
      });
    });

    await prisma.log.create({
      data: {
        userId: session.id,
        screen: "/omborxona",
        action: "UPDATE",
        description: body.adjust
          ? `Qoldiq o'zgartirildi: ${lot.catalogProduct.name} ${lot.qty} -> ${body.adjust.newQty} (${body.adjust.reason})`
          : `Partiya tahrirlandi: ${lot.catalogProduct.name}`,
      },
    });
    return jsonOk({ lot: updated });
  } catch (e) {
    return handleError(e);
  }
}

/**
 * O'chirish faqat partiyada o'zining kirimidan boshqa harakat bo'lmasa
 * (xato kiritilgan kirim). Aks holda hisobdan chiqarish kerak.
 */
export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireApiPermission("warehouse.write");
    const { id } = await params;
    const lot = await prisma.inventoryLot.findUnique({
      where: { id },
      include: { catalogProduct: { select: { name: true } } },
    });
    if (!lot) return jsonErr("Partiya topilmadi", 404, "NOT_FOUND");

    const moves = await prisma.stockMovement.findMany({ where: { inventoryLotId: id } });
    const ownReceiptsOnly = moves.every(
      (m) =>
        m.type === "IN" &&
        !m.orderId &&
        (m.reason === STOCK_REASON.RECEIPT || m.reason === STOCK_REASON.TRANSFER_IN)
    );
    const receivedTotal = moves.reduce((s, m) => s + m.qty, 0);
    if (!ownReceiptsOnly || (moves.length > 0 && Math.abs(receivedTotal - lot.qty) > 1e-9)) {
      return jsonErr(
        "Bu partiyadan sotuv, ishlab chiqarish yoki boshqa harakat bo'lgan - o'chirib bo'lmaydi. Qoldiqni \"Hisobdan chiqarish\" orqali nolga tushiring.",
        409,
        "IN_USE"
      );
    }

    await prisma.$transaction(async (tx) => {
      await reverseSupplierLotDebt(tx, id, session.id);
      await tx.stockMovement.deleteMany({ where: { inventoryLotId: id } });
      await tx.inventoryLot.delete({ where: { id } });
    });
    await prisma.log.create({
      data: {
        userId: session.id,
        screen: "/omborxona",
        action: "DELETE",
        description: `Partiya o'chirildi: ${lot.catalogProduct.name} (${lot.qty})`,
      },
    });
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
