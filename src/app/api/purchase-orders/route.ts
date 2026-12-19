import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { generateOrderNumber } from "@/lib/utils";
import { PO_SOURCES } from "@/lib/purchase-orders-labels";

const Currency = z.enum(["UZS", "USD", "EUR", "RUB"]);
const Create = z.object({
  supplierId: z.string().nullish(),
  warehouseId: z.string().min(1, "Omborni tanlang"),
  expectedDate: z.string().nullish(),
  note: z.string().trim().max(500).nullish(),
  /** Manba: Xitoy, Dubay, mahalliy do'kon, boshqa */
  source: z.enum(PO_SOURCES).nullish(),
  items: z
    .array(
      z.object({
        catalogProductId: z.string().min(1, "Mahsulotni tanlang"),
        qty: z.number().positive("Miqdor 0 dan katta bo'lsin"),
        cost: z.number().min(0, "Tannarx manfiy bo'lishi mumkin emas").nullish(),
        costCurrency: Currency.default("UZS"),
      })
    )
    .min(1, "Kamida bitta mahsulot qo'shing"),
});

export async function GET(req: Request) {
  try {
    await requireApiPermission("warehouse.read");
    const url = new URL(req.url);
    const status = url.searchParams.get("status");
    const q = url.searchParams.get("q")?.trim();
    const source = url.searchParams.get("source");
    const where: Prisma.PurchaseOrderWhereInput = {};
    if (status && ["ORDERED", "PARTIAL", "RECEIVED", "CANCELLED"].includes(status)) {
      where.status = status as Prisma.PurchaseOrderWhereInput["status"];
    }
    if (source && (PO_SOURCES as readonly string[]).includes(source)) where.source = source;
    if (q) {
      where.OR = [
        { orderNumber: { contains: q, mode: "insensitive" } },
        { supplier: { name: { contains: q, mode: "insensitive" } } },
      ];
    }
    const rows = await prisma.purchaseOrder.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 300,
      include: {
        supplier: { select: { id: true, name: true } },
        warehouse: { select: { id: true, name: true } },
        items: { select: { qty: true, receivedQty: true, cost: true, costCurrency: true } },
      },
    });
    const orders = rows.map((o) => {
      const totals = new Map<string, number>();
      for (const i of o.items) {
        if (i.cost != null) totals.set(i.costCurrency, (totals.get(i.costCurrency) ?? 0) + i.cost * i.qty);
      }
      return {
        id: o.id,
        orderNumber: o.orderNumber,
        status: o.status,
        source: o.source,
        supplier: o.supplier,
        warehouse: o.warehouse,
        expectedDate: o.expectedDate,
        createdAt: o.createdAt,
        itemsCount: o.items.length,
        totalQty: o.items.reduce((s, i) => s + i.qty, 0),
        receivedQty: o.items.reduce((s, i) => s + i.receivedQty, 0),
        totals: [...totals].map(([currency, amount]) => ({ currency, amount })),
      };
    });
    return jsonOk({ orders });
  } catch (e) {
    return handleError(e);
  }
}

export async function POST(req: Request) {
  try {
    const session = await requireApiPermission("warehouse.write");
    const body = Create.parse(await req.json());

    let expectedDate: Date | null = null;
    if (body.expectedDate) {
      expectedDate = new Date(body.expectedDate);
      if (Number.isNaN(expectedDate.getTime())) return jsonErr("Sana noto'g'ri", 422, "VALIDATION");
    }
    const [warehouse, supplier] = await Promise.all([
      prisma.warehouse.findUnique({ where: { id: body.warehouseId } }),
      body.supplierId
        ? prisma.counterparty.findFirst({ where: { id: body.supplierId, type: "SUPPLIER", deletedAt: null }, select: { id: true, name: true } })
        : Promise.resolve(null),
    ]);
    if (!warehouse) return jsonErr("Ombor topilmadi", 404, "NOT_FOUND");
    if (!warehouse.isActive) return jsonErr("Bu ombor yopilgan - boshqa omborni tanlang", 409, "WAREHOUSE_CLOSED");
    if (body.supplierId && !supplier) return jsonErr("Ta'minotchi topilmadi", 404, "NOT_FOUND");

    const ids = [...new Set(body.items.map((i) => i.catalogProductId))];
    const products = await prisma.catalogProduct.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, status: true } });
    if (products.length !== ids.length) return jsonErr("Mahsulot topilmadi", 404, "NOT_FOUND");
    const archived = products.find((p) => p.status !== "active");
    if (archived) return jsonErr(`${archived.name} arxivda - avval tiklang`, 409, "ARCHIVED");

    let order = null;
    for (let attempt = 0; attempt < 5 && !order; attempt++) {
      try {
        order = await prisma.purchaseOrder.create({
          data: {
            orderNumber: generateOrderNumber("ZK"),
            supplierId: supplier?.id ?? null,
            warehouseId: warehouse.id,
            expectedDate,
            note: body.note || null,
            source: body.source ?? null,
            createdById: session.id,
            items: {
              create: body.items.map((i) => ({
                catalogProductId: i.catalogProductId,
                qty: i.qty,
                cost: i.cost ?? null,
                costCurrency: i.costCurrency,
              })),
            },
          },
          include: { items: true },
        });
      } catch (e) {
        if ((e as { code?: string }).code !== "P2002" || attempt === 4) throw e;
      }
    }
    await prisma.log.create({
      data: {
        userId: session.id,
        screen: "/omborxona/zakazlar",
        action: "CREATE",
        description: `Ta'minotchiga zakaz: ${order!.orderNumber} (${body.items.length} ta mahsulot, ${warehouse.name})`,
      },
    });
    return jsonOk({ order });
  } catch (e) {
    return handleError(e);
  }
}
