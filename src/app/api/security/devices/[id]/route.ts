import { handleError, jsonErr, jsonOk } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { updateDevice } from "@/lib/security/devices";
import { record } from "@/lib/security/service";
import { requireSecurityAdmin } from "@/lib/security/route-helpers";

/** Qurilmaga nom berish / tasdiqlash / bloklash */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireSecurityAdmin();
    const { id } = await params;
    const body = (await req.json().catch(() => ({}))) as { name?: unknown; status?: unknown };
    const r = await updateDevice(id, body, actor.id);
    if (!r.ok) return jsonErr(r.error, r.status);
    if (body.status === "blocked") {
      const dev = await prisma.userDevice.findUnique({ where: { id }, select: { userId: true, userAgent: true, lastIp: true, name: true } });
      if (dev) {
        await record("device_blocked", dev.userId, { ip: dev.lastIp, userAgent: dev.userAgent }, null, { by: actor.id, name: dev.name });
      }
    }
    return jsonOk({ saved: true });
  } catch (e) {
    return handleError(e);
  }
}
