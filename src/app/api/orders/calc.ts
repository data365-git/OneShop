// Buyurtma summasini hisoblash - yaratish ham, tahrirlash ham, sahifalar ham
// bir xil formuladan foydalanadi: mahsulotlar -> chegirma -> QQS -> jami.

export interface TotalsInput {
  items: { quantity: number; unitPrice: number }[];
  discountPercent?: number;
  discountAmount?: number;
  taxRate?: number;
  taxAmount?: number;
}

export interface Totals {
  subtotal: number;
  discount: number;
  afterDiscount: number;
  tax: number;
  /** Bazaga yoziladigan QQS foizi (qat'iy summa berilsa - unga mos foiz) */
  taxRateStored: number;
  total: number;
}

export function computeTotals(i: TotalsInput): Totals {
  const subtotal = i.items.reduce((s, it) => s + it.quantity * it.unitPrice, 0);
  const pct = i.discountPercent ?? 0;
  const rawDiscount = pct > 0 ? (subtotal * pct) / 100 : (i.discountAmount ?? 0);
  // Chegirma mahsulotlar summasidan katta bo'lmasin - aks holda "Jami"
  // manfiy chiqib, mijozga biz qarzdor bo'lib qolamiz.
  const discount = Math.min(Math.max(rawDiscount, 0), subtotal);
  const afterDiscount = subtotal - discount;
  const rate = i.taxRate ?? 0;
  const flat = i.taxAmount ?? 0;
  const tax = rate > 0 ? (afterDiscount * rate) / 100 : flat;
  // Order jadvalida faqat foiz bor; qat'iy QQS summasi unga mos foiz sifatida
  // saqlanadi, shunda sahifada "Mahsulotlar - Chegirma + QQS = Jami" mos tushadi.
  const taxRateStored = rate > 0 ? rate : flat > 0 && afterDiscount > 0 ? (flat / afterDiscount) * 100 : 0;
  return { subtotal, discount, afterDiscount, tax, taxRateStored, total: afterDiscount + tax };
}

/** Qoldiq (qarz) - buyurtma valyutasida, manfiy bo'lmaydi */
export function remaining(total: number | null, paid: number): number {
  const d = (total ?? 0) - paid;
  return d > 0.009 ? d : 0;
}
