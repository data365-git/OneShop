import { handleError, jsonOk, requireApiPermission } from "@/lib/api";
import { listCourierDeliveries } from "@/lib/courier";

/** Kuryerning o'ziga biriktirilgan yetkazishlari (summasiz). Boshqa kuryerniki chiqmaydi. */
export async function GET() {
  try {
    const session = await requireApiPermission("delivery.read");
    return jsonOk({ deliveries: await listCourierDeliveries(session.id) });
  } catch (e) {
    return handleError(e);
  }
}
