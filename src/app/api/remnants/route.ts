import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";

const Create = z.object({
  catalogProductId: z.string().min(1, "Mahsulotni tanlang"),
  widthMm: z.number().positive("Eni 0 dan katta bo'lsin"),
  lengthMm: z.number().positive("Uzunligi 0 dan katta bo'lsin"),
  sourceRollId: z.string().nullish(),
});

/** Qoldiq bo'laklar ro'yxati: ?productId=&status=available|used */
export async function GET(req: Request) {
  try {
    await requireApiPermission("warehouse.read");
    const url = new URL(req.url);
    const productId = url.searchParams.get("productId");
    const status = url.searchParams.get("status");
    const remnants = await prisma.remnant.findMany({
      where: {
        ...(productId ? { catalogProductId: productId } : {}),
        ...(status === "available" || status === "used" ? { status } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 500,
    });
    return jsonOk({ remnants });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  try {
    const session = await requireApiPermission("warehouse.write");
    const body = Create.parse(await req.json());
    const product = await prisma.catalogProduct.findUnique({
      where: { id: body.catalogProductId },
      select: { id: true, name: true },
    });
    if (!product) return jsonErr("Mahsulot topilmadi", 404, "NOT_FOUND");
    if (body.sourceRollId) {
      const roll = await prisma.inventoryRoll.findUnique({ where: { id: body.sourceRollId }, select: { catalogProductId: true } });
      if (!roll || roll.catalogProductId !== product.id) return jsonErr("Rulon topilmadi yoki boshqa mahsulotniki", 404, "NOT_FOUND");
    }
    const remnant = await prisma.remnant.create({
      data: {
        catalogProductId: product.id,
        sourceRollId: body.sourceRollId || null,
        widthMm: body.widthMm,
        lengthMm: body.lengthMm,
        areaM2: (body.widthMm * body.lengthMm) / 1e6,
        status: "available",
      },
    });
    await prisma.log.create({
      data: {
        userId: session.id,
        screen: "/katalog",
        action: "CREATE",
        description: `Qoldiq bo'lak qo'shildi: ${product.name} ${body.widthMm} x ${body.lengthMm} mm`,
      },
    });
    return jsonOk({ remnant }, { status: 201 });
  } catch (e) {
    return handleError(e);
  }
}
