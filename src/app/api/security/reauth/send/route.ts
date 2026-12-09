import { handleError, jsonErr, jsonOk } from "@/lib/api";
import { sendReauth } from "@/lib/security/service";
import { requestContext } from "@/lib/security/request";
import { lockScreenSession } from "@/lib/security/route-helpers";

export async function POST() {
  try {
    const s = await lockScreenSession();
    if (!s.sid) return jsonErr("Sessiya topilmadi, qaytadan kiring", 401, "UNAUTHORIZED");
    const res = await sendReauth(s.sid, s.id, await requestContext());
    if (!res.ok) return jsonErr(res.error, 400);
    return jsonOk({ sent: true });
  } catch (e) {
    return handleError(e);
  }
}
