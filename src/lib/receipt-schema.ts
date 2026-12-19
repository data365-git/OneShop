import { z } from "zod";
import { ExtraSchema, PaymentSchema } from "@/lib/receipt";

const Currency = z.enum(["UZS", "USD", "EUR", "RUB"]);

const Line = z.object({
  catalogProductId: z.string().min(1, "Mahsulotni tanlang"),
  qty: z.number().positive("Miqdor 0 dan katta bo'lsin"),
  cost: z.number().min(0, "Tannarx manfiy bo'lishi mumkin emas").nullish(),
  costCurrency: Currency.default("UZS"),
  price: z.number().min(0).nullish(),
});

/** Qoralamada hamma narsa ixtiyoriy (hali to'ldirilmagan bo'lishi mumkin) */
const DraftLine = z.object({
  catalogProductId: z.string().default(""),
  qty: z.number().min(0).nullish(),
  cost: z.number().min(0).nullish(),
  costCurrency: Currency.default("UZS"),
});

const common = {
  supplierId: z.string().nullish(),
  invoiceNo: z.string().trim().max(60).nullish(),
  purchaseDate: z.string().nullish(),
  extras: z.array(ExtraSchema).max(10).default([]),
  payment: PaymentSchema.nullish(),
};

export const ReceiptPostSchema = z.object({
  warehouseId: z.string().min(1, "Omborni tanlang"),
  lines: z.array(Line).min(1, "Kamida bitta mahsulot qo'shing").max(100),
  ...common,
});
export type ReceiptPostInput = z.infer<typeof ReceiptPostSchema>;

export const ReceiptDraftSchema = z.object({
  warehouseId: z.string().nullish(),
  lines: z.array(DraftLine).max(100).default([]),
  ...common,
});
export type ReceiptDraftInput = z.infer<typeof ReceiptDraftSchema>;
