import { handleError, jsonErr, jsonOk } from "@/lib/api";
import { createProfileLink, myTelegram } from "@/lib/security/service";
import { requestContext } from "@/lib/security/request";
import { lockScreenSession } from "@/lib/security/route-helpers";

/** O'z Telegrami holati */
export async function GET() {
  try {
    const s = await lockScreenSession();
    return jsonOk(await myTelegram(s.id));
  } catch (e) {
    return handleError(e);
  }
}

/** O'z Telegramini ulash uchun bir martalik /start havola (profil yoki qulf oynasi) */
export async function POST() {
  try {
    const s = await lockScreenSession();
    const r = await createProfileLink(s.id, await requestContext());
    if (!r.ok) return jsonErr(r.error, 400);
    return jsonOk(r);
  } catch (e) {
    return handleError(e);
  }
}
