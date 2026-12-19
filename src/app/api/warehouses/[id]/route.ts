import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";

const Patch = z.object({
  name: z.string().trim().min(1, "Nom kiriting").optional(),
  address: z.string().nullable().optional(),
  isActive: z.boolean().optional(),
});

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireApiPermission("warehouse.write");
    const { id } = await params;
    const body = Patch.parse(await req.json());
    const current = await prisma.warehouse.findUnique({ where: { id } });
    if (!current) return jsonErr("Ombor topilmadi", 404, "NOT_FOUND");

    if (body.name && body.name.toLowerCase() !== current.name.toLowerCase()) {
      const dup = await prisma.warehouse.findFirst({
        where: { name: { equals: body.name, mode: "insensitive" }, NOT: { id } },
        select: { id: true },
      });
      if (dup) return jsonErr("Bu nomli ombor allaqachon bor", 409, "DUPLICATE");
    }

    // Faolsizlantirish: omborda qoldiq bo'lsa bloklanadi (qoldiq ko'rinmay qolmasin)
    if (body.isActive === false && current.isActive) {
      const agg = await prisma.inventoryLot.aggregate({
        where: { warehouseId: id, status: "active", qty: { gt: 0 } },
        _sum: { qty: true },
        _count: true,
      });
      if ((agg._count ?? 0) > 0) {
        return jsonErr(
          `"${current.name}" omborida ${agg._count} ta partiyada ${+(agg._sum.qty ?? 0).toFixed(2)} qoldiq bor. Avval qoldiqni boshqa omborga ko'chiring (Filiallar -> Yangi o'tkazma), keyin yoping.`,
          409,
          "HAS_STOCK"
        );
      }
    }

    const wh = await prisma.warehouse.update({
      where: { id },
      data: {
        ...body,
        address: body.address === undefined ? undefined : body.address?.trim() || null,
      },
    });
    await prisma.log.create({
      data: {
        userId: session.id,
        screen: "/sozlamalar",
        action: "UPDATE",
        description: `Ombor: ${wh.name}`,
      },
    });
    return jsonOk({ warehouse: wh });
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
    const wh = await prisma.warehouse.findUnique({ where: { id }, select: { name: true } });
    if (!wh) return jsonErr("Ombor topilmadi", 404, "NOT_FOUND");

    const [lots, movements, rolls, transfers, products] = await Promise.all([
      prisma.inventoryLot.count({ where: { warehouseId: id } }),
      prisma.stockMovement.count({ where: { warehouseId: id } }),
      prisma.inventoryRoll.count({ where: { warehouseId: id } }),
      prisma.stockTransfer.count({ where: { OR: [{ fromWarehouseId: id }, { toWarehouseId: id }] } }),
      prisma.catalogProduct.count({ where: { warehouseId: id } }),
    ]);
    const parts: string[] = [];
    if (lots) parts.push(`${lots} ta partiya`);
    if (movements) parts.push(`${movements} ta ombor harakati`);
    if (rolls) parts.push(`${rolls} ta rulon`);
    if (transfers) parts.push(`${transfers} ta o'tkazma`);
    if (products) parts.push(`${products} ta mahsulot (asosiy ombor sifatida)`);
    if (parts.length) {
      return jsonErr(
        `"${wh.name}" omborini o'chirib bo'lmaydi: ${parts.join(", ")} bog'langan. Uning o'rniga omborni yoping (Faol belgisini olib tashlang) - tarix saqlanadi.`,
        409,
        "IN_USE"
      );
    }

    await prisma.warehouse.delete({ where: { id } });
    await prisma.log.create({
      data: {
        userId: session.id,
        screen: "/sozlamalar",
        action: "DELETE",
        description: `Ombor o'chirildi: ${wh.name}`,
      },
    });
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
