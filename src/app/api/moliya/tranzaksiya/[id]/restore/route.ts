import { handleError, jsonOk, requireApiPermission } from "@/lib/api";
import { logFinance, restorePayment } from "@/lib/finance";
import { transactionNumber } from "@/lib/finance-core";

// Korzinadan tiklash: yozuv ro'yxatga, ta'siri balansga qaytadi
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiPermission("finance.write");
    const { id } = await params;
    const p = await restorePayment(id);
    await logFinance(session.id, "UPDATE", `Operatsiya tiklandi: ${transactionNumber(p.seq)}`);
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
