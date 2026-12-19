import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { ReceiptDraftSchema } from "@/lib/receipt-schema";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireApiPermission("warehouse.read");
    const { id } = await params;
    const receipt = await prisma.stockReceipt.findUnique({ where: { id } });
    if (!receipt) return jsonErr("Qoralama topilmadi", 404, "NOT_FOUND");
    return jsonOk({ receipt });
  } catch (e) {
    return handleError(e);
  }
}

/** Qoralamani yangilash (faqat DRAFT) */
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiPermission("warehouse.write");
    const { id } = await params;
    const data = ReceiptDraftSchema.parse((await req.json()).data);
    const upd = await prisma.stockReceipt.updateMany({
      where: { id, status: "DRAFT" },
      data: { warehouseId: data.warehouseId || null, supplierId: data.supplierId || null, payload: data },
    });
    if (upd.count === 0) return jsonErr("Qoralama topilmadi yoki allaqachon kirim qilingan", 409, "INVALID_STATE");
    const receipt = await prisma.stockReceipt.findUniqueOrThrow({ where: { id } });
    await prisma.log.create({
      data: { userId: session.id, screen: "/omborxona", action: "UPDATE", description: `Kirim qoralamasi yangilandi: ${receipt.number}` },
    });
    return jsonOk({ receipt });
  } catch (e) {
    return handleError(e);
  }
}

/** Qoralamani o'chirish (faqat DRAFT; ombor/moliyaga ta'sir qilmaydi) */
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiPermission("warehouse.write");
    const { id } = await params;
    const rec = await prisma.stockReceipt.findUnique({ where: { id } });
    const del = await prisma.stockReceipt.deleteMany({ where: { id, status: "DRAFT" } });
    if (del.count === 0) return jsonErr("Qoralama topilmadi yoki allaqachon kirim qilingan", 409, "INVALID_STATE");
    await prisma.log.create({
      data: { userId: session.id, screen: "/omborxona", action: "DELETE", description: `Kirim qoralamasi o'chirildi: ${rec?.number ?? id}` },
    });
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
