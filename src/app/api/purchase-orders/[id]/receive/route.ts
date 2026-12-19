import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonOk, requireApiPermission } from "@/lib/api";
import { receivePurchaseOrder } from "@/lib/purchase-orders";
import { ExtraSchema, PaymentSchema } from "@/lib/receipt";
import { goodsReceived } from "@/lib/bot/notify";
import { UNIT_LABEL } from "@/lib/telegram-client-order";

const Body = z.object({
  lines: z
    .array(
      z.object({
        itemId: z.string().min(1),
        qty: z.number().positive("Miqdor 0 dan katta bo'lsin"),
        cost: z.number().min(0, "Tannarx manfiy bo'lishi mumkin emas").nullish(),
      })
    )
    .min(1, "Kamida bitta qator kiriting"),
  invoiceNo: z.string().trim().max(60).nullish(),
  warehouseId: z.string().nullish(),
  extras: z.array(ExtraSchema).max(10).default([]),
  payment: PaymentSchema.nullish(),
});

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiPermission("warehouse.write");
    const { id } = await params;
    const body = Body.parse(await req.json());
    if (body.payment && (body.payment.amount > 0 || body.payment.extrasPaid)) await requireApiPermission("finance.write");
    const res = await prisma.$transaction((tx) => receivePurchaseOrder(tx, id, body, session.id));

    await prisma.log.create({
      data: {
        userId: session.id,
        screen: "/omborxona/zakazlar",
        action: "CREATE",
        description: `Zakaz ${res.order.orderNumber} bo'yicha kirim: ${body.lines.length} qator${body.invoiceNo ? `, hisob-faktura ${body.invoiceNo}` : ""}`,
      },
    });
    const text = body.lines
      .map((l) => {
        const it = res.items.find((i) => i.id === l.itemId)!;
        return `${it.catalogProduct.name} - ${l.qty.toLocaleString("ru-RU")} ${UNIT_LABEL[it.catalogProduct.unitType]}`;
      })
      .join(", ");
    goodsReceived(res.supplierId ?? undefined, text, body.invoiceNo);
    return jsonOk({ order: res.order, lots: res.lots, warning: res.warnings.length ? res.warnings.join("; ") : null });
  } catch (e) {
    return handleError(e);
  }
}
