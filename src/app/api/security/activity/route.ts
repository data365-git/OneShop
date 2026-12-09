import { handleError, jsonOk } from "@/lib/api";
import { securityState, touchActivity } from "@/lib/security/service";
import { lockScreenSession } from "@/lib/security/route-helpers";

/**
 * Brauzer har daqiqada xabar beradi. `{ active: true }` - foydalanuvchi
 * nimadir qildi (sessiya faolligi uzayadi); `{ active: false }` - faqat
 * ekran qulflanishi kerakmi, so'raydi.
 */
export async function POST(req: Request) {
  try {
    const s = await lockScreenSession();
    const body = (await req.json().catch(() => ({}))) as { active?: boolean };
    const state = body.active ? await touchActivity(s.sid, s.id) : await securityState(s.sid, s.id, true);
    return jsonOk({ locked: state.reauthRequired, twoFactor: state.twoFactor, telegramLinked: state.telegramLinked, idleMinutes: state.idleMinutes });
  } catch (e) {
    return handleError(e);
  }
}
