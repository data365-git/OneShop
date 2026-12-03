import { handleError, jsonOk, requireApiPermission } from "@/lib/api";
import { logFinance } from "@/lib/finance";
import { budgetCreateBody, createBudget, listBudgets } from "@/lib/budget";

// Byudjet versiyalari: ro'yxat va yangi versiya (nusxa yoki standart moddalar)

export async function GET(req: Request) {
  try {
    await requireApiPermission("finance.read");
    const year = Number(new URL(req.url).searchParams.get("year")) || undefined;
    return jsonOk({ budgets: await listBudgets(year) });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  try {
    const session = await requireApiPermission("finance.write");
    const body = budgetCreateBody.parse(await req.json());
    const id = await createBudget(body, session.id);
    await logFinance(session.id, "CREATE", `Byudjet yaratildi: ${body.year}`);
    return jsonOk({ id });
  } catch (e) {
    return handleError(e);
  }
}
