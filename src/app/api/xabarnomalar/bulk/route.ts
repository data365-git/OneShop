import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonOk, requireApiSession } from "@/lib/api";
import { unreadFor } from "@/lib/jobs/notify";

// Hammasini o'qilgan qilish yoki o'qilganlarni tozalash. Umumiy
// bildirishnomalar hamma uchun o'chmaydi - faqat shu xodimda yashiriladi.
const Body = z.object({ action: z.enum(["read-all", "clear-read"]) });

export async function POST(req: Request) {
  try {
    const session = await requireApiSession();
    const me = session.id;
    const { action } = Body.parse(await req.json());
    const now = new Date();
    if (action === "read-all") {
      const shared = await prisma.notification.findMany({
        where: { AND: [unreadFor(me), { userId: null }] },
        select: { id: true },
      });
      const [own] = await prisma.$transaction([
        prisma.notification.updateMany({ where: { userId: me, readAt: null }, data: { readAt: now } }),
        prisma.notificationState.updateMany({
          where: { userId: me, notificationId: { in: shared.map((s) => s.id) } },
          data: { readAt: now },
        }),
        prisma.notificationState.createMany({
          data: shared.map((s) => ({ notificationId: s.id, userId: me, readAt: now })),
          skipDuplicates: true,
        }),
      ]);
      return jsonOk({ count: own.count + shared.length });
    }
    const [own, shared] = await prisma.$transaction([
      prisma.notification.deleteMany({ where: { userId: me, readAt: { not: null } } }),
      prisma.notificationState.updateMany({
        where: { userId: me, readAt: { not: null }, hiddenAt: null },
        data: { hiddenAt: now },
      }),
    ]);
    return jsonOk({ count: own.count + shared.count });
  } catch (e) {
    return handleError(e);
  }
}
