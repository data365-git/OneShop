import type { Currency, UnitType } from "@prisma/client";
import { formatMoney, formatNumber } from "@/lib/utils";
import { movementTypeLabel, unitTypeLabel } from "@/lib/labels";

/** {UZS: 1000, USD: 5} -> "1 000 so'm + $5.00" (valyutalar aralashtirilmaydi) */
export function valueText(v: Partial<Record<Currency, number>>): string {
  const parts = (Object.entries(v) as [Currency, number][])
    .filter(([, n]) => n > 0)
    .map(([c, n]) => formatMoney(n, c));
  return parts.length ? parts.join(" + ") : "-";
}

export function qtyText(qty: number, unit: UnitType): string {
  return `${formatNumber(Math.round(qty * 1000) / 1000)} ${unitTypeLabel[unit]}`;
}

export const STOCK_CHIP = {
  out: { label: "Tugagan", cls: "bg-rose-50 text-rose-700 border border-rose-200" },
  low: { label: "Kam qoldiq", cls: "bg-amber-50 text-amber-700 border border-amber-200" },
  ok: { label: "Yetarli", cls: "bg-emerald-50 text-emerald-700 border border-emerald-200" },
} as const;

/** Joriy URL parametrlari + o'zgarishlar -> havola */
export function hrefWith(base: string, sp: Record<string, string | undefined>, patch: Record<string, string | undefined>) {
  const params = new URLSearchParams();
  const merged = { ...sp, ...patch };
  for (const [k, v] of Object.entries(merged)) if (v) params.set(k, v);
  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

export const transferStatusLabel: Record<string, string> = {
  PENDING: "Kutilmoqda",
  IN_TRANSIT: "Yo'lda",
  COMPLETED: "Yakunlandi",
  CANCELLED: "Bekor",
};
export const transferStatusChip: Record<string, string> = {
  PENDING: "bg-slate-100 text-slate-700 border border-slate-200",
  IN_TRANSIT: "bg-amber-50 text-amber-700 border border-amber-200",
  COMPLETED: "bg-emerald-50 text-emerald-700 border border-emerald-200",
  CANCELLED: "bg-rose-50 text-rose-700 border border-rose-200",
};

/** Omborxona / Katalog / Prognoz / Filiallar bo'limlari orasidagi tablar */
export const WAREHOUSE_TABS = [
  { label: "Ombor", href: "/omborxona" },
  { label: "Katalog", href: "/katalog" },
  { label: "Zakazlar", href: "/omborxona/zakazlar" },
  { label: "Prognoz", href: "/omborxona/prognoz" },
  { label: "Filiallar", href: "/filiallar" },
];

/** Jadval qatoridagi ikonali tugma: 36px, tugmalar orasida bo'shliq (konteynerda gap-1) */
export const ICON_BTN =
  "h-9 w-9 shrink-0 inline-flex items-center justify-center rounded-lg text-ink-soft hover:bg-panel-2 hover:text-primary disabled:opacity-50";

/** Hisobdan chiqarish sabablari (tez tanlash) */
export const WRITE_OFF_REASONS = ["Singan", "Brak", "Sanoq farqi", "Yo'qolgan"];

/** Harakat turi nomi: WASTE - foydalanuvchi "hisobdan chiqarish" deb biladi */
export const moveLabel: Record<string, string> = { ...movementTypeLabel, WASTE: "Hisobdan chiqarildi" };

/** Harakat belgisi: kirim +, tuzatish belgisiz, qolgani - */
export function moveSign(type: string): string {
  return type === "IN" ? "+" : type === "ADJUST" ? "" : "-";
}

/** Bugungi sana (YYYY-MM-DD), brauzerning mahalliy vaqti bilan (UTC emas) */
export function todayLocal(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Vergul yoki nuqtali matn -> son. Bo'sh = null, noto'g'ri yoki manfiy = "bad" */
export function parseDecimal(s: string): number | null | "bad" {
  if (s.trim() === "") return null;
  const n = Number(s.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? n : "bad";
}

export interface RollLike {
  totalWidthMm: number;
  totalLengthMm: number;
  remainingLengthMm: number;
  cost: number | null;
}

/**
 * Rulonning qolgan qismi mahsulot birligida: m2 (eni x qolgan uzunlik) yoki metr.
 * Boshqa birliklar uchun rulon qoldiqqa qo'shilmaydi.
 */
export function rollRemaining(unit: UnitType, r: RollLike): number {
  if (unit === "M2") return (r.totalWidthMm * r.remainingLengthMm) / 1e6;
  if (unit === "METR") return r.remainingLengthMm / 1000;
  return 0;
}

/** Rulon qiymati: butun rulon tannarxi x qolgan ulushi */
export function rollValueOf(r: RollLike): number | null {
  if (r.cost == null) return null;
  if (!(r.totalLengthMm > 0)) return 0;
  return r.cost * (r.remainingLengthMm / r.totalLengthMm);
}
