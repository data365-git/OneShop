import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiSession } from "@/lib/api";
import { hasPermission } from "@/lib/auth";

const Create = z.object({
  name: z.string().trim().min(1, "Nom kiriting"),
  sortOrder: z.number().default(0),
  parentId: z.string().nullable().optional(),
});

// Kategoriyani ombor mudiri ham (warehouse.write) yarata oladi - mahsulot
// qo'shayotib kerak bo'lib qolsa Sozlamalarga o'tib yurmasin.
export async function POST(req: Request) {
  try {
    const session = await requireApiSession();
    if (!hasPermission(session, "settings.write") && !hasPermission(session, "warehouse.write")) {
      throw new Error("FORBIDDEN");
    }
    const body = Create.parse(await req.json());
    const dup = await prisma.productCategory.findFirst({
      where: { name: { equals: body.name, mode: "insensitive" }, parentId: body.parentId ?? null },
      select: { id: true },
    });
    if (dup) return jsonErr("Bu nomli kategoriya allaqachon bor", 409, "DUPLICATE");
    const cat = await prisma.productCategory.create({
      data: { name: body.name, sortOrder: body.sortOrder, parentId: body.parentId ?? null },
    });
    await prisma.log.create({
      data: {
        userId: session.id,
        screen: "/sozlamalar",
        action: "CREATE",
        description: `Kategoriya yaratildi: ${cat.name}`,
      },
    });
    return jsonOk({ category: cat });
  } catch (e) {
    return handleError(e);
  }
}
