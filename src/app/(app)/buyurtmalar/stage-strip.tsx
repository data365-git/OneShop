import Link from "next/link";
import { cn } from "@/lib/utils";
import { ORDER_STAGE_COLOR_STYLE, stageColor } from "@/lib/order-stage-palette";

export interface StripItem {
  key: string;
  name: string;
  color: string;
  count: number;
  description?: string | null;
  /** Bosilganda o'tadigan havola (bosqich filtri) */
  href: string;
  active: boolean;
}

/**
 * OS-161: bosqichlar chizig'i - kanban/jadval TEPASIDA, bitta umumiy ramkada.
 * Har bosqich o'z rangida (nuqta, tepa chiziq, tus) va buyurtmalar soni bilan;
 * bosilsa shu bosqich bo'yicha filtr yoqiladi (qayta bosilsa o'chadi).
 */
export default function StageStrip({
  items,
  total,
  allHref,
  allActive,
}: {
  items: StripItem[];
  total: number;
  allHref: string;
  allActive: boolean;
}) {
  const sum = items.reduce((a, i) => a + i.count, 0);
  return (
    <section aria-label="Bosqichlar" className="panel p-3 mb-3" data-print-hide>
      <div className="flex items-stretch gap-2 overflow-x-auto pb-1">
        <Link
          href={allHref}
          aria-current={allActive ? "true" : undefined}
          className={cn(
            "shrink-0 min-w-[92px] rounded-xl border border-border border-t-4 border-t-ink px-3 py-2 transition-colors",
            allActive ? "bg-inverse text-inverse-ink" : "hover:bg-panel-2"
          )}
        >
          <span className="block text-[12px] font-semibold">Hammasi</span>
          <span className="block text-lg font-bold tabular-nums leading-tight">{total}</span>
        </Link>
        {items.map((it) => {
          const st = ORDER_STAGE_COLOR_STYLE[stageColor(it.color)];
          return (
            <Link
              key={it.key}
              href={it.href}
              title={it.description || undefined}
              aria-current={it.active ? "true" : undefined}
              className={cn(
                "shrink-0 min-w-[120px] rounded-xl border border-border border-t-4 px-3 py-2 transition-colors hover:brightness-95",
                st.top,
                it.active ? st.tintActive : st.tint
              )}
            >
              <span className="flex items-center gap-1.5 text-[12px] font-semibold text-ink whitespace-nowrap">
                <span className={cn("size-2 rounded-full shrink-0", st.dot)} aria-hidden />
                {it.name}
              </span>
              <span className="block text-lg font-bold tabular-nums leading-tight text-ink">{it.count}</span>
            </Link>
          );
        })}
      </div>
      {sum > 0 && (
        <div className="mt-2 flex h-1.5 rounded-full overflow-hidden bg-panel-2" aria-hidden>
          {items
            .filter((i) => i.count > 0)
            .map((i) => (
              <span
                key={i.key}
                className={ORDER_STAGE_COLOR_STYLE[stageColor(i.color)].dot}
                style={{ width: `${(i.count / sum) * 100}%` }}
              />
            ))}
        </div>
      )}
    </section>
  );
}
