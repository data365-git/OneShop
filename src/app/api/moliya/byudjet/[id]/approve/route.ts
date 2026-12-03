import { handleError, jsonOk, requireApiPermission } from "@/lib/api";
import { logFinance } from "@/lib/finance";
import { approveBudget } from "@/lib/budget";

// Tasdiqlash: shu yilning oldingi tasdiqlangan versiyasi arxivga o'tadi
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiPermission("finance.manage");
    const { id } = await params;
    const b = await approveBudget(id, session.id);
    await logFinance(session.id, "UPDATE", `Byudjet tasdiqlandi: ${b.name}`);
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
