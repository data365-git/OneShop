import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ApiError, handleError, jsonOk, requireApiSession } from "@/lib/api";
import { hasPermission } from "@/lib/auth";
import { hideFor, setRead, visibleTo } from "@/lib/jobs/notify";

// Bildirishnoma: o'qilgan/o'qilmagan belgilash va o'chirish.
// Shaxsiy bildirishnomani egasi o'zgartiradi. Umumiy (userId yo'q)
// bildirishnomaning o'qilgan holati har bir xodimda alohida saqlanadi;
// "o'chirish" uni faqat shu xodimda yashiradi. Hamma uchun o'chirish
// (?all=1) - faqat sozlamalarni boshqaradigan xodim.

const Patch = z.object({ read: z.boolean() });

async function load(id: string, userId: string) {
  const n = await prisma.notification.findFirst({ where: { id, AND: [visibleTo(userId)] } });
  if (!n) throw new ApiError("Bildirishnoma topilmadi", 404, "NOT_FOUND");
  return n;
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiSession();
    const { id } = await params;
    const { read } = Patch.parse(await req.json());
    const n = await load(id, session.id);
    await setRead(n, session.id, read);
    return jsonOk({ id, read });
  } catch (e) {
    return handleError(e);
  }
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiSession();
    const { id } = await params;
    const all = new URL(req.url).searchParams.get("all") === "1";
    if (all) {
      // Rahbar o'zida yashirgan umumiy xabarni ham hamma uchun o'chira oladi
      if (!hasPermission(session, "settings.write")) {
        throw new ApiError("Umumiy bildirishnomani hamma uchun faqat rahbar o'chira oladi", 403, "FORBIDDEN");
      }
      const shared = await prisma.notification.findFirst({ where: { id, userId: null } });
      if (!shared) throw new ApiError("Bildirishnoma topilmadi", 404, "NOT_FOUND");
      await prisma.notification.delete({ where: { id } });
      return jsonOk({ id, scope: "deleted-for-all" });
    }
    const n = await load(id, session.id);
    if (n.userId) {
      await prisma.notification.delete({ where: { id } });
      return jsonOk({ id, scope: "deleted" });
    }
    await hideFor(id, session.id);
    return jsonOk({ id, scope: "hidden" });
  } catch (e) {
    return handleError(e);
  }
}
