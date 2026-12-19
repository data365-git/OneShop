import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { remaining } from "@/lib/purchase-orders";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireApiPermission("warehouse.read");
    const { id } = await params;
    const o = await prisma.purchaseOrder.findUnique({
      where: { id },
      include: {
        supplier: { select: { id: true, name: true } },
        warehouse: { select: { id: true, name: true } },
        items: {
          orderBy: { id: "asc" },
          include: {
            catalogProduct: { select: { id: true, name: true, unitType: true } },
            lots: { orderBy: { createdAt: "asc" }, select: { id: true, createdAt: true, purchaseDate: true, qty: true, invoiceNo: true } },
          },
        },
      },
    });
    if (!o) return jsonErr("Zakaz topilmadi", 404, "NOT_FOUND");
    const { items, ...rest } = o;
    const totals = new Map<string, number>();
    for (const i of items) {
      if (i.cost != null) totals.set(i.costCurrency, (totals.get(i.costCurrency) ?? 0) + i.cost * i.qty);
    }
    return jsonOk({
      order: {
        ...rest,
        itemsCount: items.length,
        totalQty: items.reduce((s, i) => s + i.qty, 0),
        receivedQty: items.reduce((s, i) => s + i.receivedQty, 0),
        totals: [...totals].map(([currency, amount]) => ({ currency, amount })),
        items: items.map((i) => ({
          id: i.id,
          product: i.catalogProduct,
          qty: i.qty,
          receivedQty: i.receivedQty,
          remaining: remaining(i),
          cost: i.cost,
          costCurrency: i.costCurrency,
          lots: i.lots.map((l) => ({ id: l.id, date: l.purchaseDate ?? l.createdAt, qty: l.qty, invoiceNo: l.invoiceNo })),
        })),
      },
    });
  } catch (e) {
    return handleError(e);
  }
}

const Patch = z.object({
  action: z.enum(["cancel", "close"]),
  reason: z.string().trim().min(1, "Sababini yozing").max(300),
});

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireApiPermission("warehouse.write");
    const { id } = await params;
    const body = Patch.parse(await req.json());
    const o = await prisma.purchaseOrder.findUnique({
      where: { id },
      include: { items: { select: { receivedQty: true } } },
    });
    if (!o) return jsonErr("Zakaz topilmadi", 404, "NOT_FOUND");
    const anyReceived = o.items.some((i) => i.receivedQty > 0);

    if (body.action === "cancel") {
      if (o.status !== "ORDERED" || anyReceived) {
        return jsonErr("Faqat kirim bo'lmagan zakazni bekor qilish mumkin. Qisman kelgan zakazni yoping.", 409, "INVALID_STATE");
      }
      const r = await prisma.purchaseOrder.updateMany({
        where: { id, status: "ORDERED" },
        data: { status: "CANCELLED", cancelledAt: new Date(), cancelReason: body.reason },
      });
      if (r.count === 0) return jsonErr("Zakaz holati o'zgargan, sahifani yangilang", 409, "INVALID_STATE");
    } else {
      if (o.status !== "PARTIAL") {
        return jsonErr("Faqat qisman qabul qilingan zakazni yopish mumkin", 409, "INVALID_STATE");
      }
      const r = await prisma.purchaseOrder.updateMany({
        where: { id, status: "PARTIAL" },
        data: { status: "RECEIVED", receivedAt: new Date(), cancelReason: `Qolgani kelmaydi: ${body.reason}` },
      });
      if (r.count === 0) return jsonErr("Zakaz holati o'zgargan, sahifani yangilang", 409, "INVALID_STATE");
    }
    await prisma.log.create({
      data: {
        userId: session.id,
        screen: "/omborxona/zakazlar",
        action: "UPDATE",
        description: `Zakaz ${o.orderNumber}: ${body.action === "cancel" ? "bekor qilindi" : "yopildi"} - ${body.reason}`,
      },
    });
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
