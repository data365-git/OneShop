import { handleError, jsonErr, jsonOk } from "@/lib/api";
import { lockMessage, verifyReauth } from "@/lib/security/service";
import { requestContext } from "@/lib/security/request";
import { lockScreenSession } from "@/lib/security/route-helpers";

export async function POST(req: Request) {
  try {
    const s = await lockScreenSession();
    if (!s.sid) return jsonErr("Sessiya topilmadi, qaytadan kiring", 401, "UNAUTHORIZED");
    const body = (await req.json().catch(() => ({}))) as { code?: string };
    const r = await verifyReauth(s.sid, s.id, String(body.code ?? ""), await requestContext());
    if (r.status === "ok") return jsonOk({ unlocked: true });
    if (r.status === "bad") return jsonErr(`Kod noto'g'ri. Urinish qoldi: ${r.attemptsLeft}`, 400);
    if (r.status === "locked") return jsonErr(lockMessage(r.until), 423, "SIGNED_OUT");
    return jsonErr("Kod muddati tugadi. Yangi kod oling.", 400);
  } catch (e) {
    return handleError(e);
  }
}
