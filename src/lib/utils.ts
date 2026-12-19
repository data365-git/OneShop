import { type ClassValue, clsx } from "clsx";

export function cn(...inputs: ClassValue[]) {
  return clsx(inputs);
}

export function formatNumber(n: number | null | undefined): string {
  if (n === null || n === undefined || isNaN(n)) return "-";
  return new Intl.NumberFormat("ru-RU").format(n);
}

/**
 * Miqdor (dona, kg, metr): ortiqcha nolsiz va suzuvchi nuqta shovqinisiz.
 * 1.00000 -> 1, 0.30000000000000004 -> 0,3, "0012" -> 12, 1000 -> 1 000.
 * Buyurtma, ombor, kirim va hisobotlarda miqdorni faqat shu funksiya bilan ko'rsating.
 */
export function formatQty(value: number | string | null | undefined, maxDecimals = 4): string {
  if (value === null || value === undefined || value === "") return "-";
  const n = typeof value === "number" ? value : Number(String(value).replace(/\s/g, "").replace(",", "."));
  if (!Number.isFinite(n)) return "-";
  return new Intl.NumberFormat("ru-RU", { maximumFractionDigits: maxDecimals }).format(n === 0 ? 0 : n);
}

export function formatMoney(
  amount: number | null | undefined,
  currency: string = "UZS"
): string {
  if (amount === null || amount === undefined || isNaN(amount)) return "-";
  const sym = currency === "USD" ? "$" : currency === "EUR" ? "€" : currency === "RUB" ? "₽" : "";
  const suffix = currency === "UZS" ? " so'm" : "";
  // UZS — butun son, ru-RU (ming ajratuvchi bo'shliq). Boshqa valyutalar
  // ($/€/₽) — kasr qismi bo'lishi mumkin, shuning uchun en-US (vergul —
  // ming ajratuvchi, nuqta — kasr) ishlatiladi. Ikkalasiga ham ru-RU
  // ishlatilsa, $12.70 "$12,705" bo'lib ko'rinib, 1000 barobar katta
  // summadek noto'g'ri o'qilardi (ru-RU'da vergul kasr belgisi).
  const val =
    currency === "UZS"
      ? new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 }).format(amount)
      : new Intl.NumberFormat("en-US", {
          // Butun summa kasrsiz ($12), kasrli bo'lsa 2 xona ($12.50): "$12.00" kabi ortiqcha nol yo'q
          minimumFractionDigits: Number.isInteger(Math.round(amount * 100) / 100) ? 0 : 2,
          maximumFractionDigits: 2,
        }).format(amount);
  return `${sym}${val}${suffix}`;
}

/** Kartalar uchun: so'mda 1 mln dan katta summa qisqa ("100,1 mln so'm"), qolgani to'liq. To'liq summa title'da */
export function formatMoneyRounded(amount: number | null | undefined, currency: string = "UZS"): string {
  if (amount === null || amount === undefined || isNaN(amount) || currency !== "UZS") return formatMoney(amount, currency);
  const a = Math.abs(amount);
  const short = (d: number, unit: string) => `${+(amount / d).toFixed(1)} ${unit}`.replace(".", ",") + " so'm";
  if (a >= 1e12) return short(1e12, "trln");
  if (a >= 1e9) return short(1e9, "mlrd");
  if (a >= 1e6) return short(1e6, "mln");
  return formatMoney(amount, currency);
}

// Server UTC'da ishlaydi (Railway), lekin biznes O'zbekistonda —
// timeZone ko'rsatilmasa server vaqti (UTC) chiqib, soat 5 soatga
// noto'g'ri ko'rinadi (masalan 13:26 o'rniga 08:26).
const TASHKENT_TZ = "Asia/Tashkent";

export function formatDate(date: Date | string | null | undefined): string {
  if (!date) return "-";
  // ru-RU - "24.10.2026" (uz-UZ "24/10/2026" beradi, dizayn bo'yicha nuqta)
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: TASHKENT_TZ,
  }).format(new Date(date));
}

export function formatDateTime(date: Date | string | null | undefined): string {
  if (!date) return "-";
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: TASHKENT_TZ,
  })
    .format(new Date(date))
    .replace(",", "");
}

export function generateOrderNumber(prefix = "BZ"): string {
  const now = new Date();
  const y = now.getFullYear().toString().slice(2);
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `${prefix}-${y}${m}${d}-${rand}`;
}

export function relativeTime(date: Date | string | null | undefined): string {
  if (!date) return "-";
  const d = new Date(date);
  const diff = Date.now() - d.getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return "hozir";
  if (min < 60) return `${min} daqiqa oldin`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} soat oldin`;
  const days = Math.floor(h / 24);
  if (days < 7) return `${days} kun oldin`;
  return formatDate(d);
}

// Telefon raqami: "+998955678901" -> "+998 95 567 89 01". Tanilmagan
// ko'rinishdagi raqam o'zgarishsiz qaytadi.
export function formatPhone(phone: string | null | undefined): string {
  if (!phone) return "-";
  const d = phone.replace(/\D/g, "");
  const local = d.length === 12 && d.startsWith("998") ? d.slice(3) : d.length === 9 ? d : null;
  if (!local) return phone;
  return `+998 ${local.slice(0, 2)} ${local.slice(2, 5)} ${local.slice(5, 7)} ${local.slice(7)}`;
}
