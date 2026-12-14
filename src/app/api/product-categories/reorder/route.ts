import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiSession } from "@/lib/api";
import { hasPermission } from "@/lib/auth";

const Body = z.object({ orderedIds: z.array(z.string().min(1)).min(1).max(1000) });

// Tartibni bitta so'rovda o'zgartirish: ro'yxatdagi o'rni = sortOrder.
// Hammasi bitta tranzaksiyada - yarmi yozilib, yarmi yo'qolib qolmaydi.
export async function POST(req: Request) {
  try {
    const session = await requireApiSession();
    if (!hasPermission(session, "settings.write") && !hasPermission(session, "warehouse.write")) {
      throw new Error("FORBIDDEN");
    }
    const { orderedIds } = Body.parse(await req.json());
    if (new Set(orderedIds).size !== orderedIds.length) return jsonErr("Ro'yxatda takrorlangan kategoriya bor", 422, "VALIDATION");
    const rows = await prisma.productCategory.findMany({ where: { id: { in: orderedIds } }, select: { id: true, sortOrder: true } });
    if (rows.length !== orderedIds.length) return jsonErr("Kategoriya topilmadi - sahifani yangilang", 404, "NOT_FOUND");
    const current = new Map(rows.map((r) => [r.id, r.sortOrder]));
    const changes = orderedIds.map((id, i) => ({ id, i })).filter((x) => current.get(x.id) !== x.i);
    if (changes.length > 0) {
      await prisma.$transaction([
        ...changes.map((x) => prisma.productCategory.update({ where: { id: x.id }, data: { sortOrder: x.i } })),
        prisma.log.create({
          data: { userId: session.id, screen: "/sozlamalar", action: "UPDATE", description: "Kategoriyalar tartibi o'zgartirildi" },
        }),
      ]);
    }
    return jsonOk({ updated: changes.length });
  } catch (e) {
    return handleError(e);
  }
}
