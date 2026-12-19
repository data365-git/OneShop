import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";

const Patch = z.object({
  batchNumber: z.string().trim().max(60).nullable().optional(),
  rollNumber: z.string().trim().max(60).nullable().optional(),
  cost: z.number().min(0).nullable().optional(),
  costCurrency: z.enum(["UZS", "USD", "EUR", "RUB"]).optional(),
  status: z.enum(["AVAILABLE", "RESERVED", "IN_USE"]).optional(),
  /** Qolgan qismini hisobdan chiqarish (brak/yo'qolgan) - sabab majburiy */
  writeOff: z.object({ reason: z.string().trim().min(2, "Sababni yozing") }).optional(),
});

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireApiPermission("warehouse.write");
    const { id } = await params;
    const body = Patch.parse(await req.json());
    const roll = await prisma.inventoryRoll.findUnique({
      where: { id },
      include: { catalogProduct: { select: { name: true } } },
    });
    if (!roll) return jsonErr("Rulon topilmadi", 404, "NOT_FOUND");

    const updated = await prisma.$transaction(async (tx) => {
      if (body.writeOff && roll.remainingLengthMm > 0 && roll.status !== "DEPLETED") {
        if (!roll.warehouseId) throw new Error("Rulon omborga biriktirilmagan");
        await tx.stockMovement.create({
          data: {
            catalogProductId: roll.catalogProductId,
            inventoryRollId: roll.id,
            warehouseId: roll.warehouseId,
            type: "WASTE",
            qty: roll.remainingLengthMm / 1000,
            reason: `Hisobdan chiqarish: ${body.writeOff.reason}`,
            createdById: session.id,
          },
        });
      }
      return tx.inventoryRoll.update({
        where: { id },
        data: {
          batchNumber: body.batchNumber === undefined ? undefined : body.batchNumber || null,
          rollNumber: body.rollNumber === undefined ? undefined : body.rollNumber || null,
          cost: body.cost,
          costCurrency: body.costCurrency,
          status: body.writeOff ? "DEPLETED" : body.status,
          remainingLengthMm: body.writeOff ? 0 : undefined,
        },
      });
    });
    await prisma.log.create({
      data: {
        userId: session.id,
        screen: "/omborxona",
        action: "UPDATE",
        description: body.writeOff
          ? `Rulon hisobdan chiqarildi: ${roll.catalogProduct.name} (${body.writeOff.reason})`
          : `Rulon tahrirlandi: ${roll.catalogProduct.name}`,
      },
    });
    return jsonOk({ roll: updated });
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
    const roll = await prisma.inventoryRoll.findUnique({
      where: { id },
      include: { catalogProduct: { select: { name: true } } },
    });
    if (!roll) return jsonErr("Rulon topilmadi", 404, "NOT_FOUND");
    const [moves, items, remnants] = await Promise.all([
      prisma.stockMovement.findMany({ where: { inventoryRollId: id }, select: { type: true, orderId: true } }),
      prisma.orderItem.count({ where: { rollId: id } }),
      prisma.remnant.count({ where: { sourceRollId: id } }),
    ]);
    const onlyReceipt = moves.every((m) => m.type === "IN" && !m.orderId);
    if (!onlyReceipt || items > 0 || remnants > 0 || roll.remainingLengthMm < roll.totalLengthMm) {
      return jsonErr(
        "Bu rulondan kesilgan yoki unga harakat yozilgan - o'chirib bo'lmaydi. \"Hisobdan chiqarish\" qiling.",
        409,
        "IN_USE"
      );
    }
    await prisma.$transaction(async (tx) => {
      await tx.stockMovement.deleteMany({ where: { inventoryRollId: id } });
      await tx.inventoryRoll.delete({ where: { id } });
    });
    await prisma.log.create({
      data: {
        userId: session.id,
        screen: "/omborxona",
        action: "DELETE",
        description: `Rulon o'chirildi: ${roll.catalogProduct.name}`,
      },
    });
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
