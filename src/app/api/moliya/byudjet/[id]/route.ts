import { handleError, jsonOk, requireApiPermission } from "@/lib/api";
import { logFinance } from "@/lib/finance";
import { budgetUpdateBody, budgetView, deleteBudget, updateBudget } from "@/lib/budget";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  try {
    await requireApiPermission("finance.read");
    const { id } = await params;
    return jsonOk({ budget: await budgetView(id) });
  } catch (e) {
    return handleError(e);
  }
}

// Faqat qoralama tahrirlanadi; moddalar ro'yxati to'liq almashtiriladi
export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const session = await requireApiPermission("finance.write");
    const { id } = await params;
    const body = budgetUpdateBody.parse(await req.json());
    await updateBudget(id, body);
    await logFinance(session.id, "UPDATE", `Byudjet o'zgartirildi`);
    return jsonOk({ budget: await budgetView(id) });
  } catch (e) {
    return handleError(e);
  }
}

export async function DELETE(_req: Request, { params }: Ctx) {
  try {
    const session = await requireApiPermission("finance.write");
    const { id } = await params;
    const b = await deleteBudget(id);
    await logFinance(session.id, "DELETE", `Byudjet qoralamasi o'chirildi: ${b.name}`);
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
