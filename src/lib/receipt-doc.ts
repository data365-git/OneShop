// Kirim hujjatini (qoralamadan yoki to'g'ridan-to'g'ri) tasdiqlash.
import { prisma } from "@/lib/prisma";
import { ApiError } from "@/lib/api";
import { postReceipt } from "@/lib/receipt";
import type { ReceiptPostInput } from "@/lib/receipt-schema";
import { generateOrderNumber } from "@/lib/utils";
import { goodsReceived } from "@/lib/bot/notify";
import { UNIT_LABEL } from "@/lib/telegram-client-order";

/** `draftId` berilsa - shu qoralama POSTED bo'ladi (ikki marta bosishdan himoya: holat tranzaksiyada qulflanadi) */
export async function postStoredReceipt(data: ReceiptPostInput, userId: string, draftId: string | null) {
  const [warehouse, supplier] = await Promise.all([
    prisma.warehouse.findUnique({ where: { id: data.warehouseId } }),
    data.supplierId
      ? prisma.counterparty.findFirst({ where: { id: data.supplierId, type: "SUPPLIER", deletedAt: null }, select: { id: true } })
      : Promise.resolve(null),
  ]);
  if (!warehouse) throw new ApiError("Ombor topilmadi", 404, "NOT_FOUND");
  if (!warehouse.isActive) throw new ApiError("Bu ombor yopilgan - boshqa omborni tanlang", 409, "WAREHOUSE_CLOSED");
  if (data.supplierId && !supplier) throw new ApiError("Yetkazib beruvchi topilmadi", 404, "NOT_FOUND");
  let purchaseDate: Date | null = null;
  if (data.purchaseDate) {
    purchaseDate = new Date(data.purchaseDate);
    if (Number.isNaN(purchaseDate.getTime())) throw new ApiError("Sana noto'g'ri", 422, "VALIDATION");
  }

  const number = generateOrderNumber("KR");
  const result = await prisma.$transaction(async (tx) => {
    let docNumber = number;
    if (draftId) {
      const locked = await tx.stockReceipt.updateMany({
        where: { id: draftId, status: "DRAFT" },
        data: { status: "POSTED", postedAt: new Date() },
      });
      if (locked.count === 0) throw new ApiError("Bu qoralama allaqachon kirim qilingan yoki o'chirilgan", 409, "INVALID_STATE");
      docNumber = (await tx.stockReceipt.findUniqueOrThrow({ where: { id: draftId }, select: { number: true } })).number;
    }
    const r = await postReceipt(
      tx,
      {
        warehouseId: warehouse.id,
        supplierId: data.supplierId || null,
        invoiceNo: data.invoiceNo || null,
        purchaseDate,
        lines: data.lines.map((l) => ({
          catalogProductId: l.catalogProductId,
          qty: l.qty,
          cost: l.cost ?? null,
          costCurrency: l.costCurrency,
          price: l.price ?? null,
        })),
        extras: data.extras,
        payment: data.payment ?? null,
        docLabel: `${docNumber}${data.invoiceNo ? `, ${data.invoiceNo}` : ""}`,
        sourceId: draftId ?? docNumber,
      },
      userId
    );
    return { ...r, docNumber };
  });

  const products = await prisma.catalogProduct.findMany({
    where: { id: { in: data.lines.map((l) => l.catalogProductId) } },
    select: { id: true, name: true, unitType: true },
  });
  await prisma.log.create({
    data: {
      userId,
      screen: "/omborxona",
      action: "CREATE",
      description: `Kirim ${result.docNumber}: ${data.lines.length} qator (${warehouse.name})${data.extras.length ? `, xarajat ${data.extras.length} ta` : ""}${data.payment?.amount ? `, to'langan ${data.payment.amount}` : ""}`,
    },
  });
  const text = data.lines
    .map((l) => {
      const p = products.find((x) => x.id === l.catalogProductId);
      return p ? `${p.name} - ${l.qty.toLocaleString("ru-RU")} ${UNIT_LABEL[p.unitType]}` : "";
    })
    .filter(Boolean)
    .join(", ");
  goodsReceived(supplier?.id, text, data.invoiceNo);
  return { number: result.docNumber, lots: result.lots, warning: result.warnings.length ? result.warnings.join("; ") : null };
}
