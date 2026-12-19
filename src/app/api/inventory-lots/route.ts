import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { ExtraSchema, PaymentSchema, postReceipt } from "@/lib/receipt";
import { goodsReceived } from "@/lib/bot/notify";
import { UNIT_LABEL } from "@/lib/telegram-client-order";

const Currency = z.enum(["UZS", "USD", "EUR", "RUB"]);

const Receive = z.object({
  catalogProductId: z.string().min(1, "Mahsulotni tanlang"),
  warehouseId: z.string().min(1, "Omborni tanlang"),
  qty: z.number().positive("Miqdor 0 dan katta bo'lsin"),
  cost: z.number().min(0, "Tannarx manfiy bo'lishi mumkin emas").nullish(),
  costCurrency: Currency.default("UZS"),
  price: z.number().min(0).nullish(),
  supplierId: z.string().nullish(),
  invoiceNo: z.string().trim().max(60).nullish(),
  purchaseDate: z.string().nullish(),
  /** Qo'shimcha xarajatlar (tannarxga taqsimlanadi) va kassadan to'lov */
  extras: z.array(ExtraSchema).max(10).default([]),
  payment: PaymentSchema.nullish(),
});

/** Kirim: yangi partiya + IN harakati (bitta tranzaksiyada) */
export async function POST(req: Request) {
  try {
    const session = await requireApiPermission("warehouse.write");
    const body = Receive.parse(await req.json());

    const [product, warehouse, supplier] = await Promise.all([
      prisma.catalogProduct.findUnique({ where: { id: body.catalogProductId } }),
      prisma.warehouse.findUnique({ where: { id: body.warehouseId } }),
      body.supplierId
        ? prisma.counterparty.findFirst({
            where: { id: body.supplierId, type: "SUPPLIER", deletedAt: null },
            select: { id: true },
          })
        : Promise.resolve(null),
    ]);
    if (!product) return jsonErr("Mahsulot topilmadi", 404, "NOT_FOUND");
    if (product.status !== "active") return jsonErr("Arxivdagi mahsulotga kirim qilib bo'lmaydi - avval tiklang", 409, "ARCHIVED");
    if (!warehouse) return jsonErr("Ombor topilmadi", 404, "NOT_FOUND");
    if (!warehouse.isActive) return jsonErr("Bu ombor yopilgan - boshqa omborni tanlang", 409, "WAREHOUSE_CLOSED");
    if (body.supplierId && !supplier) return jsonErr("Yetkazib beruvchi topilmadi", 404, "NOT_FOUND");

    let purchaseDate: Date | null = null;
    if (body.purchaseDate) {
      purchaseDate = new Date(body.purchaseDate);
      if (Number.isNaN(purchaseDate.getTime())) return jsonErr("Sana noto'g'ri", 422, "VALIDATION");
    }

    if (body.payment && (body.payment.amount > 0 || body.payment.extrasPaid)) await requireApiPermission("finance.write");
    const res = await prisma.$transaction(async (tx) => {
      const r = await postReceipt(
        tx,
        {
          warehouseId: warehouse.id,
          supplierId: body.supplierId || null,
          invoiceNo: body.invoiceNo || null,
          purchaseDate,
          lines: [
            {
              catalogProductId: product.id,
              qty: body.qty,
              cost: body.cost ?? null,
              costCurrency: body.costCurrency,
              price: body.price ?? null,
            },
          ],
          extras: body.extras,
          payment: body.payment ?? null,
          docLabel: `${product.name} +${body.qty}${body.invoiceNo ? `, ${body.invoiceNo}` : ""}`,
          sourceId: product.id,
        },
        session.id
      );
      const l = await tx.inventoryLot.findUniqueOrThrow({ where: { id: r.lots[0]!.id } });
      return { lot: l, warnings: r.warnings };
    });
    const lot = res.lot;
    const debtWarning = res.warnings.length ? res.warnings.join("; ") : null;

    await prisma.log.create({
      data: {
        userId: session.id,
        screen: "/omborxona",
        action: "CREATE",
        description: `Kirim: ${product.name} +${body.qty} (${warehouse.name})${body.invoiceNo ? `, hisob-faktura ${body.invoiceNo}` : ""}`,
      },
    });
    // Ta'minotchiga "qabul qilindi" (bir nechta qator bitta xabarga yig'iladi)
    goodsReceived(supplier?.id, `${product.name} - ${body.qty.toLocaleString("ru-RU")} ${UNIT_LABEL[product.unitType]}`, body.invoiceNo);
    return jsonOk({ lot, warning: debtWarning });
  } catch (e) {
    return handleError(e);
  }
}
