import { handleError, jsonOk } from "@/lib/api";
import { listEvents } from "@/lib/security/service";
import { requireSecurityAdmin } from "@/lib/security/route-helpers";

/** Xavfsizlik jurnali: ?userId&type&from=YYYY-MM-DD&to=YYYY-MM-DD&before=<cursor>&limit */
export async function GET(req: Request) {
  try {
    await requireSecurityAdmin();
    const sp = new URL(req.url).searchParams;
    const limit = Math.min(Math.max(Number(sp.get("limit")) || 50, 1), 200);
    const pick = (k: string) => sp.get(k)?.trim() || undefined;
    return jsonOk(
      await listEvents({ userId: pick("userId"), type: pick("type"), from: pick("from"), to: pick("to"), before: pick("before"), limit }),
    );
  } catch (e) {
    return handleError(e);
  }
}
