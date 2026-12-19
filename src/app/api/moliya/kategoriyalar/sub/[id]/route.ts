import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { logFinance } from "@/lib/finance";

type Ctx = { params: Promise<{ id: string }> };

const Patch = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  archived: z.boolean().optional(),
});

export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const session = await requireApiPermission("finance.write");
    const { id } = await params;
    const body = Patch.parse(await req.json());
    const cur = await prisma.transactionSubcategory.findUnique({ where: { id }, include: { category: { select: { isSystem: true } } } });
    if (!cur) return jsonErr("Subkategoriya topilmadi", 404, "NOT_FOUND");
    if (cur.category.isSystem) return jsonErr("Tizim kategoriyasining subkategoriyasi o'zgarmaydi", 409, "SYSTEM");
    if (body.name && body.name.toLowerCase() !== cur.name.toLowerCase()) {
      const dup = await prisma.transactionSubcategory.findFirst({
        where: { categoryId: cur.categoryId, id: { not: id }, name: { equals: body.name, mode: "insensitive" } },
        select: { id: true },
      });
      if (dup) return jsonErr(`"${body.name}" subkategoriyasi allaqachon bor`, 409, "TAKEN");
    }
    const sub = await prisma.transactionSubcategory.update({
      where: { id },
      data: {
        name: body.name,
        archivedAt: body.archived === undefined ? undefined : body.archived ? new Date() : null,
      },
    });
    await logFinance(session.id, "UPDATE", `Subkategoriya o'zgartirildi: ${sub.name}`);
    return jsonOk({ subcategory: sub });
  } catch (e) {
    return handleError(e);
  }
}

// Subkategoriya o'chsa, operatsiyalar asosiy kategoriyada qoladi
export async function DELETE(_req: Request, { params }: Ctx) {
  try {
    const session = await requireApiPermission("finance.write");
    const { id } = await params;
    const sub = await prisma.transactionSubcategory.findUnique({ where: { id } });
    if (!sub) return jsonErr("Subkategoriya topilmadi", 404);
    await prisma.$transaction([
      prisma.payment.updateMany({ where: { subcategoryId: id }, data: { subcategoryId: null } }),
      prisma.transactionSubcategory.delete({ where: { id } }),
    ]);
    await logFinance(session.id, "DELETE", `Subkategoriya o'chirildi: ${sub.name}`);
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
