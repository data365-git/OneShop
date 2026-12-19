import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";

const Patch = z.object({
  widthMm: z.number().positive("Eni 0 dan katta bo'lsin").optional(),
  lengthMm: z.number().positive("Uzunligi 0 dan katta bo'lsin").optional(),
  /** "used" - ishlatildi (buyurtma ixtiyoriy), "available" - qaytarish */
  status: z.enum(["available", "used"]).optional(),
  usedInOrderId: z.string().nullish(),
  /** Buyurtma raqami bo'yicha (ID o'rniga) */
  usedInOrderNumber: z.string().trim().max(60).nullish(),
});

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiPermission("warehouse.write");
    const { id } = await params;
    const body = Patch.parse(await req.json());
    const remnant = await prisma.remnant.findUnique({
      where: { id },
      include: { catalogProduct: { select: { name: true } } },
    });
    if (!remnant) return jsonErr("Qoldiq bo'lak topilmadi", 404, "NOT_FOUND");

    const resizing = body.widthMm !== undefined || body.lengthMm !== undefined;
    if (resizing && remnant.status === "used" && body.status !== "available") {
      return jsonErr("Ishlatilgan bo'lak o'lchamini o'zgartirib bo'lmaydi - avval \"Qaytarish\" qiling", 409, "IN_USE");
    }

    let orderId: string | null = null;
    if (body.status === "used") {
      if (body.usedInOrderId) {
        const o = await prisma.order.findUnique({ where: { id: body.usedInOrderId }, select: { id: true } });
        if (!o) return jsonErr("Buyurtma topilmadi", 404, "NOT_FOUND");
        orderId = o.id;
      } else if (body.usedInOrderNumber) {
        const o = await prisma.order.findUnique({ where: { orderNumber: body.usedInOrderNumber }, select: { id: true } });
        if (!o) return jsonErr(`Buyurtma topilmadi: ${body.usedInOrderNumber}`, 404, "NOT_FOUND");
        orderId = o.id;
      }
    }

    const width = body.widthMm ?? remnant.widthMm;
    const length = body.lengthMm ?? remnant.lengthMm;
    const status = body.status ?? remnant.status;
    const updated = await prisma.remnant.update({
      where: { id },
      data: {
        widthMm: width,
        lengthMm: length,
        areaM2: (width * length) / 1e6,
        status,
        usedInOrderId: status === "used" ? (body.status === "used" ? orderId : remnant.usedInOrderId) : null,
      },
    });
    await prisma.log.create({
      data: {
        userId: session.id,
        screen: "/katalog",
        action: "UPDATE",
        description:
          body.status === "used"
            ? `Qoldiq bo'lak ishlatildi: ${remnant.catalogProduct.name} ${width} x ${length} mm`
            : body.status === "available"
              ? `Qoldiq bo'lak qaytarildi: ${remnant.catalogProduct.name} ${width} x ${length} mm`
              : `Qoldiq bo'lak tahrirlandi: ${remnant.catalogProduct.name} ${width} x ${length} mm`,
      },
    });
    return jsonOk({ remnant: updated });
  } catch (e) {
    return handleError(e);
  }
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiPermission("warehouse.write");
    const { id } = await params;
    const remnant = await prisma.remnant.findUnique({
      where: { id },
      include: { catalogProduct: { select: { name: true } } },
    });
    if (!remnant) return jsonErr("Qoldiq bo'lak topilmadi", 404, "NOT_FOUND");
    if (remnant.status !== "available") {
      return jsonErr("Ishlatilgan bo'lakni o'chirib bo'lmaydi - avval \"Qaytarish\" qiling", 409, "IN_USE");
    }
    await prisma.remnant.delete({ where: { id } });
    await prisma.log.create({
      data: {
        userId: session.id,
        screen: "/katalog",
        action: "DELETE",
        description: `Qoldiq bo'lak o'chirildi: ${remnant.catalogProduct.name} ${remnant.widthMm} x ${remnant.lengthMm} mm`,
      },
    });
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
