import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { checkIngredients } from "./check";

const Unit = z.enum(["DONA", "METR", "M2", "MM", "KG", "LITR"]);

const Create = z.object({
  catalogProductId: z.string().min(1),
  variantName: z.string().trim().min(1).default("Standart"),
  outputQty: z.number().positive().default(1),
  outputUnit: Unit.default("DONA"),
  laborCost: z.number().min(0).nullable().optional(),
  note: z.string().optional(),
  isActive: z.boolean().default(true),
  ingredients: z
    .array(
      z.object({
        materialProductId: z.string().min(1),
        quantity: z.number().positive(),
        unit: Unit,
        wastePercent: z.number().min(0).max(100).default(0),
      })
    )
    .min(1, "Kamida bitta xomashyo qo'shing"),
});

export async function POST(req: Request) {
  try {
    const session = await requireApiPermission("warehouse.write");
    const body = Create.parse(await req.json());

    const product = await prisma.catalogProduct.findUnique({
      where: { id: body.catalogProductId },
      select: { id: true },
    });
    if (!product) return jsonErr("Mahsulot topilmadi", 404, "NOT_FOUND");
    const bad = await checkIngredients(body.catalogProductId, body.ingredients);
    if (bad) return jsonErr(bad, 422, "VALIDATION");

    const dup = await prisma.recipe.findUnique({
      where: {
        catalogProductId_variantName: {
          catalogProductId: body.catalogProductId,
          variantName: body.variantName,
        },
      },
      select: { id: true },
    });
    if (dup) return jsonErr(`"${body.variantName}" nomli variant allaqachon bor`, 409, "DUPLICATE");

    const recipe = await prisma.recipe.create({
      data: {
        catalogProductId: body.catalogProductId,
        variantName: body.variantName,
        outputQty: body.outputQty,
        outputUnit: body.outputUnit,
        laborCost: body.laborCost ?? null,
        note: body.note,
        isActive: body.isActive,
        ingredients: {
          create: body.ingredients,
        },
      },
      include: { ingredients: true },
    });
    await prisma.log.create({
      data: {
        userId: session.id,
        screen: "/katalog",
        action: "CREATE",
        description: `Retsept: ${recipe.variantName}`,
      },
    });
    return jsonOk({ recipe });
  } catch (e) {
    return handleError(e);
  }
}
