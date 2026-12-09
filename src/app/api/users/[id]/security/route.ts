import { handleError, jsonErr, jsonOk } from "@/lib/api";
import { userSecurity } from "@/lib/security/service";
import { requireSecurityAdmin } from "@/lib/security/route-helpers";

/** Xodim profili: Telegram, blok, oxirgi kirish */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireSecurityAdmin();
    const { id } = await params;
    const view = await userSecurity(id);
    if (!view) return jsonErr("Xodim topilmadi", 404);
    return jsonOk(view);
  } catch (e) {
    return handleError(e);
  }
}
