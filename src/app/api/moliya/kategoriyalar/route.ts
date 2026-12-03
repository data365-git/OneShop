import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { logFinance } from "@/lib/finance";

// Kirim / chiqim kategoriyalari: ikki daraja (asosiy va subkategoriya),
// rang, emoji, tartib, arxiv. Tizim kategoriyalari o'chirilmaydi.

export async function GET() {
  try {
    await requireApiPermission("finance.read");
    const [categories, usage, subUsage] = await Promise.all([
      prisma.transactionCategory.findMany({
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        include: { subcategories: { orderBy: [{ sortOrder: "asc" }, { name: "asc" }] } },
      }),
      prisma.payment.groupBy({ by: ["categoryId"], where: { purgedAt: null }, _count: true }),
      prisma.payment.groupBy({ by: ["subcategoryId"], where: { purgedAt: null }, _count: true }),
    ]);
    const count = new Map(usage.map((u) => [u.categoryId, u._count]));
    const subCount = new Map(subUsage.map((u) => [u.subcategoryId, u._count]));
    return jsonOk({
      categories: categories.map((c) => ({
        ...c,
        usage: count.get(c.id) ?? 0,
        subcategories: c.subcategories.map((s) => ({ ...s, usage: subCount.get(s.id) ?? 0 })),
      })),
    });
  } catch (e) {
    return handleError(e);
  }
}

const Body = z.object({
  name: z.string().trim().min(1).max(80),
  type: z.enum(["income", "expense"]).optional(),
  /** Berilsa - shu kategoriyaning subkategoriyasi bo'ladi (turi otasidan) */
  parentId: z.string().min(1).optional(),
  color: z.string().trim().max(30).nullable().optional(),
  icon: z.string().trim().max(8).nullable().optional(),
});

export async function POST(req: Request) {
  try {
    const session = await requireApiPermission("finance.write");
    const body = Body.parse(await req.json());
    if (body.parentId) {
      const parent = await prisma.transactionCategory.findUnique({
        where: { id: body.parentId },
        include: { subcategories: true },
      });
      if (!parent) return jsonErr("Asosiy kategoriya topilmadi", 404);
      if (parent.isSystem) return jsonErr("Tizim kategoriyasiga subkategoriya qo'shilmaydi", 409);
      if (parent.subcategories.some((s) => s.name.toLowerCase() === body.name.toLowerCase())) {
        return jsonErr(`"${body.name}" subkategoriyasi allaqachon bor`, 409, "TAKEN");
      }
      const sub = await prisma.transactionSubcategory.create({
        data: {
          categoryId: parent.id,
          name: body.name,
          sortOrder: parent.subcategories.length,
        },
      });
      await logFinance(session.id, "CREATE", `Subkategoriya: ${parent.name} / ${sub.name}`);
      return jsonOk({ subcategory: sub });
    }
    if (!body.type) return jsonErr("Turini tanlang (kirim yoki chiqim)", 422);
    const exists = await prisma.transactionCategory.findUnique({ where: { name: body.name } });
    if (exists) return jsonErr(`"${body.name}" kategoriyasi allaqachon bor`, 409, "TAKEN");
    const max = await prisma.transactionCategory.aggregate({ _max: { sortOrder: true } });
    const category = await prisma.transactionCategory.create({
      data: {
        name: body.name,
        type: body.type,
        color: body.color || null,
        icon: body.icon || null,
        sortOrder: (max._max.sortOrder ?? 0) + 1,
      },
    });
    await logFinance(session.id, "CREATE", `Kategoriya: ${category.name}`);
    return jsonOk({ category });
  } catch (e) {
    return handleError(e);
  }
}
