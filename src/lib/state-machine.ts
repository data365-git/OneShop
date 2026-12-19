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
export const MANUFACTURING_FLOW: OrderStatus[] = [
  "PROPOSAL",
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
