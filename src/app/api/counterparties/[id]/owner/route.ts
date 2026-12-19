import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";

const Body = z.object({ ownerId: z.string().min(1).nullable() });

/**
 * Mijozni sotuvchiga biriktirish / olib tashlash (faqat `clients.assign`).
 * Mijoz va uning buyurtma/to'lovlari o'zgarmaydi - faqat kim ko'rishi.
 */
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiPermission("clients.assign");
    const { id } = await params;
    const { ownerId } = Body.parse(await req.json());
    const client = await prisma.counterparty.findUnique({ where: { id }, select: { id: true, type: true, name: true, ownerId: true } });
    if (!client || client.type !== "CLIENT") return jsonErr("Mijoz topilmadi", 404);
    let ownerName = "biriktirilmagan";
    if (ownerId) {
      const owner = await prisma.user.findUnique({ where: { id: ownerId }, select: { id: true, name: true, isActive: true } });
      if (!owner || !owner.isActive) return jsonErr("Sotuvchi topilmadi yoki faol emas", 422);
      ownerName = owner.name;
    }
    if (client.ownerId !== ownerId) {
      await prisma.$transaction([
        prisma.counterparty.update({ where: { id }, data: { ownerId } }),
        prisma.log.create({
          data: { userId: session.id, screen: "/mijozlar", action: "UPDATE", description: `${client.name}: mas'ul sotuvchi - ${ownerName}` },
        }),
      ]);
    }
    return jsonOk({ ownerId });
  } catch (e) {
    return handleError(e);
  }
}
