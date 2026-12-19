import type { OrderStatus, OrderType } from "@prisma/client";

// Retail / Wholesale pipeline (Isell'ning haqiqiy bosqichlariga moslashtirildi
// — so'rov/maslahat/narx bosqichlari CRM-lead darajasida, buyurtma tizimga
// "Buyurtma olindi"dan boshlab kiritiladi).
export const RETAIL_FLOW: OrderStatus[] = [
  "BUYURTMA_OLINDI",
  "YETKAZILMOQDA",
  "YAKUNLANDI",
];

// Manufacturing pipeline (Beltech-derived)
// OS-162: "Taklif" (PROPOSAL) CRM qismi - bizda yo'q, oqimdan chiqarildi. Eski
// PROPOSAL buyurtmalar ma'lumot sifatida qoladi: ularni "Yangi"ga o'tkazish mumkin.
export const MANUFACTURING_FLOW: OrderStatus[] = [
  "NEW",
  "PROCESSING",
  "READY",
  "DELIVERED",
];

const TERMINAL: OrderStatus[] = ["CANCELLED"];

// Kanban board uchun — ikkala pipeline'ning barcha bosqichlari + bekor
// qilingan, mantiqiy tartibda (chakana/ulgurji oldin, keyin ishlab
// chiqarish, oxirida bekor qilingan).
export const ALL_STAGES_ORDERED: OrderStatus[] = [
  ...RETAIL_FLOW,
  ...MANUFACTURING_FLOW,
  ...TERMINAL,
];

export function stagesFor(type: OrderType): OrderStatus[] {
  switch (type) {
    case "MANUFACTURING":
      return MANUFACTURING_FLOW;
    case "POS":
      // Kassa sotuvi bitta bosqichli: sotilgan zahoti "Yakunlandi". Faqat
      // qaytarish (bekor qilish) mumkin.
      return ["YAKUNLANDI"];
    case "RETAIL":
    case "WHOLESALE":
    default:
      return RETAIL_FLOW;
  }
}

export function allowedTransitions(
  type: OrderType,
  from: OrderStatus
): OrderStatus[] {
  const flow = stagesFor(type);
  // Bekor qilingan buyurtmani qayta tiklash: oqimning birinchi bosqichiga
  // (pul qaytarilgan, ombor qaytgan - qayta tiklangach to'lov qaytadan
  // olinadi). Kassa sotuvi qaytarilgach tiklanmaydi.
  if (TERMINAL.includes(from)) return type === "POS" ? [] : [flow[0]];
  const idx = flow.indexOf(from);
  if (idx === -1) return [flow[0], "CANCELLED"];
  const nexts: OrderStatus[] = [];
  if (idx + 1 < flow.length) nexts.push(flow[idx + 1]);
  if (idx > 0) nexts.push(flow[idx - 1]); // allow one step back
  nexts.push("CANCELLED");
  return nexts;
}

export function canTransition(
  type: OrderType,
  from: OrderStatus,
  to: OrderStatus
): boolean {
  return allowedTransitions(type, from).includes(to);
}

/**
 * "Aktiv" buyurtma - YAGONA ta'rif (bosh sahifa kartasi va Buyurtmalar
 * «Aktiv» filtri shu ro'yxatdan o'qiydi): tugallanmagan va bekor
 * qilinmagan har qanday buyurtma.
 */
export const DONE_STATUSES: OrderStatus[] = ["YAKUNLANDI", "DELIVERED", "CANCELLED"];
export const ACTIVE_ORDER_STATUSES: OrderStatus[] = (
  ["YANGI_SOROV", "MASLAHAT_BERILDI", "NARX_KELISHILDI", ...RETAIL_FLOW, ...MANUFACTURING_FLOW] as OrderStatus[]
).filter((s, i, a) => !DONE_STATUSES.includes(s) && a.indexOf(s) === i);

/**
 * Ombor qachon o'zgaradi (lib/stock.ts):
 *  - Chakana/ulgurji: tovar ombordan "Yetkazilmoqda"ga o'tganda chiqadi,
 *    "Buyurtma olindi"ga qaytsa yoki bekor qilinsa - qaytadi.
 *  - Ishlab chiqarish: xomashyo "Tayyor"ga kirganda ayiriladi va
 *    "Yetkazildi"da ham ayirilgan holda qoladi; undan oldingi bosqichga
 *    qaytsa yoki bekor qilinsa - qaytadi.
 *  - Kassa (POS): sotuv paytida darhol chiqadi, bekor qilinsa qaytadi.
 */
const SALE_SHIPPED: OrderStatus[] = ["YETKAZILMOQDA", "YAKUNLANDI"];
const BOM_CONSUMED: OrderStatus[] = ["READY", "DELIVERED"];

export function stockEffect(
  type: OrderType,
  from: OrderStatus,
  to: OrderStatus
): { kind: "SALE" | "BOM"; action: "consume" | "restore" } | null {
  if (type === "MANUFACTURING") {
    const was = BOM_CONSUMED.includes(from);
    const now = BOM_CONSUMED.includes(to);
    if (!was && now) return { kind: "BOM", action: "consume" };
    if (was && !now) return { kind: "BOM", action: "restore" };
    return null;
  }
  // POS ham, chakana ham: YAKUNLANDI "chiqib ketgan" hisoblanadi
  const was = SALE_SHIPPED.includes(from);
  const now = SALE_SHIPPED.includes(to);
  if (!was && now) return { kind: "SALE", action: "consume" };
  if (was && !now) return { kind: "SALE", action: "restore" };
  return null;
}

/**
 * OS-162: CRM (lead) bosqichlari va "Taklif" - mijozda CRM bo'limi yo'q. Ma'lumot
 * o'chmaydi, faqat doskada va sozlamada sukut bo'yicha yashiriladi (OrderStage.hidden).
 */
export const LEGACY_HIDDEN_STATUSES: OrderStatus[] = [
  "YANGI_SOROV",
  "MASLAHAT_BERILDI",
  "NARX_KELISHILDI",
  "PROPOSAL",
];

// ---------------------------------------------------------------------------
// To'lov holati va bosqich (OS-182, OS-209). Ikki alohida o'q: to'lov va bosqich.
// Buyurtma yetkaziladi va YAKUNLANADI, qolgan qarz mijoz kartochkasi va qarzdorlar
// ro'yxatida yuradi (mijoz uchrashuvi). Shuning uchun qoida TAQIQ emas, OGOHLANTIRISH:
//
//  | o'tish                        | to'lanmagan qoldiq bor            |
//  |-------------------------------|-----------------------------------|
//  | tayyorlash, yo'lda, Yetkazildi| tekshirilmaydi (o'tadi)           |
//  | Yakunlandi                    | tasdiq kerak (acknowledgeDebt)    |
//  | qoldiq nol                    | tasdiq so'ralmaydi                |
//  | Kassa (POS) bir martalik sotuv| o'zgarishsiz, tekshirilmaydi      |
//
// Telegram haydovchi "Yetkazdim" tugmasi ham to'lovni tekshirmaydi.
// ---------------------------------------------------------------------------

const EPS = 0.009;

export interface PaymentFacts {
  /** Kelishilgan jami summa (agreedAmount); yo'q bo'lsa 0 */
  total: number;
  paid: number;
}

export function debtOf(f: PaymentFacts): number {
  return Math.max(0, (f.total ?? 0) - (f.paid ?? 0));
}

/** To'liq to'langanmi: summa 0 dan katta va qarz qolmagan */
export function isFullyPaid(f: PaymentFacts): boolean {
  return (f.total ?? 0) > EPS && debtOf(f) <= EPS;
}

/**
 * "Yakunlandi"ga o'tishda to'lanmagan qoldiq (tasdiq kerak bo'ladigan summa).
 * 0 - tasdiq kerak emas (qoldiq yo'q, boshqa bosqich yoki kassa sotuvi).
 */
export function debtToAcknowledge(type: OrderType, to: OrderStatus, f: PaymentFacts): number {
  if (type === "POS" || to !== "YAKUNLANDI") return 0;
  const debt = debtOf(f);
  return debt > EPS ? debt : 0;
}

function fmtDebt(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

/** Tasdiq oynasi matni (UI) - `unit`: valyuta belgisi ("so'm", "$") */
export function debtConfirmText(debt: number, unit = "so'm"): string {
  return `To'lanmagan qoldiq: ${fmtDebt(debt)} ${unit}. Baribir yakunlaysizmi? Qoldiq mijoz qarzida qoladi.`;
}

/** Server xabari (409 DEBT_NOT_ACKNOWLEDGED) */
export function debtNotAcknowledgedText(debt: number, unit = "so'm"): string {
  return `${debtConfirmText(debt, unit)} Davom etish uchun tasdiqlang (acknowledgeDebt).`;
}

/** Tarix/audit yozuvi */
export function debtHistoryNote(debt: number, unit = "so'm"): string {
  return `qarz bilan yakunlandi, qoldiq ${fmtDebt(debt)} ${unit}`;
}

/**
 * OS-209: to'liq to'langan, lekin hali tayyorlashga o'tmagan buyurtma uchun TAKLIF
 * (avtomatik o'tkazish YO'Q - tugmani ruxsatli xodim bosadi). Qaytariladigan bosqich -
 * state-machine bo'yicha ruxsat etilgan keyingi "tayyorlash" bosqichi, yo'q bo'lsa null.
 *  - Ishlab chiqarish: Yangi -> Ishlanmoqda
 *  - Chakana/ulgurji: eski CRM bosqichlari (Yangi so'rov...) -> Buyurtma olindi
 *  - Kassa va yakunlangan/bekor qilingan buyurtmaga taklif yo'q.
 */
export function suggestPrepare(
  type: OrderType,
  status: OrderStatus,
  f: PaymentFacts
): OrderStatus | null {
  if (type === "POS" || !isFullyPaid(f)) return null;
  let target: OrderStatus | null = null;
  if (type === "MANUFACTURING") {
    if (status === "NEW") target = "PROCESSING";
  } else if (!RETAIL_FLOW.includes(status) && status !== "CANCELLED") {
    target = RETAIL_FLOW[0];
  }
  if (!target) return null;
  return canTransition(type, status, target) ? target : null;
}
