import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiSession } from "@/lib/api";
import { hasPermission } from "@/lib/auth";

const Patch = z.object({
  name: z.string().trim().min(1, "Nom kiriting").optional(),
  sortOrder: z.number().optional(),
  parentId: z.string().nullable().optional(),
});

async function requireWriter() {
  const session = await requireApiSession();
  if (!hasPermission(session, "settings.write") && !hasPermission(session, "warehouse.write")) {
    throw new Error("FORBIDDEN");
  }
  return session;
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireWriter();
    const { id } = await params;
    const body = Patch.parse(await req.json());
    const current = await prisma.productCategory.findUnique({ where: { id } });
    if (!current) return jsonErr("Kategoriya topilmadi", 404, "NOT_FOUND");

    if (body.parentId !== undefined && body.parentId) {
      // O'zini yoki o'z avlodini ota qilib bo'lmaydi
      let cur: string | null = body.parentId;
      for (let i = 0; cur && i < 20; i++) {
        if (cur === id) return jsonErr("Kategoriyani o'zining ichiga joylab bo'lmaydi", 422, "VALIDATION");
        const p: { parentId: string | null } | null = await prisma.productCategory.findUnique({
          where: { id: cur },
          select: { parentId: true },
        });
        cur = p?.parentId ?? null;
      }
    }
    if (body.name && body.name.toLowerCase() !== current.name.toLowerCase()) {
      const dup = await prisma.productCategory.findFirst({
        where: {
          name: { equals: body.name, mode: "insensitive" },
          parentId: body.parentId === undefined ? current.parentId : body.parentId,
          NOT: { id },
        },
        select: { id: true },
      });
      if (dup) return jsonErr("Bu nomli kategoriya allaqachon bor", 409, "DUPLICATE");
    }

    const cat = await prisma.productCategory.update({ where: { id }, data: body });
    await prisma.log.create({
      data: {
        userId: session.id,
        screen: "/sozlamalar",
        action: "UPDATE",
        description: `Kategoriya: ${cat.name}`,
      },
    });
    return jsonOk({ category: cat });
  } catch (e) {
    return handleError(e);
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireWriter();
    const { id } = await params;
    const cat = await prisma.productCategory.findUnique({ where: { id }, select: { name: true } });
    if (!cat) return jsonErr("Kategoriya topilmadi", 404, "NOT_FOUND");
    const [usedCount, children] = await Promise.all([
      prisma.catalogProduct.count({ where: { categoryId: id } }),
      prisma.productCategory.count({ where: { parentId: id } }),
    ]);
    if (usedCount > 0 || children > 0) {
      const parts = [];
      if (usedCount) parts.push(`${usedCount} ta mahsulot`);
      if (children) parts.push(`${children} ta ichki kategoriya`);
      return jsonErr(
        `"${cat.name}" kategoriyasida ${parts.join(" va ")} bor. Avval ularni boshqa kategoriyaga ko'chiring.`,
        409,
        "IN_USE"
      );
    }
    await prisma.productCategory.delete({ where: { id } });
    await prisma.log.create({
      data: {
        userId: session.id,
        screen: "/sozlamalar",
        action: "DELETE",
        description: `Kategoriya o'chirildi: ${cat.name}`,
      },
    });
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
