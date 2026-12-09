import { handleError, jsonErr, jsonOk } from "@/lib/api";
import { unlinkTelegram, userSecurity } from "@/lib/security/service";
import { requireSecurityAdmin } from "@/lib/security/route-helpers";

/** Xodimning Telegramini uzish (telefon yo'qoldi). Keyingi kirishda qayta ulaydi. */
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireSecurityAdmin();
    const { id } = await params;
    if (!(await userSecurity(id))) return jsonErr("Xodim topilmadi", 404);
    await unlinkTelegram(id, actor.id);
    return jsonOk(await userSecurity(id));
  } catch (e) {
    return handleError(e);
  }
}
