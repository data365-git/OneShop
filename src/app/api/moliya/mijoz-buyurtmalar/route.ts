import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";

// To'lov oynasi uchun: mijozning qarzi qolgan (bekor qilinmagan) buyurtmalari.
// Alohida yo'l - "Buyurtmalar" ruxsati bo'lmagan kassir ham to'lov qabul qila olsin.
export async function GET(req: Request) {
  try {
    await requireApiPermission("finance.write");
    const clientId = new URL(req.url).searchParams.get("clientId");
    if (!clientId) return jsonErr("Mijoz ko'rsatilmagan", 422, "CLIENT_REQUIRED");
    const orders = await prisma.order.findMany({
      where: { clientId, status: { not: "CANCELLED" }, agreedAmount: { gt: 0 } },
      orderBy: { createdAt: "asc" },
      take: 300,
      select: { id: true, orderNumber: true, agreedAmount: true, paidAmount: true, orderCurrency: true },
    });
    return jsonOk({
      orders: orders
        .filter((o) => (o.agreedAmount ?? 0) - o.paidAmount > 0.009)
        .map((o) => ({
          id: o.id,
          orderNumber: o.orderNumber,
          agreedAmount: o.agreedAmount ?? 0,
          paidAmount: o.paidAmount,
          orderCurrency: o.orderCurrency,
        })),
    });
  } catch (e) {
    return handleError(e);
  }
}
