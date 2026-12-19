import Link from "next/link";
import { Flame, Snowflake, PackagePlus } from "lucide-react";
import type { UnitType } from "@prisma/client";
import type { ForecastResult } from "@/lib/forecast";
import { unitTypeLabel } from "@/lib/labels";
import { formatNumber } from "@/lib/utils";

export interface InflowRow {
  id: string;
  name: string;
  qty: number;
  unitType: UnitType;
  count: number;
}

/** Eng ko'p / eng sust sotilayotgan mahsulotlar (oxirgi 30 kun) va ko'p kirim bo'layotganlar */
export default function TopSlow({ result, inflow }: { result: ForecastResult; inflow: InflowRow[] }) {
  const top = result.fastMovers
    .flatMap((g) => g.rows)
    .sort((a, b) => b.orders - a.orders || b.cur - a.cur)
    .slice(0, 5);
  const deadIds = new Set(result.dead.map((d) => d.id));
  const sleeping = result.dead.map((d) => ({ id: d.id, name: d.name, unitType: d.unitType, sold: 0, stock: d.stock, note: `${d.daysIdle} kun sotilmagan` }));
  const slowRest = result.rows
    .filter((r) => r.stock > 0 && !deadIds.has(r.id) && r.status !== "skip" && r.status !== "idle")
    .sort((a, b) => a.consumed - b.consumed || b.stock - a.stock)
    .map((r) => ({ id: r.id, name: r.name, unitType: r.unitType, sold: r.consumed, stock: r.stock, note: `30 kunda ${formatNumber(r.consumed)} ${unitTypeLabel[r.unitType]} sotilgan` }));
  const slow = [...sleeping, ...slowRest].slice(0, 5);

  const card = "panel p-4";
  const li = "flex items-baseline justify-between gap-3 py-1.5 text-[13px] border-b border-border last:border-0";
  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 mb-4" aria-label="Ombor xulosasi">
      <section className={card}>
        <h3 className="font-bold text-[14px] flex items-center gap-2 mb-1">
          <Flame size={16} className="text-primary" aria-hidden /> Eng ko&apos;p sotilayotgan <span className="text-xs font-normal text-ink-soft">30 kun</span>
        </h3>
        {top.length === 0 ? (
          <p className="text-sm text-ink-soft py-2">Oxirgi 30 kunda sotuv yo&apos;q</p>
        ) : (
          <ul>
            {top.map((r) => (
              <li key={r.id} className={li}>
                <Link href={`/katalog/${r.id}`} className="min-w-0 break-words hover:text-primary font-medium">
                  {r.name}
                </Link>
                <span className="tabular-nums whitespace-nowrap text-ink-soft">
                  {formatNumber(r.cur)} {unitTypeLabel[r.unitType]} - {r.orders} buyurtma
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className={card}>
        <h3 className="font-bold text-[14px] flex items-center gap-2 mb-1">
          <Snowflake size={16} className="text-ink-soft" aria-hidden /> Sust (kam sotilayotgan) <span className="text-xs font-normal text-ink-soft">30 kun</span>
        </h3>
        {slow.length === 0 ? (
          <p className="text-sm text-ink-soft py-2">Sust mahsulot yo&apos;q</p>
        ) : (
          <ul>
            {slow.map((r) => (
              <li key={r.id} className={li}>
                <Link href={`/katalog/${r.id}`} className="min-w-0 break-words hover:text-primary font-medium">
                  {r.name}
                </Link>
                <span className="tabular-nums whitespace-nowrap text-ink-soft">{r.note}</span>
              </li>
            ))}
          </ul>
        )}
        <Link href="/omborxona/prognoz?panel=dead" className="text-xs text-primary font-semibold mt-2 inline-block">
          Batafsil prognoz
        </Link>
      </section>
      <section className={card}>
        <h3 className="font-bold text-[14px] flex items-center gap-2 mb-1">
          <PackagePlus size={16} className="text-primary" aria-hidden /> Ko&apos;p kirim bo&apos;layotgan <span className="text-xs font-normal text-ink-soft">30 kun</span>
        </h3>
        {inflow.length === 0 ? (
          <p className="text-sm text-ink-soft py-2">Oxirgi 30 kunda kirim yo&apos;q</p>
        ) : (
          <ul>
            {inflow.map((r) => (
              <li key={r.id} className={li}>
                <Link href={`/katalog/${r.id}`} className="min-w-0 break-words hover:text-primary font-medium">
                  {r.name}
                </Link>
                <span className="tabular-nums whitespace-nowrap text-ink-soft">
                  +{formatNumber(r.qty)} {unitTypeLabel[r.unitType]} - {r.count} kirim
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
