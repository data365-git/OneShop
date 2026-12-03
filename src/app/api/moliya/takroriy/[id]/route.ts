import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { logFinance, recurringBody } from "@/lib/finance";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const session = await requireApiPermission("finance.write");
    const { id } = await params;
    const body = recurringBody.partial().parse(await req.json());
    const current = await prisma.recurringPayment.findUnique({ where: { id } });
    if (!current) return jsonErr("Takroriy to'lov topilmadi", 404);
    const accountId = body.accountId === undefined ? current.accountId : body.accountId;
    const currency = body.currency ?? current.currency;
    if (accountId) {
      const acc = await prisma.account.findUnique({ where: { id: accountId } });
      if (!acc) return jsonErr("Hisob topilmadi", 404);
      if (acc.currency !== currency) return jsonErr("Hisob valyutasi to'lov valyutasiga mos emas", 422);
    }
    const item = await prisma.recurringPayment.update({
      where: { id },
      data: {
        ...body,
        accountId: body.accountId === undefined ? undefined : body.accountId || null,
        categoryId: body.categoryId === undefined ? undefined : body.categoryId || null,
        department: body.department === undefined ? undefined : body.department || null,
        counterpartyName: body.counterpartyName === undefined ? undefined : body.counterpartyName || null,
        notes: body.notes === undefined ? undefined : body.notes || null,
        nextDueOn: body.nextDueOn ? new Date(body.nextDueOn) : undefined,
        remindedForDue: body.nextDueOn ? null : undefined,
      },
    });
    await logFinance(session.id, "UPDATE", `Takroriy to'lov o'zgartirildi: ${item.name}`);
    return jsonOk({ item });
  } catch (e) {
    return handleError(e);
  }
}

// O'chirilsa, avval yozilgan to'lovlar o'z joyida qoladi (bog'lanish uziladi)
export async function DELETE(_req: Request, { params }: Ctx) {
  try {
    const session = await requireApiPermission("finance.write");
    const { id } = await params;
    const item = await prisma.recurringPayment.findUnique({ where: { id } });
    if (!item) return jsonErr("Takroriy to'lov topilmadi", 404);
    await prisma.$transaction([
      prisma.payment.updateMany({ where: { recurringPaymentId: id }, data: { recurringPaymentId: null } }),
      prisma.recurringPayment.delete({ where: { id } }),
    ]);
    await logFinance(session.id, "DELETE", `Takroriy to'lov o'chirildi: ${item.name}`);
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
