import type { Prisma } from "@prisma/client";
import { ApiError } from "@/lib/api";
import { receiveLot, STOCK_REASON } from "@/lib/stock";
import { allocateForReceipt, applyReceiptFinance, type FinishedLot, type ReceiptExtra, type ReceiptPayment } from "@/lib/receipt";
import { landedUnitCost } from "@/lib/receipt-core";

type Tx = Prisma.TransactionClient;
const EPS = 1e-6;

export type POStatus = "ORDERED" | "PARTIAL" | "RECEIVED" | "CANCELLED";
export type POItemLike = { id: string; qty: number; receivedQty: number };
export type ReceiveLine = { itemId: string; qty: number; cost?: number | null };

export function remaining(item: { qty: number; receivedQty: number }): number {
  return Math.max(0, item.qty - item.receivedQty);
}

export function computeStatus(items: { id?: string; qty: number; receivedQty: number }[], cancelled = false): POStatus {
  if (cancelled) return "CANCELLED";
  if (items.length > 0 && items.every((i) => i.receivedQty >= i.qty - EPS)) return "RECEIVED";
  if (items.some((i) => i.receivedQty > EPS)) return "PARTIAL";
  return "ORDERED";
}

/** Xato matni yoki null (hammasi joyida) */
export function validateReceive(items: POItemLike[], lines: ReceiveLine[]): string | null {
  if (lines.length === 0) return "Kamida bitta qator kiriting";
  const taken = new Map<string, number>();
  for (const l of lines) {
    const item = items.find((i) => i.id === l.itemId);
    if (!item) return "Zakazda bunday qator yo'q";
    if (!(l.qty > 0)) return "Miqdor 0 dan katta bo'lsin";
    const sum = (taken.get(l.itemId) ?? 0) + l.qty;
    taken.set(l.itemId, sum);
    if (sum > remaining(item) + EPS) return `Zakazdagi qolgan miqdordan ko'p kiritib bo'lmaydi (qolgan: ${+remaining(item).toFixed(3)})`;
  }
  return null;
}

export async function receivePurchaseOrder(
  tx: Tx,
  orderId: string,
  input: {
    lines: ReceiveLine[];
    invoiceNo?: string | null;
    warehouseId?: string | null;
    /** Qo'shimcha xarajatlar (tannarxga taqsimlanadi) va kassadan to'lov - oddiy kirim bilan bir xil qoida */
    extras?: ReceiptExtra[];
    payment?: ReceiptPayment | null;
  },
  userId?: string
) {
  // Qatorni tranzaksiya oxirigacha qulflaydi: parallel bekor qilish/yopish
  // shu kirim tugashini kutadi va holat o'zgarganini ko'radi.
  const lock = await tx.purchaseOrder.updateMany({
    where: { id: orderId, status: { in: ["ORDERED", "PARTIAL"] } },
    data: { updatedAt: new Date() },
  });
  const order = await tx.purchaseOrder.findUnique({
    where: { id: orderId },
    include: { items: { include: { catalogProduct: { select: { name: true, unitType: true, status: true } } } } },
  });
  if (!order) throw new ApiError("Zakaz topilmadi", 404, "NOT_FOUND");
  if (lock.count === 0) {
    throw new ApiError("Bu zakaz bo'yicha kirim qilib bo'lmaydi (holati: " + order.status + ")", 409, "INVALID_STATE");
  }
  const err = validateReceive(order.items, input.lines);
  if (err) throw new ApiError(err, 422, err.startsWith("Zakazdagi qolgan") ? "OVER_RECEIVE" : "VALIDATION");

  const warehouseId = input.warehouseId || order.warehouseId;
  const warehouse = await tx.warehouse.findUnique({ where: { id: warehouseId }, select: { isActive: true } });
  if (!warehouse) throw new ApiError("Ombor topilmadi", 404, "NOT_FOUND");
  if (!warehouse.isActive) throw new ApiError("Bu ombor yopilgan - boshqa omborni tanlang", 409, "WAREHOUSE_CLOSED");
  for (const line of input.lines) {
    const p = order.items.find((i) => i.id === line.itemId)!.catalogProduct;
    if (p.status !== "active") {
      throw new ApiError(`"${p.name}" arxivda - kirim qilishdan oldin uni tiklang`, 409, "ARCHIVED");
    }
  }
  const lots = [];
  const extras = input.extras ?? [];
  const perUnit = await allocateForReceipt(
    input.lines.map((line) => {
      const item = order.items.find((i) => i.id === line.itemId)!;
      return { qty: line.qty, cost: line.cost ?? item.cost ?? null, currency: item.costCurrency };
    }),
    extras
  );
  const finished: FinishedLot[] = [];
  for (let idx = 0; idx < input.lines.length; idx++) {
    const line = input.lines[idx]!;
    const item = order.items.find((i) => i.id === line.itemId)!;
    // Parallel kirimlar ortiqcha qabul qila olmasin
    const upd = await tx.purchaseOrderItem.updateMany({
      where: { id: item.id, receivedQty: { lte: item.qty - line.qty + EPS } },
      data: { receivedQty: { increment: line.qty } },
    });
    if (upd.count === 0) {
      throw new ApiError("Zakaz boshqa kirim bilan o'zgargan, sahifani yangilang", 409, "OVER_RECEIVE");
    }
    const base = line.cost ?? item.cost ?? null;
    const lot = await receiveLot(
      tx,
      {
        catalogProductId: item.catalogProductId,
        warehouseId,
        qty: line.qty,
        unitType: item.catalogProduct.unitType,
        cost: landedUnitCost(base, perUnit[idx]!),
        costCurrency: item.costCurrency,
        supplierId: order.supplierId,
        invoiceNo: input.invoiceNo || null,
      },
      userId,
      STOCK_REASON.RECEIPT
    );
    await tx.inventoryLot.update({
      where: { id: lot.id },
      data: { purchaseOrderItemId: item.id, ...(base != null ? { baseCost: base, extraCostPerUnit: perUnit[idx]! } : {}) },
    });
    lots.push(lot);
    finished.push({
      lotId: lot.id,
      label: `${order.orderNumber}: ${item.catalogProduct.name} +${line.qty}${input.invoiceNo ? `, ${input.invoiceNo}` : ""}`,
      qty: line.qty,
      baseCost: base,
      currency: item.costCurrency,
    });
  }
  // Ta'minotchi qarzi + kassadan to'lov (oddiy kirim bilan bir xil)
  const warnings = await applyReceiptFinance(tx, {
    userId,
    supplierId: order.supplierId,
    lots: finished,
    extras,
    payment: input.payment,
    docLabel: order.orderNumber,
    sourceId: order.id,
  });

  const fresh = await tx.purchaseOrderItem.findMany({ where: { purchaseOrderId: orderId }, select: { qty: true, receivedQty: true } });
  const status = computeStatus(fresh);
  const updated = await tx.purchaseOrder.update({ // qator yuqorida qulflangan
    where: { id: orderId },
    data: { status, receivedAt: status === "RECEIVED" ? new Date() : null },
  });
  return { order: updated, lots, supplierId: order.supplierId, items: order.items, warnings };
}
