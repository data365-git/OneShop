import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { requirePriceEdit } from "@/lib/product-prices";

const Patch = z.object({
  name: z.string().trim().min(1, "Nomini yozing").max(40, "Nomi 40 belgidan oshmasin").optional(),
  isActive: z.boolean().optional(),
});

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiPermission("catalog.read");
    requirePriceEdit(session);
    const { id } = await params;
    const body = Patch.parse(await req.json());
    const t = await prisma.priceType.findUnique({ where: { id } });
    if (!t) return jsonErr("Narx turi topilmadi", 404, "NOT_FOUND");
    // Dona va Minimal eski basePrice/minPrice bilan bog'liq - o'chirib bo'lmaydi
    if (body.isActive === false && t.isSystem) {
      return jsonErr(`"${t.name}" asosiy narx turi - o'chirib bo'lmaydi (faqat nomini o'zgartirish mumkin)`, 409, "SYSTEM_TYPE");
    }
    if (body.name && body.name !== t.name) {
      const dup = await prisma.priceType.findFirst({
        where: { id: { not: id }, name: { equals: body.name, mode: "insensitive" } },
      });
      if (dup) return jsonErr(`"${body.name}" narx turi allaqachon bor`, 409, "DUPLICATE");
    }
    const type = await prisma.priceType.update({ where: { id }, data: body });
    await prisma.log.create({
      data: {
        userId: session.id,
        screen: "/katalog",
        action: "UPDATE",
        description: `Narx turi: ${t.name}${body.name ? ` -> ${body.name}` : ""}${body.isActive === false ? " (o'chirildi)" : body.isActive ? " (tiklandi)" : ""}`,
      },
    });
    return jsonOk({ type });
  } catch (e) {
    return handleError(e);
  }
}
