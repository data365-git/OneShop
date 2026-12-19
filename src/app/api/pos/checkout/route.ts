import { assertStockAvailable } from "@/lib/stock-guard";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { assertMinPrices } from "@/lib/product-prices";
import { ApiError, handleError, jsonOk, requireApiPermission } from "@/lib/api";
import { assertClientVisible } from "@/lib/client-scope";
import { generateOrderNumber } from "@/lib/utils";
import { txTypeFor } from "@/lib/finance-core";
import { consumeForOrder, shortageText } from "@/lib/stock";
import { MAX_POS_PAYMENTS, posTotals, splitPayments } from "@/lib/pos-calc";
import {
  assertCreditLimit,
  findOrderByIdemKey,
  isUniqueViolation,
} from "@/app/api/orders/helpers";

const Body = z.object({
  /** Ixtiyoriy: savat uchun mijoz yaratgan kalit - qayta yuborilsa mavjud sotuv qaytariladi */
  idempotencyKey: z.string().regex(/^[A-Za-z0-9]{12,64}$/).optional(),
  clientId: z.string().min(1),
  /** Eski format: butun summa bitta hisobga */
  accountId: z.string().min(1).optional(),
  /** Bo'lib to'lash: har bir hisobga alohida summa (ko'pi bilan 3 ta) */
  payments: z
    .array(z.object({ accountId: z.string().min(1), amount: z.number().positive() }))
    .max(MAX_POS_PAYMENTS)
    .optional(),
  discountMode: z.enum(["AMOUNT", "PERCENT"]).default("AMOUNT"),
  discountValue: z.number().min(0).default(0),
  items: z
    .array(
      z.object({
        catalogProductId: z.string().min(1),
        productName: z.string().min(1),
        quantity: z.number().positive(),
        unitPrice: z.number().min(0),
      })
    )
    .min(1),
});

type CompanyInfo = { name?: string; phone?: string; address?: string };

/** Avval saqlangan sotuvdan chek (takroriy so'rovga javob) */
async function receiptOfExisting(orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { items: true, payments: { include: { account: { select: { name: true } } } } },
  });
  if (!order) return null;
  const company = await prisma.setting.findUnique({ where: { key: "company_info" } });
  const info = (company?.value as CompanyInfo | null) ?? {};
  const subtotal = order.items.reduce((s, it) => s + it.quantity * it.unitPrice, 0);
  const total = order.agreedAmount ?? 0;
  const receipt = {
    shopName: info.name ?? "",
    shopPhone: info.phone ?? "",
    shopAddress: info.address ?? "",
    orderId: order.id,
    orderNumber: order.orderNumber,
    createdAt: order.createdAt.toISOString(),
    clientName: order.clientNameSnapshot ?? "",
    items: order.items.map((it) => ({ name: it.productNameSnapshot, quantity: it.quantity, unitPrice: it.unitPrice })),
    subtotal,
    discount: order.discountAmount,
    discountPercent: order.discountPercent,
    total,
    payments: order.payments.map((p) => ({ account: p.account?.name ?? "", amount: p.amount })),
    paid: order.paidAmount,
    debt: Math.max(0, total - order.paidAmount),
  };
  return { order, warning: null as string | null, receipt, duplicate: true };
}

export async function POST(req: Request) {
  try {
    const session = await requireApiPermission("pos.write");
    const body = Body.parse(await req.json());

    // Takroriy so'rov (tarmoq uzilib qayta yuborildi): ikkinchi sotuv yaratilmaydi
    if (body.idempotencyKey) {
      const prev = (await findOrderByIdemKey(prisma, "PS", body.idempotencyKey)) as { id: string } | null;
      if (prev) {
        const again = await receiptOfExisting(prev.id);
        if (again) return jsonOk(again);
      }
    }

    // Minimal narxdan past narx faqat rahbar (catalog.price_edit) ruxsati bilan (POS - so'mda)
    await assertMinPrices(prisma, session, body.items, "UZS", 0);

    const t = posTotals(body.items, body.discountMode, body.discountValue);
    if (t.invalid) throw new ApiError(t.invalid, 422, "BAD_DISCOUNT");
    const total = t.total;

    // To'lov qatorlari: yangi format yoki eski accountId (butun summa)
    const lines =
      body.payments ??
      (body.accountId ? [{ accountId: body.accountId, amount: total }] : []);
    if (new Set(lines.map((l) => l.accountId)).size !== lines.length) {
      throw new ApiError("Bir hisob ikki marta tanlangan", 422, "DUP_ACCOUNT");
    }
    const split = splitPayments(total, lines.map((l) => l.amount));
    if (split.over) {
      throw new ApiError("To'lov summasi jami summadan oshib ketdi", 422, "OVERPAY");
    }
    const paid = Math.min(split.paid, total);
    const debt = split.debt;

    const accounts = await prisma.account.findMany({
      where: { id: { in: lines.map((l) => l.accountId) } },
    });
    const accOf = new Map(accounts.map((a) => [a.id, a]));
    for (const l of lines) {
      const a = accOf.get(l.accountId);
      if (!a || !a.isActive) throw new ApiError("Hisob topilmadi yoki faol emas", 404, "ACCOUNT_NOT_FOUND");
      // POS narxlari so'mda - boshqa valyutadagi hisobga kurssiz qo'shib bo'lmaydi
      if (a.currency !== "UZS") {
        throw new ApiError(
          "Bu hisob so'mda emas - Kassa hozircha faqat so'mlik hisoblarga tushiradi",
          422,
          "ACCOUNT_CURRENCY"
        );
      }
    }
    if (lines.length === 0 && total > 0 && debt <= 0) {
      throw new ApiError("To'lov hisobini tanlang", 422, "NO_ACCOUNT");
    }

    let result;
    try {
      result = await runSale();
    } catch (err) {
      if (body.idempotencyKey && isUniqueViolation(err)) {
        const prev = (await findOrderByIdemKey(prisma, "PS", body.idempotencyKey)) as { id: string } | null;
        const again = prev ? await receiptOfExisting(prev.id) : null;
        if (again) return jsonOk(again);
      }
      throw err;
    }

    async function runSale() {
    return prisma.$transaction(async (tx) => {
      const client = await tx.counterparty.findFirst({
        where: { id: body.clientId, deletedAt: null },
      });
      if (!client) throw new ApiError("Mijoz topilmadi", 404, "CLIENT_NOT_FOUND");
      await assertClientVisible(session, client.id);

      // Qarzga sotish - faqat aniq mijozga (Walk-in noma'lum, qarzni undirib bo'lmaydi)
      if (debt > 0) {
        const walkIn = await tx.counterparty.findFirst({
          where: { name: "Walk-in mijoz", type: "CLIENT" },
          select: { id: true },
        });
        if (walkIn && walkIn.id === client.id) {
          throw new ApiError(
            "Qarzga sotish uchun aniq mijozni tanlang (Mehmon mijozga qarz yozib bo'lmaydi)",
            422,
            "WALKIN_CREDIT"
          );
        }
        await assertCreditLimit(tx, client.id, debt, "UZS");
      }

      const products = await tx.catalogProduct.findMany({
        where: { id: { in: [...new Set(body.items.map((it) => it.catalogProductId))] } },
        select: { id: true, unitType: true },
      });
      const unitOf = new Map(products.map((p) => [p.id, p.unitType]));
      // Sotuvchi - kassada turgan xodim (hisobot «TOP sotuvchi» shundan)
      const seller = await tx.employee.findUnique({
        where: { userId: session.id },
        select: { counterpartyId: true },
      });
      await assertStockAvailable(
        tx,
        body.items.map((it) => ({ catalogProductId: it.catalogProductId, qty: it.quantity, name: it.productName }))
      );
      const order = await tx.order.create({
        data: {
          orderNumber: generateOrderNumber("PS"),
          idempotencyKey: body.idempotencyKey ?? null,
          type: "POS",
          status: "YAKUNLANDI",
          orderCurrency: "UZS",
          clientId: client.id,
          clientNameSnapshot: client.name,
          clientPhoneSnapshot: client.phone,
          sellerEmployeeId: seller?.counterpartyId,
          // Chegirma oddiy buyurtmalardagidek: foiz (bo'lsa) va so'm summasi
          discountPercent: t.discountPercent,
          discountAmount: t.discount,
          agreedAmount: total,
          paidAmount: paid,
          paymentType: debt <= 0 ? "FULL" : paid > 0 ? "PARTIAL" : "DEFERRED",
          items: {
            create: body.items.map((it) => ({
              catalogProductId: it.catalogProductId,
              productNameSnapshot: it.productName,
              quantity: it.quantity,
              unitType: unitOf.get(it.catalogProductId),
              unitPrice: it.unitPrice,
            })),
          },
        },
      });
      // To'lov: har bir hisob uchun alohida qator. Naqd kassaga CASH_IN, bank/karta - BANK_IN
      for (const l of lines) {
        const account = accOf.get(l.accountId)!;
        await tx.payment.create({
          data: {
            type: txTypeFor(account.type, "IN"),
            accountId: account.id,
            amount: l.amount,
            currency: "UZS",
            sourceType: "ORDER",
            sourceId: order.id,
            sourceLabel: order.orderNumber,
            orderId: order.id,
            counterpartyId: client.id,
            counterpartyNameSnapshot: client.name,
            description: `POS sotuv - ${order.orderNumber}`,
            createdById: session.id,
          },
        });
        await tx.account.update({
          where: { id: account.id },
          data: { balanceCache: { increment: l.amount } },
        });
      }
      // Tovar ombordan darhol chiqadi (avval umuman ayirilmasdi)
      const stock = await consumeForOrder(
        tx,
        order.id,
        "SALE",
        body.items.map((it) => ({ catalogProductId: it.catalogProductId, qty: it.quantity, name: it.productName })),
        session.id
      );
      return { order, warning: shortageText(stock.shortages) };
    });
    }

    const company = await prisma.setting.findUnique({ where: { key: "company_info" } });
    const info = (company?.value as CompanyInfo | null) ?? {};
    const receipt = {
      shopName: info.name ?? "",
      shopPhone: info.phone ?? "",
      shopAddress: info.address ?? "",
      orderId: result.order.id,
      orderNumber: result.order.orderNumber,
      createdAt: result.order.createdAt.toISOString(),
      clientName: result.order.clientNameSnapshot ?? "",
      items: body.items.map((it) => ({
        name: it.productName,
        quantity: it.quantity,
        unitPrice: it.unitPrice,
      })),
      subtotal: t.subtotal,
      discount: t.discount,
      discountPercent: t.discountPercent,
      total,
      payments: lines.map((l) => ({ account: accOf.get(l.accountId)!.name, amount: l.amount })),
      paid,
      debt,
    };

    return jsonOk({ order: result.order, warning: result.warning, receipt });
  } catch (e) {
    return handleError(e);
  }
}
