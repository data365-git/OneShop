// Kassa (POS) sotuvining sof hisobi: chegirma, to'lov qatorlari, qarz.
// Server (api/pos/checkout) ham, brauzer (pos/client) ham shu fayldan foydalanadi.

import { computeTotals } from "@/app/api/orders/calc";

export type PosDiscountMode = "AMOUNT" | "PERCENT";

export const MAX_POS_PAYMENTS = 3;

export interface PosTotals {
  subtotal: number;
  /** Chegirma summasi (so'm) */
  discount: number;
  /** Faqat foizli rejimda; aks holda 0 */
  discountPercent: number;
  total: number;
  /** Chegirma kiritilgan qiymati joiz emas (summadan katta / foiz > 100 / manfiy) */
  invalid: string | null;
}

export function posTotals(
  items: { quantity: number; unitPrice: number }[],
  mode: PosDiscountMode,
  value: number
): PosTotals {
  const v = Number.isFinite(value) ? value : 0;
  const subtotal = items.reduce((s, it) => s + it.quantity * it.unitPrice, 0);
  let invalid: string | null = null;
  if (v < 0) invalid = "Chegirma manfiy bo'lmaydi";
  else if (mode === "PERCENT" && v > 100) invalid = "Chegirma foizi 100 dan oshmasin";
  else if (mode === "AMOUNT" && v > subtotal + 0.009) invalid = "Chegirma mahsulotlar summasidan katta bo'lmasin";
  const pct = mode === "PERCENT" ? Math.max(0, Math.min(v, 100)) : 0;
  const t = computeTotals({
    items,
    discountPercent: pct,
    discountAmount: mode === "AMOUNT" ? Math.max(0, v) : 0,
  });
  // Foizli chegirma butun so'mga yaxlitlanadi (kassada tiyin yo'q)
  const discount = mode === "PERCENT" ? Math.min(Math.round(t.discount), subtotal) : t.discount;
  return { subtotal, discount, discountPercent: pct, total: subtotal - discount, invalid };
}

export interface PaymentSplit {
  paid: number;
  /** Qarzga qoladigan qism (0 bo'lsa - to'liq to'langan) */
  debt: number;
  /** To'langan summa jamidan oshib ketdi */
  over: boolean;
}

export function splitPayments(total: number, amounts: number[]): PaymentSplit {
  const paid = amounts.reduce((s, a) => s + (a > 0 ? a : 0), 0);
  const diff = total - paid;
  return { paid, debt: diff > 0.009 ? diff : 0, over: diff < -0.009 };
}

/** Minimal narx so'mda: dollar narx kurs bilan o'giriladi; narx yo'q yoki kurs yo'q bo'lsa null (ogohlantirilmaydi) */
export function minPriceUzs(minPrice: number | null | undefined, currency: string, usdRate: number | null): number | null {
  if (!minPrice || minPrice <= 0) return null;
  if (currency === "UZS") return minPrice;
  if (currency === "USD" && usdRate) return Math.round(minPrice * usdRate);
  return null;
}

/** Kiritilgan narx minimaldan past (0 narx - hali kiritilmagan, ogohlantirilmaydi) */
export function isBelowMin(price: number, min: number | null): boolean {
  return min !== null && price > 0 && price < min;
}
