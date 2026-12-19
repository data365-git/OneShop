import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { checkIngredients } from "../check";

const Patch = z.object({
  variantName: z.string().trim().min(1).optional(),
  outputQty: z.number().positive().optional(),
  outputUnit: z.enum(["DONA", "METR", "M2", "MM", "KG", "LITR"]).optional(),
  laborCost: z.number().nullable().optional(),
  isActive: z.boolean().optional(),
  note: z.string().optional(),
  ingredients: z
    .array(
      z.object({
        materialProductId: z.string().min(1),
        quantity: z.number().positive(),
        unit: z.enum(["DONA", "METR", "M2", "MM", "KG", "LITR"]),
        wastePercent: z.number().min(0).max(100).default(0),
      })
    )
    .optional(),
});

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireApiPermission("warehouse.write");
    const { id } = await params;
    const body = Patch.parse(await req.json());
    const current = await prisma.recipe.findUnique({ where: { id } });
    if (!current) return jsonErr("Retsept topilmadi", 404, "NOT_FOUND");
    if (body.ingredients) {
      if (body.ingredients.length === 0) return jsonErr("Kamida bitta xomashyo qoldiring", 422, "VALIDATION");
      const bad = await checkIngredients(current.catalogProductId, body.ingredients);
      if (bad) return jsonErr(bad, 422, "VALIDATION");
    }
    if (body.variantName && body.variantName !== current.variantName) {
      const dup = await prisma.recipe.findFirst({
        where: { catalogProductId: current.catalogProductId, variantName: body.variantName, NOT: { id } },
        select: { id: true },
      });
      if (dup) return jsonErr(`"${body.variantName}" nomli variant allaqachon bor`, 409, "DUPLICATE");
    }
    const recipe = await prisma.$transaction(async (tx) => {
      if (body.ingredients) {
        await tx.recipeIngredient.deleteMany({ where: { recipeId: id } });
      }
      return tx.recipe.update({
        where: { id },
        data: {
          variantName: body.variantName,
          outputQty: body.outputQty,
          outputUnit: body.outputUnit,
          laborCost: body.laborCost,
          isActive: body.isActive,
          note: body.note,
          ...(body.ingredients
            ? {
                ingredients: {
                  create: body.ingredients,
                },
              }
            : {}),
        },
        include: { ingredients: true },
      });
    });
    await prisma.log.create({
      data: {
        userId: session.id,
        screen: "/katalog",
        action: "UPDATE",
        description: `Retsept: ${recipe.variantName}`,
      },
    });
    return jsonOk({ recipe });
  } catch (e) {
    return handleError(e);
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireApiPermission("warehouse.write");
    const { id } = await params;
    const used = await prisma.orderItem.count({ where: { recipeId: id } });
    if (used > 0) {
      return jsonErr(
        `Bu retsept ${used} ta buyurtma qatorida tanlangan - o'chirib bo'lmaydi. Uning o'rniga "Faol emas" qiling.`,
        409,
        "IN_USE"
      );
    }
    await prisma.recipe.delete({ where: { id } });
    await prisma.log.create({
      data: {
        userId: session.id,
        screen: "/katalog",
        action: "DELETE",
        description: `Retsept o'chirildi: ${id}`,
      },
    });
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
