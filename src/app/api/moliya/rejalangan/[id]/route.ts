import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { logFinance } from "@/lib/finance";
import { plannedBody } from "@/lib/budget";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const session = await requireApiPermission("finance.write");
    const { id } = await params;
    const body = plannedBody.partial().parse(await req.json());
    const current = await prisma.plannedPayment.findFirst({ where: { id, deletedAt: null } });
    if (!current) return jsonErr("Rejalangan to'lov topilmadi", 404);
    if (body.status === "PAID" && current.status !== "PAID") {
      return jsonErr(
        "\"To'landi\" belgisi faqat haqiqiy to'lov yaratilganda qo'yiladi - rejadagi \"To'landi\" tugmasini bosib to'lovni kiriting",
        422,
        "PLANNED_NEEDS_PAYMENT"
      );
    }
    const type = body.type ?? current.type;
    const categoryId = body.categoryId === undefined ? current.categoryId : body.categoryId;
    if (categoryId) {
      const c = await prisma.transactionCategory.findUnique({ where: { id: categoryId } });
      if (!c) return jsonErr("Kategoriya topilmadi", 404);
      if (c.type !== type) return jsonErr("Kategoriya turi to'lov turiga mos emas", 422);
    }
    const item = await prisma.plannedPayment.update({
      where: { id },
      data: {
        type: body.type,
        title: body.title,
        amount: body.amount,
        currency: body.currency,
        dueDate: body.dueDate ? new Date(`${body.dueDate}T00:00:00.000Z`) : undefined,
        categoryId: body.categoryId === undefined ? undefined : body.categoryId || null,
        note: body.note === undefined ? undefined : body.note || null,
        status: body.status,
        paidAt: body.status === undefined ? undefined : body.status === "PAID" ? new Date() : null,
      },
    });
    await logFinance(session.id, "UPDATE", `Rejalangan to'lov o'zgartirildi: ${item.title}`);
    return jsonOk({ id: item.id });
  } catch (e) {
    return handleError(e);
  }
}

export async function DELETE(_req: Request, { params }: Ctx) {
  try {
    const session = await requireApiPermission("finance.write");
    const { id } = await params;
    const current = await prisma.plannedPayment.findFirst({ where: { id, deletedAt: null } });
    if (!current) return jsonErr("Rejalangan to'lov topilmadi", 404);
    await prisma.plannedPayment.update({ where: { id }, data: { deletedAt: new Date() } });
    await logFinance(session.id, "DELETE", `Rejalangan to'lov o'chirildi: ${current.title}`);
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
