import { prisma } from "@/lib/prisma";
import { handleError, jsonOk, requireApiPermission } from "@/lib/api";

/** Bekor qilish sabablari katalogi (faol sabablar, tartib bo'yicha) */
export async function GET() {
  try {
    await requireApiPermission("orders.read");
    const reasons = await prisma.cancelReason.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: "asc" },
      select: { code: true, label: true },
    });
    return jsonOk({ reasons });
  } catch (e) {
    return handleError(e);
  }
}
