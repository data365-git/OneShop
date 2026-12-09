import { handleError, jsonErr, jsonOk } from "@/lib/api";
import { unlockUser, userSecurity } from "@/lib/security/service";
import { requireSecurityAdmin } from "@/lib/security/route-helpers";

/** Blokdan chiqarish (xato kodlar yoki "Bu men emasman") */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireSecurityAdmin();
    const { id } = await params;
    if (!(await userSecurity(id))) return jsonErr("Xodim topilmadi", 404);
    await unlockUser(id, actor.id);
    return jsonOk(await userSecurity(id));
  } catch (e) {
    return handleError(e);
  }
}
