import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { accountPatchBody, assertOwnerGuard, updateAccount } from "@/lib/staff";

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireApiPermission("settings.write");
    const { id } = await params;
    const body = accountPatchBody.parse(await req.json());
    return jsonOk({ user: await updateAccount(id, body, session) });
  } catch (e) {
    return handleError(e);
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireApiPermission("settings.write");
    const { id } = await params;
    if (id === session.id) {
      return jsonErr("O'zingizni o'chira olmaysiz", 422);
    }
    const user = await prisma.user.findUnique({ where: { id } });
    if (!user) return jsonErr("Foydalanuvchi topilmadi", 404);
    assertOwnerGuard(session, user.role);

    try {
      await prisma.user.delete({ where: { id } });
    } catch {
      // Bu foydalanuvchi buyurtma/to'lov/log kabi yozuvlarga bog'langan —
      // hard delete FK cheklovi tufayli rad etiladi. Bunday holatda
      // "Bloklangan" (isActive=false) qilish tavsiya etiladi.
      return jsonErr(
        "Bu foydalanuvchi bilan bog'liq yozuvlar bor (buyurtmalar, to'lovlar va h.k.) — o'chirib bo'lmaydi. Buning o'rniga uni \"Bloklangan\" holatiga o'tkazing.",
        409
      );
    }

    await prisma.log.create({
      data: {
        userId: session.id,
        screen: "/sozlamalar",
        action: "DELETE",
        description: `Foydalanuvchi o'chirildi: ${user.username}`,
      },
    });
    return jsonOk({ success: true });
  } catch (e) {
    return handleError(e);
  }
}
