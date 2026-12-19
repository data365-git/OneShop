import { z } from "zod";
import { handleError, jsonOk, requireApiPermission } from "@/lib/api";
import { logFinance, restorePayments } from "@/lib/finance";

const Body = z.object({ ids: z.array(z.string().min(1)).min(1).max(500) });

// Korzinadan bir nechta operatsiyani birdan tiklash
export async function POST(req: Request) {
  try {
    const session = await requireApiPermission("finance.write");
    const { ids } = Body.parse(await req.json());
    const count = await restorePayments(ids);
    await logFinance(session.id, "UPDATE", `Korzinadan tiklandi: ${count} ta operatsiya`);
    return jsonOk({ count });
  } catch (e) {
    return handleError(e);
  }
}
