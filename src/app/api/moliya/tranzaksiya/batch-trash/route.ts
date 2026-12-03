import { handleError, jsonOk, requireApiPermission } from "@/lib/api";
import { batchTrashBody, logFinance, trashPayments } from "@/lib/finance";

export async function POST(req: Request) {
  try {
    const session = await requireApiPermission("finance.write");
    const body = batchTrashBody.parse(await req.json());
    const count = await trashPayments(session.id, body.ids, body.reason);
    await logFinance(session.id, "DELETE", `Korzinaga: ${count} ta operatsiya`);
    return jsonOk({ count });
  } catch (e) {
    return handleError(e);
  }
}
