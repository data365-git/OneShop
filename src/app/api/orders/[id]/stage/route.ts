import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { sellerScope } from "../../helpers";

// Bir holat ichida (status o'zgarmasdan) kanban ustunini almashtirish.
// stageId: null - holatning tizim ustuni.
const Body = z.object({ stageId: z.string().min(1).nullable() });

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiPermission("orders.write");
    const { id } = await params;
    const { stageId } = Body.parse(await req.json());
    const order = await prisma.order.findFirst({ where: { id, ...sellerScope(session) }, select: { id: true, status: true, stageId: true } });
    if (!order) return jsonErr("Buyurtma topilmadi", 404);
    if (stageId) {
      const stage = await prisma.orderStage.findUnique({ where: { id: stageId } });
      if (!stage || stage.archivedAt) return jsonErr("Bosqich topilmadi", 404);
      if (stage.status !== order.status) {
        return jsonErr("Bu bosqich buyurtmaning holatiga mos emas - avval holatini o'zgartiring", 422, "STAGE_STATUS_MISMATCH");
      }
      // Tizim ustuni = null
      if (stage.isSystem) {
        await prisma.order.update({ where: { id }, data: { stageId: null } });
        return jsonOk({ ok: true });
      }
    }
    await prisma.order.update({ where: { id }, data: { stageId } });
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
