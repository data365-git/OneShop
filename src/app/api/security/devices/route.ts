import { handleError, jsonOk } from "@/lib/api";
import { listDevices } from "@/lib/security/devices";
import { requireSecurityAdmin } from "@/lib/security/route-helpers";

export async function GET() {
  try {
    await requireSecurityAdmin();
    return jsonOk(await listDevices());
  } catch (e) {
    return handleError(e);
  }
}
