import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import {
  logFinance,
  patchPaymentBody,
  paymentInclude,
  purgePayments,
  toPaymentRow,
  updatePaymentDetailed,
} from "@/lib/finance";
import { transactionNumber } from "@/lib/finance-core";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  try {
    await requireApiPermission("finance.read");
    const { id } = await params;
    const p = await prisma.payment.findUnique({ where: { id }, include: paymentInclude });
    if (!p || p.purgedAt) return jsonErr("Operatsiya topilmadi", 404, "PAYMENT_NOT_FOUND");
    return jsonOk({ payment: toPaymentRow(p) });
  } catch (e) {
    return handleError(e);
  }
}

// "Tranzaksiyani tahrirlash" - hamma maydon ixtiyoriy, balans qayta hisoblanadi
export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const session = await requireApiPermission("finance.write");
    const { id } = await params;
    const body = patchPaymentBody.parse(await req.json());
    const { payment: updated, warnings } = await updatePaymentDetailed(session.id, id, body);
    await logFinance(session.id, "UPDATE", `Operatsiya tahrirlandi: ${transactionNumber(updated.seq)}`);
    const full = await prisma.payment.findUniqueOrThrow({ where: { id }, include: paymentInclude });
    return jsonOk({ payment: toPaymentRow(full), warnings });
  } catch (e) {
    return handleError(e);
  }
}

// Korzinadan butunlay o'chirish (faqat finance.delete_permanent). Yozuv bazada iz sifatida qoladi
export async function DELETE(_req: Request, { params }: Ctx) {
  try {
    const session = await requireApiPermission("finance.delete_permanent");
    const { id } = await params;
    const p = await prisma.payment.findUnique({ where: { id } });
    if (!p || p.purgedAt) return jsonErr("Operatsiya topilmadi", 404, "PAYMENT_NOT_FOUND");
    if (!p.deletedAt) return jsonErr("Avval korzinaga yuboring", 409, "PAYMENT_NOT_TRASHED");
    await purgePayments([id]);
    await logFinance(session.id, "DELETE", `Operatsiya butunlay o'chirildi: ${transactionNumber(p.seq)}`);
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
