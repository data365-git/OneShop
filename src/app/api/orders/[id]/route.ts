import { hasPermission } from "@/lib/auth";
import { assertClientVisible } from "@/lib/client-scope";
import { assertStockAvailable } from "@/lib/stock-guard";
import type { Prisma, UnitType } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { assertMinPrices } from "@/lib/product-prices";
import { ApiError, handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { driverChanged, orderTouched } from "@/lib/bot/notify";
import { EFFECTIVE_PAYMENT_WHERE } from "@/lib/finance-core";
import { hasPermission } from "@/lib/auth";
import { applyPaymentChange } from "@/lib/finance";
import { txTypeFor } from "@/lib/finance-core";
import { hasOpenConsumption } from "@/lib/stock";
import { OVERPAY_REFUND_PREFIX } from "@/lib/order-cancel";
import { diffOrderEdit, summarizeChanges, type EditSnapshot } from "@/lib/order-edit-diff";
import { orderAccountNets } from "@/lib/order-payments";
import { overpaidAmount, planOverpayRefund } from "@/lib/order-overpay";
import { computeTotals } from "../calc";
import { ExtraItem, extraColumns } from "../extras";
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
  additionalItems: z.array(ExtraItem).optional(),
  /**
   * Jami to'langandan kam bo'lib qolsa, ortiqcha qism bilan nima qilinadi:
   * REFUND - hisoblarga qaytariladi (Moliyada chiqim yoziladi, finance.write kerak);
   * ADVANCE - avans (ortiqcha to'lov) sifatida buyurtmada qoladi.
   */
  overpayment: z.enum(["REFUND", "ADVANCE"]).optional(),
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
      include: { items: true, additionalItems: true, client: { select: { name: true } }, seller: { select: { name: true } } },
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

      // To'langan summa (avans bilan) yangi jamidan ko'p bo'lib qolsa - ortiqcha to'lov.
      // Jim qabul qilinmaydi: foydalanuvchi qaytarish yoki avans qoldirishni tanlaydi.
      const pool = current.paidAmount + current.overpaidAmount;
      const excess = overpaidAmount(totals.total, pool);
      const newPaid = excess > 0 ? totals.total : pool;
      let newOverpaid = excess;
      if (excess > 0 && Math.abs(excess - current.overpaidAmount) > 0.009) {
        const fmtN = (n: number) => Math.round(n).toLocaleString("ru-RU");
        if (!body.overpayment) {
          throw new ApiError(
            `Yangi jami (${fmtN(totals.total)}) to'langan summadan (${fmtN(pool)}) kam: ortiqcha to'lov ${fmtN(excess)}. Uni mijozga qaytaring yoki avans sifatida qoldiring.`,
            422,
            "OVERPAID"
          );
        }
        if (body.overpayment === "REFUND") {
          if (!hasPermission(session, "finance.write")) {
            throw new ApiError("Ortiqcha to'lovni qaytarish uchun Moliya ruxsati kerak. Avans sifatida qoldiring yoki rahbarga murojaat qiling.", 403, "FORBIDDEN");
          }
          const nets = await orderAccountNets(tx, id);
          const { plan, uncovered } = planOverpayRefund(excess, nets, current.orderCurrency);
          if (uncovered > 0.009) {
            throw new ApiError(
              `Ortiqcha to'lovning ${fmtN(uncovered)} qismini hisoblarga qaytarib bo'lmaydi (boshqa valyuta yoki qaytarilgan). Moliya bo'limida qo'lda to'g'rilang yoki avans qoldiring.`,
              422,
              "REFUND_UNCOVERED"
            );
          }
          for (const part of plan) {
            const acc = await tx.account.findUniqueOrThrow({ where: { id: part.accountId } });
            const refund = await tx.payment.create({
              data: {
                type: txTypeFor(acc.type, "OUT"),
                accountId: part.accountId,
                amount: part.amount,
                currency: acc.currency,
                sourceType: "ORDER",
                sourceId: id,
                sourceLabel: current.orderNumber,
                orderId: id,
                counterpartyId: current.clientId,
                counterpartyNameSnapshot: current.clientNameSnapshot,
                description: `${OVERPAY_REFUND_PREFIX} - ${current.orderNumber} (tahrir)`,
                createdById: session.id,
              },
            });
            await applyPaymentChange(tx, null, refund);
          }
          newOverpaid = 0;
          changes.push(`ortiqcha to'lov qaytarildi: ${fmtN(excess)}`);
        } else {
          changes.push(`ortiqcha to'lov avans bo'lib qoldi: ${fmtN(excess)}`);
        }
      } else if (excess === 0 && current.overpaidAmount > 0) {
        changes.push(`avans buyurtmaga hisoblandi: ${Math.round(current.overpaidAmount).toLocaleString("ru-RU")}`);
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
        const existing = current.additionalItems;
        const keep = new Set(body.additionalItems.map((e) => e.id).filter(Boolean));
        for (const ex of existing) {
          if (keep.has(ex.id)) continue;
          if (ex.expensePaymentId) {
            throw new ApiError(
              `"${ex.name}" xarajati Moliyaga yozilgan - uni o'chirib bo'lmaydi. Moliyada chiqimni bekor qiling.`,
              409,
              "EXPENSE_BOOKED"
            );
          }
          await tx.orderAdditionalItem.delete({ where: { id: ex.id } });
        }
        for (const it of body.additionalItems) {
          const ex = it.id ? existing.find((e) => e.id === it.id) : undefined;
          if (it.id && !ex) throw new ApiError("Xarajat qatori topilmadi - sahifani yangilang", 409, "EXPENSE_STALE");
          const cols = extraColumns(it);
          if (ex?.expensePaymentId) {
            const changed =
              ex.name !== cols.name ||
              Math.abs(ex.totalPrice - it.amount) > 0.009 ||
              ex.paidBy !== cols.paidBy ||
              (ex.paidToName ?? null) !== cols.paidToName;
            if (changed) {
              throw new ApiError(
                `"${ex.name}" xarajati Moliyaga yozilgan - uni o'zgartirib bo'lmaydi. Moliyada chiqimni bekor qiling.`,
                409,
                "EXPENSE_BOOKED"
              );
            }
            continue;
          }
          const data = { ...cols, quantity: 1, unitPrice: it.amount, totalPrice: it.amount, currency: current.orderCurrency };
          if (ex) await tx.orderAdditionalItem.update({ where: { id: ex.id }, data });
          else await tx.orderAdditionalItem.create({ data: { ...data, orderId: id } });
        }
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
          paidAmount: newPaid,
          overpaidAmount: newOverpaid,
        },
      });

      // Tahrir tarixi: kim, qachon, maydon bo'yicha eski -> yangi
      const newClient = clientPatch.clientId
        ? (clientPatch.clientNameSnapshot as string)
        : (current.client?.name ?? current.clientNameSnapshot ?? "");
      let newSellerName = current.seller?.name ?? "";
      if (body.sellerEmployeeId !== undefined) {
        newSellerName = body.sellerEmployeeId
          ? ((await tx.counterparty.findUnique({ where: { id: body.sellerEmployeeId }, select: { name: true } }))?.name ?? "")
          : "";
      }
      const before: EditSnapshot = {
        clientName: current.client?.name ?? current.clientNameSnapshot ?? "",
        sellerName: current.seller?.name ?? "",
        priority: current.priority,
        discountPercent: current.discountPercent,
        discountAmount: current.discountAmount,
        taxRate: current.taxRate,
        total: oldTotal,
        note: current.note ?? "",
        items: current.items.map((it) => ({ name: it.productNameSnapshot, quantity: it.quantity, unitPrice: it.unitPrice })),
        extras: current.additionalItems.map((e) => ({
          name: e.name,
          amount: e.totalPrice,
          paidBy: e.paidBy,
          paidToName: e.paidToName ?? "",
        })),
      };
      const after: EditSnapshot = {
        clientName: newClient,
        sellerName: newSellerName,
        priority: updated.priority,
        discountPercent: updated.discountPercent,
        discountAmount: updated.discountAmount,
        taxRate: updated.taxRate,
        total: totals.total,
        note: updated.note ?? "",
        items: body.items
          ? body.items.map((it) => ({ name: it.productName, quantity: it.quantity, unitPrice: it.unitPrice }))
          : before.items,
        extras: body.additionalItems
          ? body.additionalItems.map((e) => ({
              name: e.name,
              amount: e.amount,
              paidBy: e.paidBy,
              paidToName: e.paidBy === "COMPANY" ? (e.paidToName?.trim() ?? "") : "",
            }))
          : before.extras,
      };
      const fieldChanges = diffOrderEdit(before, after);
      const summary = summarizeChanges(fieldChanges);
      const moneyNotes = changes.filter((c) => c.startsWith("ortiqcha") || c.startsWith("avans"));
      if (fieldChanges.length > 0 || moneyNotes.length > 0) {
        await tx.orderEditLog.create({
          data: {
            orderId: id,
            userId: session.id,
            userName: session.name,
            summary: [summary, ...moneyNotes].join("; "),
            changes: [
              ...fieldChanges,
              ...moneyNotes.map((m) => ({ field: "overpayment", label: "To'lov", from: "-", to: m })),
            ] as unknown as Prisma.InputJsonValue,
          },
        });
      }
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

/**
 * Buyurtma o'chirilmaydi: yozuv, to'lov va ombor izi saqlanadi. Uning o'rniga "Bekor qilish"
 * (sabab bilan, pul va ombor teskari yozuv bilan qaytadi) ishlatiladi.
 */
export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireApiPermission("orders.write");
    const { id } = await params;
    const order = await prisma.order.findFirst({
      where: { id, ...sellerScope(session) },
      select: { orderNumber: true },
    });
    if (!order) return jsonErr("Buyurtma topilmadi", 404, "NOT_FOUND");
    return jsonErr(
      `${order.orderNumber} buyurtmasini o'chirib bo'lmaydi. Uning o'rniga "Bekor qilish"ni bosing: sabab yoziladi, pul va ombor qaytadi, yozuv saqlanadi.`,
      409,
      "DELETE_FORBIDDEN"
    );
  } catch (e) {
    return handleError(e);
  }
}
