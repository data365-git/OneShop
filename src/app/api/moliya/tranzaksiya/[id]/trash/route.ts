import { prisma } from "@/lib/prisma";
import { handleError, jsonOk, requireApiPermission } from "@/lib/api";
import { logFinance, trashBody, trashPayments } from "@/lib/finance";
import { transactionNumber } from "@/lib/finance-core";

// Korzinaga: pul hisobga qaytadi, yozuv "Korzina" da sababi bilan turadi
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiPermission("finance.write");
    const { id } = await params;
    const body = trashBody.parse(await req.json().catch(() => ({})));
    await trashPayments(session.id, [id], body.reason);
    const p = await prisma.payment.findUnique({ where: { id }, select: { seq: true } });
    await logFinance(session.id, "DELETE", `Operatsiya korzinaga: ${p ? transactionNumber(p.seq) : id}`);
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
