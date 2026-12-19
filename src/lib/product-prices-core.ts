// Narx turlari: sof qoidalar (bazaga murojaat yo'q - testlanadi).
// DONA <-> CatalogProduct.basePrice, MINIMAL <-> CatalogProduct.minPrice sinxron.

export const PRICE_KEY_DONA = "DONA";
export const PRICE_KEY_MINIMAL = "MINIMAL";
export const PRICE_KEY_ULGURJI = "ULGURJI";

export type PriceMap = Record<string, number | null | undefined>;

/** Narx turining "tarix" maydoni nomi: eski basePrice/minPrice tarixi buzilmasin */
export function historyField(key: string): string {
  if (key === PRICE_KEY_DONA) return "basePrice";
  if (key === PRICE_KEY_MINIMAL) return "minPrice";
  return `price:${key}`;
}

export function historyFieldLabel(field: string, typeNames: Record<string, string> = {}): string {
  if (field === "basePrice") return typeNames[PRICE_KEY_DONA] ?? "Dona narxi";
  if (field === "minPrice") return typeNames[PRICE_KEY_MINIMAL] ?? "Minimal narx";
  if (field === "baseCost") return "Tannarx";
  if (field.startsWith("price:")) {
    const k = field.slice(6);
    return typeNames[k] ?? k;
  }
  return field;
}

/**
 * Narxlar to'plamini tekshiradi. Manfiy bo'lmasin, Minimal narx boshqa
 * narx turlaridan baland bo'lmasin (aks holda "eng past narx" ma'nosiz).
 * Xato matni yoki null qaytaradi.
 */
export function validatePrices(map: PriceMap, names: Record<string, string> = {}): string | null {
  for (const [k, v] of Object.entries(map)) {
    if (v == null) continue;
    if (!Number.isFinite(v) || v < 0) return `${names[k] ?? k}: narx manfiy bo'lmagan son bo'lsin`;
  }
  const min = map[PRICE_KEY_MINIMAL];
  if (min != null && min > 0) {
    for (const [k, v] of Object.entries(map)) {
      if (k === PRICE_KEY_MINIMAL || v == null || v <= 0) continue;
      if (min > v) {
        return `Minimal narx (${min}) "${names[k] ?? k}" narxidan (${v}) baland bo'lishi mumkin emas`;
      }
    }
  }
  return null;
}

/** Faqat UZS <-> USD o'tkaziladi; boshqa juftlik uchun null (solishtirib bo'lmaydi) */
export function convertPrice(amount: number, from: string, to: string, rate: number): number | null {
  if (from === to) return amount;
  if (!(rate > 0)) return null;
  if (from === "UZS" && to === "USD") return Math.round((amount / rate) * 100) / 100;
  if (from === "USD" && to === "UZS") return Math.round(amount * rate);
  return null;
}

export interface MinCheck {
  below: boolean;
  /** Minimal narx buyurtma valyutasida (solishtirib bo'lmasa null) */
  min: number | null;
}

/** Kiritilgan narx eng past (minimal) narxdan pastmi? */
export function checkMinimum(
  unitPrice: number,
  orderCurrency: string,
  minimal: { price: number; currency: string } | null | undefined,
  rate: number
): MinCheck {
  if (!minimal || !(minimal.price > 0)) return { below: false, min: null };
  const min = convertPrice(minimal.price, minimal.currency, orderCurrency, rate);
  if (min == null) return { below: false, min: null };
  return { below: unitPrice + 0.01 < min, min };
}

export interface PriceChange {
  key: string;
  oldValue: number | null;
  newValue: number | null;
}

/** Yuborilgan narxlar va hozirgi narxlar farqi (faqat haqiqatda o'zgarganlar) */
export function diffPrices(current: PriceMap, next: PriceMap): PriceChange[] {
  const out: PriceChange[] = [];
  for (const [key, nv] of Object.entries(next)) {
    if (nv === undefined) continue;
    const ov = current[key] ?? null;
    const n = nv ?? null;
    if (ov !== n) out.push({ key, oldValue: ov, newValue: n });
  }
  return out;
}

export const PRICE_EDIT_PERMISSION = "catalog.price_edit";
export const PRICE_EDIT_DENIED = "Narxni o'zgartirish uchun ruxsat yo'q - rahbardan so'rang (ruxsat: Katalog - narx o'zgartirish)";

export const MIN_PRICE_MSG = (name: string, price: number, min: number, cur: string) =>
  `"${name}": narx ${price} ${cur} minimal narxdan (${min} ${cur}) past. Rahbar ruxsat bergandagina saqlanadi`;
