import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import LinkPending from "./link-pending";

interface Props {
  page: number;
  totalPages: number;
  totalCount: number;
  pageSize: number;
  // Joriy URL'ning boshqa query parametrlarini saqlab qolish uchun
  buildHref: (page: number) => string;
}

const ARROW = "w-9 h-9 grid place-items-center rounded-lg border border-border";

// Raqamli sahifalash — "Yana" (cheksiz yuklash) o'rniga, ma'lumot ko'p
// bo'lganda 1/2/3 ... ko'rinishida sahifa raqamlari + oldinga/orqaga.
export default function Pagination({ page, totalPages, totalCount, pageSize, buildHref }: Props) {
  if (totalPages <= 1) return null;

  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, totalCount);

  // Joriy sahifa atrofida ko'rsatiladigan raqamlar (ko'p bo'lsa "..." bilan)
  const pages: (number | "...")[] = [];
  const windowSize = 1;
  for (let p = 1; p <= totalPages; p++) {
    if (p === 1 || p === totalPages || (p >= page - windowSize && p <= page + windowSize)) {
      pages.push(p);
    } else if (pages[pages.length - 1] !== "...") {
      pages.push("...");
    }
  }

  return (
    <nav
      aria-label="Sahifalash"
      className="flex items-center justify-between gap-3 px-5 py-3 border-t border-border flex-wrap"
      data-print-hide
      data-pagination
      data-total={totalCount}
    >
      <p className="text-xs text-ink-soft">
        Jami <span className="font-semibold text-ink">{totalCount}</span> tadan{" "}
        <span className="font-semibold text-ink">
          {from}-{to}
        </span>{" "}
        ko&apos;rsatilmoqda
      </p>
      <div className="flex items-center gap-1">
        {page <= 1 ? (
          <span aria-disabled="true" aria-label="Oldingi sahifa" className={cn(ARROW, "opacity-40")}>
            <ChevronLeft size={16} aria-hidden />
          </span>
        ) : (
          <Link href={buildHref(Math.max(1, Math.min(totalPages, page - 1)))} aria-label="Oldingi sahifa" rel="prev" className={cn(ARROW, "hover:bg-panel-2")}>
            <LinkPending>
              <ChevronLeft size={16} aria-hidden />
            </LinkPending>
          </Link>
        )}
        {pages.map((p, i) =>
          p === "..." ? (
            <span key={`dots-${i}`} className="px-2 text-ink-soft text-sm" aria-hidden>
              …
            </span>
          ) : p === page ? (
            <span
              key={p}
              aria-current="page"
              aria-label={`${p}-sahifa`}
              className="min-w-9 h-9 px-2.5 grid place-items-center rounded-lg text-sm font-semibold bg-primary text-white tabular-nums"
            >
              {p}
            </span>
          ) : (
            <Link
              key={p}
              href={buildHref(p)}
              aria-label={`${p}-sahifa`}
              className="min-w-9 h-9 px-2.5 grid place-items-center rounded-lg text-sm font-semibold text-ink-soft hover:bg-panel-2 hover:text-ink tabular-nums"
            >
              <LinkPending>{p}</LinkPending>
            </Link>
          )
        )}
        {page >= totalPages ? (
          <span aria-disabled="true" aria-label="Keyingi sahifa" className={cn(ARROW, "opacity-40")}>
            <ChevronRight size={16} aria-hidden />
          </span>
        ) : (
          <Link href={buildHref(page + 1)} aria-label="Keyingi sahifa" rel="next" className={cn(ARROW, "hover:bg-panel-2")}>
            <LinkPending>
              <ChevronRight size={16} aria-hidden />
            </LinkPending>
          </Link>
        )}
      </div>
    </nav>
  );
}
