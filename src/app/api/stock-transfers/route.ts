import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { transferStock } from "@/lib/stock";

const Create = z.object({
  fromWarehouseId: z.string().min(1, "Qayerdan omborni tanlang"),
  toWarehouseId: z.string().min(1, "Qayerga omborni tanlang"),
  note: z.string().trim().max(300).optional(),
  items: z
    .array(
      z.object({
        catalogProductId: z.string().min(1),
        quantity: z.number().positive("Miqdor 0 dan katta bo'lsin"),
      })
    )
    .min(1, "Kamida bitta mahsulot qo'shing"),
});

function makeTransferNo() {
  const now = new Date();
  return `TR-${now.getFullYear().toString().slice(2)}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}-${Math.floor(Math.random() * 9000) + 1000}`;
}

/**
 * Ichki o'tkazma: mahsulotlar manba ombordan FIFO bo'yicha chiqadi va
 * qabul qiluvchi omborga yangi partiya bo'lib kiradi (tannarx saqlanadi) -
 * hammasi bitta tranzaksiyada. O'tkazma darhol YAKUNLANDI holatida yoziladi.
 */
export async function POST(req: Request) {
  try {
    const session = await requireApiPermission("warehouse.write");
    const body = Create.parse(await req.json());
    if (body.fromWarehouseId === body.toWarehouseId) {
      return jsonErr("Qayerdan va qayerga ombor bir xil bo'lishi mumkin emas", 422, "VALIDATION");
    }

    // Bir mahsulot ikki qatorda bo'lsa birlashtiramiz
    const merged = new Map<string, number>();
    for (const it of body.items) merged.set(it.catalogProductId, (merged.get(it.catalogProductId) ?? 0) + it.quantity);
    const ids = [...merged.keys()];

    const [from, to, products, stock] = await Promise.all([
      prisma.warehouse.findUnique({ where: { id: body.fromWarehouseId } }),
      prisma.warehouse.findUnique({ where: { id: body.toWarehouseId } }),
      prisma.catalogProduct.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, unitType: true, status: true } }),
      prisma.inventoryLot.groupBy({
        by: ["catalogProductId"],
        where: { warehouseId: body.fromWarehouseId, status: "active", catalogProductId: { in: ids } },
        _sum: { qty: true },
      }),
    ]);
    if (!from || !to) return jsonErr("Ombor topilmadi", 404, "NOT_FOUND");
    if (!to.isActive) return jsonErr(`"${to.name}" ombori yopilgan - boshqa omborni tanlang`, 409, "WAREHOUSE_CLOSED");
    if (products.length !== ids.length) return jsonErr("Mahsulotlardan biri topilmadi", 404, "NOT_FOUND");

    const have = new Map(stock.map((s) => [s.catalogProductId, s._sum.qty ?? 0]));
    const short: string[] = [];
    for (const p of products) {
      const need = merged.get(p.id) ?? 0;
      const avail = have.get(p.id) ?? 0;
      if (need > avail + 1e-9) short.push(`${p.name} (kerak ${+need.toFixed(3)}, "${from.name}" omborida ${+avail.toFixed(3)})`);
    }
    if (short.length) {
      return jsonErr(`Manba omborda yetarli emas: ${short.join("; ")}`, 409, "INSUFFICIENT_STOCK");
    }

    const transfer = await prisma.$transaction(
      async (tx) => {
        const t = await tx.stockTransfer.create({
          data: {
            transferNumber: makeTransferNo(),
            fromWarehouseId: from.id,
            toWarehouseId: to.id,
            note: body.note || null,
            status: "COMPLETED",
            completedAt: new Date(),
            createdById: session.id,
            items: {
              create: products.map((p) => ({
                catalogProductId: p.id,
                quantity: merged.get(p.id) ?? 0,
                unitType: p.unitType,
              })),
            },
          },
        });
        for (const p of products) {
          const missing = await transferStock(
            tx,
            { catalogProductId: p.id, qty: merged.get(p.id) ?? 0, name: p.name },
            from.id,
            to.id,
            session.id
          );
          if (missing > 1e-9) throw new Error(`"${p.name}" bo'yicha qoldiq yetmadi (poyga holati) - qaytadan urinib ko'ring`);
        }
        return t;
      },
      { timeout: 20000 }
    );

    await prisma.log.create({
      data: {
        userId: session.id,
        screen: "/filiallar",
        action: "CREATE",
        description: `Ichki o'tkazma: ${transfer.transferNumber} (${from.name} -> ${to.name}, ${products.length} ta mahsulot)`,
      },
    });
    return jsonOk({ transfer });
  } catch (e) {
    return handleError(e);
  }
}
