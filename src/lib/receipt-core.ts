// Kirim hisob-kitoblari (sof funksiyalar, bazasiz): qo'shimcha xarajatni
// tannarxga taqsimlash va to'lov/qarz bo'linishi.

export type RCurrency = "UZS" | "USD" | "EUR" | "RUB";

export interface RLine {
  qty: number;
  cost: number | null;
  currency: RCurrency;
}
export interface RExtra {
  amount: number;
  currency: RCurrency;
  note?: string | null;
}

const r6 = (n: number) => Math.round(n * 1e6) / 1e6;
export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Qo'shimcha xarajatlarni (logistika, bojxona, yuk tushirish) mahsulot
 * qiymatiga (miqdor x tannarx) mutanosib taqsimlaydi. Natija - har qator
 * uchun BIRLIK boshiga qo'shiladigan summa, qatorning o'z valyutasida.
 *
 * Hamma narsa bir valyutada bo'lsa kurs kerak emas. Aralash valyutada
 * `rateOf(cur)` = 1 USD necha `cur`; kurs yo'q bo'lsa xato.
 * Hamma qatorning tannarxi 0/bo'sh bo'lsa - miqdorga qarab taqsimlanadi.
 */
export function allocateExtras(
  lines: RLine[],
  extras: RExtra[],
  rateOf: (cur: RCurrency) => number | null = () => null
): { perUnit: number[]; total: number } {
  const active = extras.filter((e) => e.amount > 0);
  if (lines.length === 0 || active.length === 0) return { perUnit: lines.map(() => 0), total: 0 };

  const currencies = new Set<RCurrency>([...lines.map((l) => l.currency), ...active.map((e) => e.currency)]);
  const single = currencies.size === 1;
  const rate = (c: RCurrency): number => {
    if (single) return 1;
    if (c === "USD") return 1;
    const r = rateOf(c);
    if (!r || !(r > 0)) throw new Error(`${c} kursi topilmadi - xarajat va mahsulot valyutasi bir xil bo'lsin yoki kursni kiriting`);
    return r;
  };

  // Hammasi umumiy birlikda (USD yoki yagona valyuta)
  const common = (amount: number, c: RCurrency) => amount / rate(c);
  const extraTotal = active.reduce((s, e) => s + common(e.amount, e.currency), 0);
  const values = lines.map((l) => common(l.qty * (l.cost ?? 0), l.currency));
  const valueSum = values.reduce((s, v) => s + v, 0);
  const weights = valueSum > 0 ? values : lines.map((l) => l.qty);
  const wSum = weights.reduce((s, v) => s + v, 0);

  const perUnit = lines.map((l, i) => {
    if (!(l.qty > 0) || wSum <= 0) return 0;
    const share = (extraTotal * weights[i]) / wSum; // umumiy birlikda
    return r6((share * rate(l.currency)) / l.qty);
  });
  return { perUnit, total: r6(extraTotal) };
}

/** Birlik tannarxi: asl narx + taqsimlangan xarajat. Narx kiritilmagan bo'lsa - null (xarajat qo'shilmaydi) */
export function landedUnitCost(base: number | null, extraPerUnit: number): number | null {
  if (base == null) return null;
  return r6(base + extraPerUnit);
}

/**
 * Ta'minotchi bilan hisob: tovar qiymati (qarz) va to'langan summa.
 * Xato matni yoki null. Faqat bir valyutali tovarda summani taqqoslaydi.
 */
export function checkSupplierPayment(opts: {
  goodsTotals: Partial<Record<RCurrency, number>>;
  paid: number;
  accountCurrency: RCurrency;
  hasSupplier: boolean;
}): string | null {
  if (!(opts.paid > 0)) return null;
  if (!opts.hasSupplier) return "To'langan summa bo'lsa yetkazib beruvchini tanlang";
  const cur = Object.keys(opts.goodsTotals) as RCurrency[];
  if (cur.length > 1) return "Bir kirimda bir necha valyuta bo'lsa to'lovni alohida (Moliya) orqali kiriting";
  if (cur.length === 1) {
    if (cur[0] !== opts.accountCurrency) {
      return `Hisob valyutasi (${opts.accountCurrency}) kirim valyutasi (${cur[0]}) bilan bir xil bo'lsin`;
    }
    const total = round2(opts.goodsTotals[cur[0]] ?? 0);
    if (opts.paid - total > 0.009) {
      return `To'langan summa (${opts.paid.toLocaleString("ru-RU")}) tovar jamidan (${total.toLocaleString("ru-RU")}) ko'p bo'lmasin`;
    }
  }
  return null;
}

/** Qarz qoldig'i = tovar jami - to'langan (bir valyutada). */
export function debtLeft(goodsTotal: number, paid: number): number {
  return Math.max(0, round2(goodsTotal - paid));
}

export function sumGoods(lines: RLine[]): Partial<Record<RCurrency, number>> {
  const out: Partial<Record<RCurrency, number>> = {};
  for (const l of lines) {
    const v = l.qty * (l.cost ?? 0);
    if (v > 0) out[l.currency] = round2((out[l.currency] ?? 0) + v);
  }
  return out;
}
