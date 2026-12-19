import { hasPermission } from "@/lib/auth";
import { assertClientVisible } from "@/lib/client-scope";
import { assertStockAvailable } from "@/lib/stock-guard";
import type { UnitType } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { assertMinPrices } from "@/lib/product-prices";
import { ApiError, handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { driverChanged, orderTouched } from "@/lib/bot/notify";
import { EFFECTIVE_PAYMENT_WHERE, directionOf } from "@/lib/finance-core";
import { hasOpenConsumption } from "@/lib/stock";
import { computeTotals } from "../calc";
import { assertCreditLimit, sellerScope } from "../helpers";

const Patch = z.object({
  // Logistika
  driverName: z.string().nullable().optional(),
  driverPhone: z.string().nullable().optional(),
  driverCarNumber: z.string().nullable().optional(),
  deliveryCost: z.number().nullable().optional(),
  deliveryPaidToId: z.string().nullable().optional(),
  deliveryPaidAt: z.string().nullable().optional(),
  receiverName: z.string().nullable().optional(),
  receiverPhone: z.string().nullable().optional(),
  deliveredAt: z.string().nullable().optional(),

  // Umumiy
  note: z.string().optional(),
  expectedDeliveryDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Sana YYYY-MM-DD ko'rinishida bo'lishi kerak")
    .nullable()
    .optional(),
  deliveryAddress: z.string().nullable().optional(),
  priority: z
    .enum(["NORMAL", "HIGH", "VIP", "URGENT_1D", "URGENT_3D", "URGENT_7D"])
    .optional(),

  // Tahrirlash (buyurtma tarkibi): mijoz, mahsulotlar, chegirma, QQS, xarajatlar
  clientId: z.string().min(1).optional(),
  sellerEmployeeId: z.string().min(1).nullable().optional(),
  discountPercent: z.number().min(0).max(100).optional(),
  discountAmount: z.number().min(0).optional(),
  taxRate: z.number().min(0).max(100).optional(),
  taxAmount: z.number().min(0).optional(),
  additionalItems: z
    .array(z.object({ name: z.string().min(1), amount: z.number().min(0) }))
    .optional(),
  items: z
    .array(
      z.object({
        catalogProductId: z.string().min(1),
        productName: z.string().min(1),
        quantity: z.number().positive(),
        unitPrice: z.number().min(0),
        recipeId: z.string().nullable().optional(),
      })
    )
    .min(1)
    .optional(),
});

const EDIT_KEYS = [
  "clientId",
  "sellerEmployeeId",
  "discountPercent",
  "discountAmount",
  "taxRate",
  "taxAmount",
  "additionalItems",
  "items",
] as const;

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireApiPermission("orders.read");
    const { id } = await params;
    const order = await prisma.order.findFirst({
      where: { id, ...sellerScope(session) },
      include: {
        client: true,
        items: { include: { catalogProduct: true } },
        additionalItems: true,
        payments: true,
        statusHistory: hasPermission(session, "history.view"),
      },
    });
    if (!order) return jsonErr("Buyurtma topilmadi", 404, "NOT_FOUND");
    return jsonOk({ order });
  } catch (e) {
    return handleError(e);
  }
}

/** Haydovchi almashsa - yangisiga topshiriq, eskisiga "sizda emas"; mijoz kartasi yangilanadi (fonda) */
function notifyOrderEdited(before: { driverPhone: string | null }, after: { id: string; driverPhone: string | null }) {
  driverChanged(after.id, before.driverPhone, after.driverPhone);
  orderTouched(after.id);
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireApiPermission("orders.write");
    const { id } = await params;
    const body = Patch.parse(await req.json());

    const current = await prisma.order.findFirst({
      where: { id, ...sellerScope(session) },
      include: { items: true },
    });
    if (!current) return jsonErr("Buyurtma topilmadi", 404, "NOT_FOUND");
    if (current.status === "CANCELLED") {
      return jsonErr(
        "Bekor qilingan buyurtmani o'zgartirib bo'lmaydi. Avval uni qayta tiklang.",
        409,
        "CANCELLED"
      );
    }

    const editing = EDIT_KEYS.some((k) => body[k] !== undefined);

    const patch: Record<string, unknown> = {};
    if (body.driverName !== undefined) patch.driverName = body.driverName;
    if (body.driverPhone !== undefined) patch.driverPhone = body.driverPhone;
    if (body.driverCarNumber !== undefined) patch.driverCarNumber = body.driverCarNumber;
    if (body.deliveryCost !== undefined) patch.deliveryCost = body.deliveryCost;
    if (body.deliveryPaidToId !== undefined) patch.deliveryPaidToId = body.deliveryPaidToId;
    if (body.deliveryPaidAt !== undefined)
      patch.deliveryPaidAt = body.deliveryPaidAt ? new Date(body.deliveryPaidAt) : null;
    if (body.receiverName !== undefined) patch.receiverName = body.receiverName;
    if (body.receiverPhone !== undefined) patch.receiverPhone = body.receiverPhone;
    if (body.deliveredAt !== undefined)
      patch.deliveredAt = body.deliveredAt ? new Date(body.deliveredAt) : null;
    if (body.note !== undefined) patch.note = body.note;
    if (body.expectedDeliveryDate !== undefined)
      patch.expectedDeliveryDate = body.expectedDeliveryDate
        ? new Date(body.expectedDeliveryDate)
        : null;
    if (body.deliveryAddress !== undefined) patch.deliveryAddress = body.deliveryAddress;
    if (body.priority !== undefined) patch.priority = body.priority;
    if (body.sellerEmployeeId !== undefined) patch.sellerEmployeeId = body.sellerEmployeeId;

    if (!editing) {
      const order = await prisma.order.update({ where: { id }, data: patch });
      await prisma.log.create({
        data: {
          userId: session.id,
          screen: `/buyurtmalar/${id}`,
          action: "UPDATE",
          description: `Buyurtma ${order.orderNumber} yangilandi`,
        },
      });
      notifyOrderEdited(current, order);
      return jsonOk({ order });
    }

    const order = await prisma.$transaction(async (tx) => {
      const changes: string[] = [];
      const unitOf = new Map<string, UnitType>();

      // Tarkib (mahsulotlar) o'zgarsa - ombor allaqachon tegilgan bo'lmasligi kerak
      if (body.items) {
        // Faqat yangi yoki narxi o'zgargan qatorlar tekshiriladi (eski buyurtmani tahrirlash buzilmasin)
        const changed = body.items.filter(
          (it) => !current.items.some((c) => c.catalogProductId === it.catalogProductId && c.unitPrice === it.unitPrice)
        );
        await assertMinPrices(tx, session, changed, current.orderCurrency, current.exchangeRateSnapshot ?? 0);
        const consumed =
          (await hasOpenConsumption(tx, id, "SALE")) || (await hasOpenConsumption(tx, id, "BOM"));
        if (consumed) {
          throw new ApiError(
            "Bu buyurtma uchun tovar/xomashyo ombordan allaqachon ayirilgan. Avval buyurtmani oldingi bosqichga qaytaring, so'ng mahsulotlarni tahrirlang.",
            409,
            "STOCK_CONSUMED"
          );
        }
        if (current.type !== "MANUFACTURING") {
          await assertStockAvailable(
            tx,
            body.items.map((it) => ({ catalogProductId: it.catalogProductId, qty: it.quantity, name: it.productName }))
          );
        }
        const ids = [...new Set(body.items.map((it) => it.catalogProductId))];
        const products = await tx.catalogProduct.findMany({
          where: { id: { in: ids } },
          select: { id: true, unitType: true },
        });
        products.forEach((p) => unitOf.set(p.id, p.unitType));
        if (products.length !== ids.length) {
          throw new ApiError("Mahsulotlardan biri katalogda topilmadi", 422);
        }
      }

      // Mijoz
      let clientPatch: Record<string, unknown> = {};
      if (body.clientId && body.clientId !== current.clientId) {
        const paid = await tx.payment.count({
          where: { orderId: id, ...EFFECTIVE_PAYMENT_WHERE },
        });
        if (paid > 0) {
          throw new ApiError(
            "Bu buyurtma bo'yicha to'lovlar bor - mijozni almashtirib bo'lmaydi. To'lovlarni Moliya bo'limida to'g'rilang yoki buyurtmani bekor qilib, yangisini yarating.",
            422
          );
        }
        const client = await tx.counterparty.findFirst({
          where: { id: body.clientId, deletedAt: null },
        });
        if (!client) throw new ApiError("Mijoz topilmadi", 422, "CLIENT_NOT_FOUND");
        await assertClientVisible(session, client.id);
        clientPatch = {
          clientId: client.id,
          clientNameSnapshot: client.name,
          clientPhoneSnapshot: client.phone,
        };
        changes.push("mijoz");
      }

      // Summa
      const items = body.items ?? current.items.map((it) => ({ quantity: it.quantity, unitPrice: it.unitPrice }));
      const discountGiven = body.discountPercent !== undefined || body.discountAmount !== undefined;
      const taxGiven = body.taxRate !== undefined || body.taxAmount !== undefined;
      const totals = computeTotals({
        items,
        discountPercent: discountGiven ? (body.discountPercent ?? 0) : current.discountPercent,
        discountAmount: discountGiven ? (body.discountAmount ?? 0) : current.discountAmount,
        taxRate: taxGiven ? (body.taxRate ?? 0) : current.taxRate,
        taxAmount: taxGiven ? (body.taxAmount ?? 0) : 0,
      });
      const oldTotal = current.agreedAmount ?? 0;
      if (totals.total < current.paidAmount - 0.009) {
        throw new ApiError(
          `Yangi jami (${Math.round(totals.total).toLocaleString("ru-RU")}) to'langan summadan (${Math.round(current.paidAmount).toLocaleString("ru-RU")}) kam bo'lib qoladi. Avval ortiqcha to'lovni Moliyada qaytaring yoki summani kamaytirmang.`,
          422,
          "BELOW_PAID"
        );
      }
      if (totals.total > oldTotal + 0.009) {
        await assertCreditLimit(
          tx,
          (clientPatch.clientId as string | undefined) ?? current.clientId!,
          totals.total - oldTotal,
          current.orderCurrency
        );
      }
      if (Math.abs(totals.total - oldTotal) > 0.009) {
        changes.push(
          `jami ${Math.round(oldTotal).toLocaleString("ru-RU")} -> ${Math.round(totals.total).toLocaleString("ru-RU")}`
        );
      }

      if (body.items) {
        await tx.orderItem.deleteMany({ where: { orderId: id } });
        await tx.orderItem.createMany({
          data: body.items.map((it) => ({
            orderId: id,
            catalogProductId: it.catalogProductId,
            productNameSnapshot: it.productName,
            quantity: it.quantity,
            unitType: unitOf.get(it.catalogProductId),
            unitPrice: it.unitPrice,
            currency: current.orderCurrency,
            recipeId: it.recipeId ?? null,
          })),
        });
        changes.push("mahsulotlar");
      }
      if (body.additionalItems) {
        await tx.orderAdditionalItem.deleteMany({ where: { orderId: id } });
        await tx.orderAdditionalItem.createMany({
          data: body.additionalItems.map((it) => ({
            orderId: id,
            name: it.name,
            quantity: 1,
            unitPrice: it.amount,
            totalPrice: it.amount,
            currency: current.orderCurrency,
          })),
        });
        changes.push("qo'shimcha xarajatlar");
      }

      const updated = await tx.order.update({
        where: { id },
        data: {
          ...patch,
          ...clientPatch,
          agreedAmount: totals.total,
          estimatedAmount: totals.total,
          discountPercent: discountGiven ? (body.discountPercent ?? 0) : current.discountPercent,
          discountAmount: totals.discount,
          taxRate: totals.taxRateStored,
        },
      });
      await tx.orderStatusHistory.create({
        data: {
          orderId: id,
          fromStatus: current.status,
          toStatus: current.status,
          changedById: session.id,
          reason: `Tahrirlandi${changes.length ? `: ${changes.join(", ")}` : ""}`,
        },
      });
      await tx.log.create({
        data: {
          userId: session.id,
          screen: `/buyurtmalar/${id}`,
          action: "UPDATE",
          description: `Buyurtma ${updated.orderNumber} tahrirlandi${changes.length ? ` (${changes.join(", ")})` : ""}`,
        },
      });
      return updated;
    });
    notifyOrderEdited(current, order);
    return jsonOk({ order });
  } catch (e) {
    return handleError(e);
  }
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireApiPermission("orders.write");
    const { id } = await params;
    const order = await prisma.order.findFirst({
      where: { id, ...sellerScope(session) },
    });
    if (!order) return jsonErr("Buyurtma topilmadi", 404, "NOT_FOUND");

    await prisma.$transaction(async (tx) => {
      // To'lovlar: bekor qilingan va pul to'liq qaytarilgan buyurtmani o'chirish
      // mumkin (to'lov yozuvlari Moliyada qoladi, faqat buyurtmadan ajraladi)
      const pays = await tx.payment.findMany({
        where: { orderId: id, ...EFFECTIVE_PAYMENT_WHERE },
        select: { type: true, amount: true, accountId: true },
      });
      const net = pays.reduce(
        (s, p) => s + (directionOf(p.type) === "IN" ? p.amount : directionOf(p.type) === "OUT" ? -p.amount : 0),
        0
      );
      if (pays.length > 0 && !(order.status === "CANCELLED" && Math.abs(net) < 0.009)) {
        throw new ApiError(
          order.status === "CANCELLED"
            ? "Bu buyurtma bo'yicha qaytarilmagan to'lov qoldig'i bor - o'chirib bo'lmaydi. Moliya bo'limida to'lovlarni tekshiring."
            : "Bu buyurtma bo'yicha to'lovlar bor - o'chirib bo'lmaydi. Buyurtmani bekor qiling (pul hisobga qaytariladi, tovar omborga qaytadi), keyin o'chirish mumkin.",
          409,
          "HAS_PAYMENTS"
        );
      }
      if (
        (await hasOpenConsumption(tx, id, "SALE")) ||
        (await hasOpenConsumption(tx, id, "BOM"))
      ) {
        throw new ApiError(
          "Bu buyurtma uchun tovar/xomashyo ombordan ayirilgan - o'chirib bo'lmaydi. Buyurtmani bekor qiling (ombor qaytariladi).",
          409,
          "STOCK_CONSUMED"
        );
      }
      const [remnants, expenses] = await Promise.all([
        tx.remnant.count({ where: { OR: [{ sourceOrderId: id }, { usedInOrderId: id }] } }),
        tx.counterpartyExpense.count({ where: { orderId: id } }),
      ]);
      if (remnants > 0 || expenses > 0) {
        throw new ApiError(
          "Buyurtmaga qoldiq (remnant) yoki xarajat yozuvlari bog'langan - o'chirib bo'lmaydi. Uni bekor qiling.",
          409,
          "LINKED"
        );
      }
      // Ombor tarixi (net 0) va korzinadagi to'lovlar izi o'chirilmaydi, faqat
      // buyurtmadan ajratiladi
      await tx.stockMovement.updateMany({ where: { orderId: id }, data: { orderId: null } });
      await tx.payment.updateMany({ where: { orderId: id }, data: { orderId: null } });
      await tx.order.delete({ where: { id } });
      await tx.log.create({
        data: {
          userId: session.id,
          screen: "/buyurtmalar",
          action: "DELETE",
          description: `Buyurtma o'chirildi: ${order.orderNumber}`,
        },
      });
    });
    return jsonOk({ ok: true });
  } catch (e) {
    return handleError(e);
  }
}
