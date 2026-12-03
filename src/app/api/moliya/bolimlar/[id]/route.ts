import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { logFinance } from "@/lib/finance";

type Ctx = { params: Promise<{ id: string }> };

const Patch = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  description: z.string().trim().max(300).nullable().optional(),
  color: z.string().trim().max(30).nullable().optional(),
  isActive: z.boolean().optional(),
});

// Nom o'zgarsa - shu nomdagi operatsiyalar ham bir tranzaksiyada yangilanadi
export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const session = await requireApiPermission("finance.write");
    const { id } = await params;
    const body = Patch.parse(await req.json());
    const dep = await prisma.financeDepartment.findUnique({ where: { id } });
    if (!dep) return jsonErr("Bo'lim topilmadi", 404);
    if (body.name && body.name !== dep.name) {
      const taken = await prisma.financeDepartment.findUnique({ where: { name: body.name } });
      if (taken) return jsonErr(`"${body.name}" bo'limi allaqachon bor`, 409, "TAKEN");
    }
    const updated = await prisma.$transaction(async (tx) => {
      if (body.name && body.name !== dep.name) {
        await tx.payment.updateMany({ where: { department: dep.name }, data: { department: body.name } });
        await tx.recurringPayment.updateMany({ where: { department: dep.name }, data: { department: body.name } });
      }
      return tx.financeDepartment.update({
        where: { id },
        data: {
          name: body.name,
          description: body.description === undefined ? undefined : body.description || null,
          color: body.color === undefined ? undefined : body.color || null,
          isActive: body.isActive,
        },
      });
    });
    await logFinance(session.id, "UPDATE", `Bo'lim o'zgartirildi: ${updated.name}`);
    return jsonOk({ department: updated });
  } catch (e) {
    return handleError(e);
  }
}

// Ishlatilgan bo'lim o'chmaydi - faqat arxivlanadi (hisobotlarda qoladi)
export async function DELETE(_req: Request, { params }: Ctx) {
  try {
    const session = await requireApiPermission("finance.write");
    const { id } = await params;
    const dep = await prisma.financeDepartment.findUnique({ where: { id } });
    if (!dep) return jsonErr("Bo'lim topilmadi", 404);
    const used = await prisma.payment.count({ where: { department: dep.name, purgedAt: null } });
    if (used > 0) {
      return jsonErr(`Bu bo'limda ${used} ta operatsiya bor - faqat arxivlash mumkin`, 409, "IN_USE", { count: used });
    }
    await prisma.financeDepartment.delete({ where: { id } });
    await logFinance(session.id, "DELETE", `Bo'lim o'chirildi: ${dep.name}`);
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
