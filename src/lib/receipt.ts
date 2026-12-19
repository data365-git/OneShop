// Kirimni tasdiqlash: bitta tranzaksiyada partiyalar (tannarxga xarajat
// taqsimlangan), ta'minotchi qarzi va kassadan to'lov. Oddiy kirim
// (/api/inventory-lots, /api/receipts) va zakaz bo'yicha kirim
// (receivePurchaseOrder) ikkalasi shu yerdan o'tadi - qoidalar bir xil.

import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { ApiError } from "@/lib/api";
import { receiveLot, STOCK_REASON } from "@/lib/stock";
import { addSupplierLotDebt, latestUsdRate, recordReceiptPayment } from "@/lib/finance";
import {
  allocateExtras,
  checkSupplierPayment,
  landedUnitCost,
  sumGoods,
  type RCurrency,
} from "@/lib/receipt-core";

type Tx = Prisma.TransactionClient;

export const PURCHASE_CATEGORY = "Tovar xaridi (kirim)";
export const EXTRA_CATEGORY = "Kirim xarajatlari (logistika, bojxona)";

const Currency = z.enum(["UZS", "USD", "EUR", "RUB"]);
export const ExtraSchema = z.object({
  amount: z.number().finite().positive("Xarajat summasi 0 dan katta bo'lsin").max(1_000_000_000_000),
  currency: Currency.default("UZS"),
  note: z.string().trim().max(200).nullish(),
});
export const PaymentSchema = z.object({
  accountId: z.string().min(1, "Hisobni tanlang"),
  /** Yetkazib beruvchiga to'langan summa (hisob valyutasida) */
  amount: z.number().finite().min(0).max(1_000_000_000_000).default(0),
  /** Qo'shimcha xarajatlar ham shu hisobdan to'landimi */
  extrasPaid: z.boolean().default(false),
});
export type ReceiptExtra = z.infer<typeof ExtraSchema>;
export type ReceiptPayment = z.infer<typeof PaymentSchema>;

async function rateOfFactory(currencies: RCurrency[]) {
  const rates = new Map<RCurrency, number>();
  for (const c of new Set(currencies)) {
    if (c === "USD") continue;
    const r = await latestUsdRate(c);
    if (r) rates.set(c, r);
  }
  return (c: RCurrency) => rates.get(c) ?? null;
}

/** Xarajatni taqsimlash (xato bo'lsa ApiError) */
export async function allocateForReceipt(
  lines: { qty: number; cost: number | null; currency: RCurrency }[],
  extras: ReceiptExtra[]
): Promise<number[]> {
  if (extras.length === 0) return lines.map(() => 0);
  const rateOf = await rateOfFactory([...lines.map((l) => l.currency), ...extras.map((e) => e.currency as RCurrency)]);
  try {
    return allocateExtras(lines, extras as { amount: number; currency: RCurrency }[], rateOf).perUnit;
  } catch (e) {
    throw new ApiError((e as Error).message, 422, "RATE_MISSING");
  }
}

export interface FinishedLot {
  lotId: string;
  label: string;
  qty: number;
  baseCost: number | null;
  currency: RCurrency;
}

/**
 * Partiyalar yaratilgandan keyin: har partiya uchun qarz (asl narx x miqdor),
 * so'ng to'lov va xarajat chiqimlari. Ogohlantirishlar qaytadi.
 */
export async function applyReceiptFinance(
  tx: Tx,
  input: {
    userId?: string;
    supplierId: string | null;
    lots: FinishedLot[];
    extras: ReceiptExtra[];
    payment?: ReceiptPayment | null;
    docLabel: string;
    sourceId: string;
  }
): Promise<string[]> {
  const warnings: string[] = [];
  const { supplierId, payment } = input;

  // To'lovni oldindan tekshirish (qarz yozilmasidan oldin)
  let account: { id: string; currency: RCurrency } | null = null;
  if (payment && (payment.amount > 0 || (payment.extrasPaid && input.extras.length > 0))) {
    const a = await tx.account.findUnique({ where: { id: payment.accountId }, select: { id: true, currency: true } });
    if (!a) throw new ApiError("Hisob topilmadi", 404, "ACCOUNT_NOT_FOUND");
    account = { id: a.id, currency: a.currency as RCurrency };
    const goods = sumGoods(input.lots.map((l) => ({ qty: l.qty, cost: l.baseCost, currency: l.currency })));
    const err = checkSupplierPayment({
      goodsTotals: goods,
      paid: payment.amount,
      accountCurrency: account.currency,
      hasSupplier: !!supplierId,
    });
    if (err) throw new ApiError(err, 422, "PAYMENT_INVALID");
    if (payment.extrasPaid) {
      const bad = input.extras.find((e) => e.currency !== account!.currency);
      if (bad) {
        throw new ApiError(
          `Xarajat ${bad.currency}da, hisob ${account.currency}da - xarajatni to'langan deb belgilash uchun valyutasi mos hisob tanlang`,
          422,
          "PAYMENT_INVALID"
        );
      }
    }
  }

  // Ta'minotchi qarzi: tovar qiymati (xarajat ta'minotchiga qarz emas)
  if (supplierId) {
    for (const l of input.lots) {
      if (!l.baseCost || l.baseCost <= 0) continue;
      const w = await addSupplierLotDebt(tx, {
        supplierId,
        lotId: l.lotId,
        amount: l.qty * l.baseCost,
        currency: l.currency,
        userId: input.userId,
        label: l.label,
      });
      if (w) warnings.push(w);
    }
  }

  if (account && payment) {
    if (payment.amount > 0) {
      const r = await recordReceiptPayment(tx, {
        userId: input.userId,
        accountId: account.id,
        amount: payment.amount,
        counterpartyId: supplierId,
        categoryName: PURCHASE_CATEGORY,
        description: `Kirim to'lovi: ${input.docLabel}`,
        sourceId: input.sourceId,
        sourceLabel: input.docLabel,
      });
      warnings.push(...r.warnings);
    }
    if (payment.extrasPaid) {
      for (const e of input.extras) {
        const r = await recordReceiptPayment(tx, {
          userId: input.userId,
          accountId: account.id,
          amount: e.amount,
          counterpartyId: null,
          categoryName: EXTRA_CATEGORY,
          description: `Kirim xarajati${e.note ? ` (${e.note})` : ""}: ${input.docLabel}`,
          sourceId: input.sourceId,
          sourceLabel: input.docLabel,
        });
        warnings.push(...r.warnings);
      }
    }
  }
  return [...new Set(warnings)];
}

export interface PostLine {
  catalogProductId: string;
  qty: number;
  cost?: number | null;
  costCurrency: RCurrency;
  price?: number | null;
}

/** Oddiy (zakazsiz) kirimni tasdiqlash: tx ichida chaqiriladi */
export async function postReceipt(
  tx: Tx,
  input: {
    warehouseId: string;
    supplierId?: string | null;
    invoiceNo?: string | null;
    purchaseDate?: Date | null;
    lines: PostLine[];
    extras?: ReceiptExtra[];
    payment?: ReceiptPayment | null;
    docLabel: string;
    sourceId: string;
  },
  userId?: string
): Promise<{ lots: { id: string; catalogProductId: string }[]; warnings: string[] }> {
  const extras = input.extras ?? [];
  const perUnit = await allocateForReceipt(
    input.lines.map((l) => ({ qty: l.qty, cost: l.cost ?? null, currency: l.costCurrency })),
    extras
  );
  const products = await tx.catalogProduct.findMany({
    where: { id: { in: input.lines.map((l) => l.catalogProductId) } },
    select: { id: true, name: true, unitType: true, status: true },
  });
  const lots: { id: string; catalogProductId: string }[] = [];
  const finished: FinishedLot[] = [];
  for (let i = 0; i < input.lines.length; i++) {
    const l = input.lines[i]!;
    const p = products.find((x) => x.id === l.catalogProductId);
    if (!p) throw new ApiError("Mahsulot topilmadi", 404, "NOT_FOUND");
    if (p.status !== "active") throw new ApiError(`"${p.name}" arxivda - avval tiklang`, 409, "ARCHIVED");
    const base = l.cost ?? null;
    const landed = landedUnitCost(base, perUnit[i]!);
    const lot = await receiveLot(
      tx,
      {
        catalogProductId: p.id,
        warehouseId: input.warehouseId,
        qty: l.qty,
        unitType: p.unitType,
        cost: landed,
        costCurrency: l.costCurrency,
        supplierId: input.supplierId || null,
        invoiceNo: input.invoiceNo || null,
        purchaseDate: input.purchaseDate ?? null,
      },
      userId,
      STOCK_REASON.RECEIPT
    );
    await tx.inventoryLot.update({
      where: { id: lot.id },
      data: {
        ...(l.price != null ? { price: l.price } : {}),
        ...(base != null ? { baseCost: base, extraCostPerUnit: perUnit[i]! } : {}),
      },
    });
    lots.push({ id: lot.id, catalogProductId: p.id });
    finished.push({
      lotId: lot.id,
      label: `${p.name} +${l.qty}${input.invoiceNo ? `, ${input.invoiceNo}` : ""}`,
      qty: l.qty,
      baseCost: base,
      currency: l.costCurrency,
    });
  }
  const warnings = await applyReceiptFinance(tx, {
    userId,
    supplierId: input.supplierId || null,
    lots: finished,
    extras,
    payment: input.payment,
    docLabel: input.docLabel,
    sourceId: input.sourceId,
  });
  return { lots, warnings };
}
