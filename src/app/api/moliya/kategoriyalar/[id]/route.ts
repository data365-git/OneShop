import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { logFinance } from "@/lib/finance";

type Ctx = { params: Promise<{ id: string }> };

const Patch = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  color: z.string().trim().max(30).nullable().optional(),
  icon: z.string().trim().max(8).nullable().optional(),
  archived: z.boolean().optional(),
});

export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const session = await requireApiPermission("finance.write");
    const { id } = await params;
    const body = Patch.parse(await req.json());
    const cat = await prisma.transactionCategory.findUnique({ where: { id } });
    if (!cat) return jsonErr("Kategoriya topilmadi", 404);
    if (cat.isSystem && (body.name !== undefined || body.archived !== undefined)) {
      return jsonErr("Tizim kategoriyasining nomi va holati o'zgarmaydi", 409, "SYSTEM");
    }
    if (body.name && body.name !== cat.name) {
      const taken = await prisma.transactionCategory.findUnique({ where: { name: body.name } });
      if (taken) return jsonErr(`"${body.name}" kategoriyasi allaqachon bor`, 409, "TAKEN");
    }
    const updated = await prisma.transactionCategory.update({
      where: { id },
      data: {
        name: body.name,
        color: body.color === undefined ? undefined : body.color || null,
        icon: body.icon === undefined ? undefined : body.icon || null,
        archivedAt: body.archived === undefined ? undefined : body.archived ? new Date() : null,
      },
    });
    await logFinance(session.id, "UPDATE", `Kategoriya o'zgartirildi: ${updated.name}`);
    return jsonOk({ category: updated });
  } catch (e) {
    return handleError(e);
  }
}

// O'chirish: ishlatilmagan - darhol; ishlatilgan - `?reassignTo=` (shu turdagi
// boshqa kategoriya) bilan yoki arxivlash. Tizim kategoriyasi o'chmaydi.
export async function DELETE(req: Request, { params }: Ctx) {
  try {
    const session = await requireApiPermission("finance.write");
    const { id } = await params;
    const reassignTo = new URL(req.url).searchParams.get("reassignTo");
    const cat = await prisma.transactionCategory.findUnique({ where: { id } });
    if (!cat) return jsonErr("Kategoriya topilmadi", 404);
    if (cat.isSystem) return jsonErr("Bu tizim kategoriyasi - o'chirilmaydi", 409, "SYSTEM");
    const used =
      (await prisma.payment.count({ where: { categoryId: id } })) +
      (await prisma.recurringPayment.count({ where: { categoryId: id } }));
    if (used > 0 && !reassignTo) {
      return jsonErr(
        `Bu kategoriyada ${used} ta yozuv bor. Arxivlang yoki yozuvlarini boshqa kategoriyaga ko'chirib o'chiring.`,
        409,
        "IN_USE",
        { count: used }
      );
    }
    if (reassignTo) {
      const target = await prisma.transactionCategory.findUnique({ where: { id: reassignTo } });
      if (!target || target.id === id || target.type !== cat.type) {
        return jsonErr("Shu turdagi boshqa kategoriyani tanlang", 422);
      }
    }
    await prisma.$transaction(async (tx) => {
      if (reassignTo) {
        await tx.payment.updateMany({ where: { categoryId: id }, data: { categoryId: reassignTo, subcategoryId: null } });
        await tx.recurringPayment.updateMany({ where: { categoryId: id }, data: { categoryId: reassignTo } });
      }
      await tx.payment.updateMany({ where: { categoryId: id }, data: { subcategoryId: null } });
      await tx.transactionCategory.delete({ where: { id } });
    });
    await logFinance(session.id, "DELETE", `Kategoriya o'chirildi: ${cat.name}`);
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
