import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { normalizeOrderStageOrder } from "@/lib/order-stages";

// Berilgan bosqichlarning yangi tartibi: ular egallab turgan o'rinlar (sortOrder) saqlanadi,
// faqat o'zaro joylashuvi almashadi - boshqa guruhlar tartibi buzilmaydi.
const Body = z.object({ ids: z.array(z.string().min(1)).min(2).max(100) });

export async function POST(req: Request) {
  try {
    const session = await requireApiPermission("settings.write");
    const { ids } = Body.parse(await req.json());
    if (new Set(ids).size !== ids.length) return jsonErr("Bosqichlar takrorlanmasin", 422);
    const rows = await prisma.orderStage.findMany({ where: { id: { in: ids } }, select: { id: true, sortOrder: true } });
    if (rows.length !== ids.length) return jsonErr("Bosqich topilmadi", 404, "NOT_FOUND");
    const slots = rows.map((r) => r.sortOrder).sort((a, b) => a - b);
    await prisma.$transaction(async (tx) => {
      for (let i = 0; i < ids.length; i++) await tx.orderStage.update({ where: { id: ids[i] }, data: { sortOrder: slots[i] } });
      await normalizeOrderStageOrder(tx);
      await tx.log.create({
        data: { userId: session.id, screen: "/sozlamalar", action: "UPDATE", description: "Buyurtma bosqichlari tartibi o'zgartirildi" },
      });
    });
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
