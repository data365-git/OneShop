import { handleError, jsonOk, requireApiPermission } from "@/lib/api";
import { batchUpdate, batchUpdateBody, logFinance } from "@/lib/finance";

// "Ommaviy tahrirlash": tanlangan operatsiyalarning holati, bo'limi, hisobi,
// kategoriyasi yoki to'lov usuli birdan o'zgaradi
export async function POST(req: Request) {
  try {
    const session = await requireApiPermission("finance.write");
    const body = batchUpdateBody.parse(await req.json());
    const rows = await batchUpdate(session.id, body.ids, body.updates);
    await logFinance(
      session.id,
      "UPDATE",
      `Ommaviy tahrir: ${rows.length} ta operatsiya (${Object.keys(body.updates).join(", ")})`
    );
    return jsonOk({ count: rows.length });
  } catch (e) {
    return handleError(e);
  }
}
