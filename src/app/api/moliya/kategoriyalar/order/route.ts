import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";

// Sudrab tartiblash: ids - yangi tartibda. parentId berilsa - subkategoriyalar
const Body = z.object({
  ids: z.array(z.string().min(1)).min(1).max(500),
  parentId: z.string().min(1).optional(),
});

export async function POST(req: Request) {
  try {
    await requireApiPermission("finance.write");
    const body = Body.parse(await req.json());
    const found = body.parentId
      ? await prisma.transactionSubcategory.count({ where: { id: { in: body.ids }, categoryId: body.parentId } })
      : await prisma.transactionCategory.count({ where: { id: { in: body.ids } } });
    if (found !== new Set(body.ids).size) {
      return jsonErr("Ba'zi kategoriyalar topilmadi (o'chirilgan bo'lishi mumkin) - sahifani yangilang", 404, "NOT_FOUND");
    }
    await prisma.$transaction(
      body.ids.map((id, i) =>
        body.parentId
          ? prisma.transactionSubcategory.update({ where: { id }, data: { sortOrder: i } })
          : prisma.transactionCategory.update({ where: { id }, data: { sortOrder: i } })
      )
    );
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
