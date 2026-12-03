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
