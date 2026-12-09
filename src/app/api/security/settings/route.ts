import { handleError, jsonErr, jsonOk } from "@/lib/api";
import { settingsView, updateSettings } from "@/lib/security/service";
import { requireSecurityAdmin } from "@/lib/security/route-helpers";

export async function GET() {
  try {
    await requireSecurityAdmin();
    return jsonOk(await settingsView());
  } catch (e) {
    return handleError(e);
  }
}

export async function PUT(req: Request) {
  try {
    const actor = await requireSecurityAdmin();
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const r = await updateSettings(body, actor.id);
    if (!r.ok) return jsonErr(r.error, 400);
    return jsonOk(await settingsView());
  } catch (e) {
    return handleError(e);
  }
}
