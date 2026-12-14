import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";

/**
 * Eski "bo'sh" o'tkazmalarni (mahsulotsiz, hech narsa ko'chirmagan) bekor
 * qilish. Yakunlangan o'tkazma qoldiqni allaqachon ko'chirgan - uni bekor
 * qilib bo'lmaydi (teskari o'tkazma yarating).
 */
export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireApiPermission("warehouse.write");
    const { id } = await params;
    const t = await prisma.stockTransfer.findUnique({
      where: { id },
      select: { transferNumber: true, status: true, _count: { select: { items: true } } },
    });
    if (!t) return jsonErr("O'tkazma topilmadi", 404, "NOT_FOUND");
    if (t.status === "COMPLETED") {
      return jsonErr("Yakunlangan o'tkazma qoldiqni ko'chirib bo'lgan. Qaytarish uchun teskari yo'nalishda yangi o'tkazma yarating.", 409, "COMPLETED");
    }
    if (t._count.items > 0 && t.status !== "CANCELLED") {
      return jsonErr("Mahsulotli o'tkazmani o'chirib bo'lmaydi", 409, "IN_USE");
    }
    await prisma.stockTransfer.delete({ where: { id } });
    await prisma.log.create({
      data: {
        userId: session.id,
        screen: "/filiallar",
        action: "DELETE",
        description: `O'tkazma o'chirildi: ${t.transferNumber}`,
      },
    });
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
