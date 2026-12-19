// Tahrirdan keyin jami to'langandan kam bo'lib qolsa: ortiqcha qism hisoblarga qaytariladi
// yoki avans sifatida qoladi. Sof funksiya - server va testlar uchun.

export interface AccountNet {
  accountId: string;
  /** Shu hisobga buyurtma uchun kirgan sof summa (kirim - oldingi qaytarishlar) */
  net: number;
  currency: string;
}

export interface RefundPlan {
  plan: { accountId: string; amount: number }[];
  /** Hisoblar yetmagan (yoki valyuta mos emas) qism */
  uncovered: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Ortiqcha summani hisoblar bo'yicha taqsimlaydi (ro'yxat tartibida, har hisobdan sof kirimidan ko'p emas).
 * Faqat buyurtma valyutasidagi hisoblar hisobga olinadi.
 */
export function planOverpayRefund(excess: number, accounts: AccountNet[], orderCurrency: string): RefundPlan {
  let left = round2(Math.max(excess, 0));
  const plan: { accountId: string; amount: number }[] = [];
  for (const a of accounts) {
    if (left <= 0.009) break;
    if (a.currency !== orderCurrency || a.net <= 0.009) continue;
    const take = round2(Math.min(left, a.net));
    plan.push({ accountId: a.accountId, amount: take });
    left = round2(left - take);
  }
  return { plan, uncovered: left > 0.009 ? left : 0 };
}

/** Tahrirdan keyin ortiqcha to'lov summasi (yo'q bo'lsa 0) */
export function overpaidAmount(newTotal: number, paid: number): number {
  const d = round2(paid - newTotal);
  return d > 0.009 ? d : 0;
}
