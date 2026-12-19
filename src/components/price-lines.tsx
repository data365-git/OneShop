import { formatMoney } from "@/lib/utils";

export interface PriceLine {
  key: string;
  name: string;
  price: number;
  currency: string;
}

/** Narx qatorlari uchun tartib: Dona, Ulgurji, Ko'cha, Tanish, boshqalar, Minimal oxirida */
export function sortPriceLines<T extends { key: string }>(lines: T[]): T[] {
  const rank = (k: string) => (k === "DONA" ? 0 : k === "ULGURJI" ? 1 : k === "MINIMAL" ? 99 : 10);
  return [...lines].sort((a, b) => rank(a.key) - rank(b.key));
}

/**
 * Sotuvchi uchun ixcham narx izohi: "Ulgurji 90 000 so'm - Dona 100 000 so'm - Minimal 85 000 so'm".
 * Minimal qizg'ish (tokenli rang) bilan ajratiladi, matn ham bor (faqat rang emas).
 */
export default function PriceLines({
  lines,
  className = "",
  only,
}: {
  lines: PriceLine[];
  className?: string;
  /** Faqat shu kalitlar (masalan sotuvchi uchun: ULGURJI, DONA, MINIMAL) */
  only?: string[];
}) {
  const shown = sortPriceLines(lines.filter((l) => l.price > 0 && (!only || only.includes(l.key))));
  if (shown.length === 0) return null;
  return (
    <span className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-ink-soft tabular-nums ${className}`} data-testid="price-lines">
      {shown.map((l) => (
        <span key={l.key} className={l.key === "MINIMAL" ? "text-danger font-semibold" : ""}>
          {l.name}: {formatMoney(l.price, l.currency)}
        </span>
      ))}
    </span>
  );
}
