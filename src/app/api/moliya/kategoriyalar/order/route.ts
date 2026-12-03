import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonOk, requireApiPermission } from "@/lib/api";

// Sudrab tartiblash: ids - yangi tartibda. parentId berilsa - subkategoriyalar
const Body = z.object({
  ids: z.array(z.string().min(1)).min(1).max(500),
  parentId: z.string().min(1).optional(),
});

export async function POST(req: Request) {
  try {
    await requireApiPermission("finance.write");
    const body = Body.parse(await req.json());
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
