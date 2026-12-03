import { handleError, jsonOk, requireApiPermission } from "@/lib/api";
import { logFinance, purgePayments } from "@/lib/finance";

// "Korzinani tozalash" - hammasi butunlay o'chadi (bazada iz qoladi). Faqat finance.manage
export async function DELETE() {
  try {
    const session = await requireApiPermission("finance.manage");
    const count = await purgePayments();
    await logFinance(session.id, "DELETE", `Korzina tozalandi: ${count} ta operatsiya`);
    return jsonOk({ count });
  } catch (e) {
    return handleError(e);
  }
}
