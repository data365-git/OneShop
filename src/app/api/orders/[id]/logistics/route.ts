import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { sellerScope } from "../../helpers";

// OS-181: bosqichni "Yetkazilmoqda"/"Yetkazildi"ga o'tkazishdagi yetkazish oynasi
// uchun joriy yetkazish ma'lumoti va haydovchilar ro'yxati. Saqlash - PATCH /api/orders/[id].
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiPermission("orders.read");
    const { id } = await params;
    const [order, driverEmployees] = await Promise.all([
      prisma.order.findFirst({
        where: { id, ...sellerScope(session) },
        select: {
          driverName: true,
          driverPhone: true,
          driverCarNumber: true,
          deliveryCost: true,
          deliveryAddress: true,
          expectedDeliveryDate: true,
        },
      }),
      prisma.employee.findMany({
        where: { position: "Haydovchi" },
        include: { counterparty: { select: { name: true, phone: true } } },
        orderBy: { counterparty: { name: "asc" } },
      }),
    ]);
    if (!order) return jsonErr("Buyurtma topilmadi", 404, "NOT_FOUND");
    return jsonOk({
      logistics: {
        driverName: order.driverName ?? "",
        driverPhone: order.driverPhone ?? "",
        driverCarNumber: order.driverCarNumber ?? "",
        deliveryCost: order.deliveryCost ?? 0,
        deliveryAddress: order.deliveryAddress ?? "",
        expectedDeliveryDate: order.expectedDeliveryDate ? order.expectedDeliveryDate.toISOString().slice(0, 10) : "",
      },
      drivers: driverEmployees.map((e) => ({
        id: e.counterpartyId,
        name: e.counterparty.name,
        phone: e.counterparty.phone,
        carNumber: e.carNumber,
      })),
    });
  } catch (e) {
    return handleError(e);
  }
}
