import { handleError, jsonOk, requireApiPermission } from "@/lib/api";
import { forecast } from "@/lib/budget";
import { tashkentToday } from "@/lib/finance-core";

// Moliyaviy prognoz: ?year=2026&budget=<id>&currency=UZS
export async function GET(req: Request) {
  try {
    await requireApiPermission("finance.read");
    const sp = new URL(req.url).searchParams;
    const year = Number(sp.get("year")) || Number(tashkentToday().slice(0, 4));
    return jsonOk({ forecast: await forecast(year, { budgetId: sp.get("budget"), currency: sp.get("currency") }) });
  } catch (e) {
    return handleError(e);
  }
}
