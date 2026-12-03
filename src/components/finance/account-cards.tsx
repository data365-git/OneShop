import Link from "next/link";
import { Wallet, Landmark, Moon, TrendingUp, TrendingDown } from "lucide-react";
import { cn, formatMoney } from "@/lib/utils";
import { accountTypeLabel } from "@/lib/labels";
import { IDLE_DAYS } from "@/lib/finance-stats";
import { COLOR_GRADIENT } from "./colors";

const FALLBACK = ["indigo", "emerald", "violet", "amber", "rose", "sky"];

export interface AccountCardData {
  id: string;
  name: string;
  type: "CASH" | "BANK";
  currency: string;
  balanceCache: number;
  color: string | null;
  groupName: string | null;
  accountNumber: string | null;
}

/** Valyuta bo'yicha jami: "12 345 000 so'm · $1,200.00" */
export function totalsByCurrency(items: { currency: string; balanceCache: number }[]): [string, number][] {
  const m = new Map<string, number>();
  for (const a of items) m.set(a.currency, (m.get(a.currency) ?? 0) + a.balanceCache);
  return [...m.entries()].sort(([a], [b]) => (a === "UZS" ? -1 : b === "UZS" ? 1 : a.localeCompare(b)));
}

// Hisob kartalari guruhlar bo'yicha: har guruhning jami, kartada "bu oy"
// o'zgarishi va uzoq vaqt harakatsiz hisob belgisi
export default function AccountCards({
  accounts,
  monthDelta,
  lastActivity,
}: {
  accounts: AccountCardData[];
  monthDelta: Map<string, number>;
  lastActivity: Map<string, Date>;
}) {
  const groups = new Map<string, AccountCardData[]>();
  for (const a of accounts) {
    const g = a.groupName ?? "";
    groups.set(g, [...(groups.get(g) ?? []), a]);
  }
  const named = [...groups.entries()].sort(([a], [b]) => (a === "" ? 1 : b === "" ? -1 : a.localeCompare(b)));
  const showHeaders = named.length > 1 || (named[0] && named[0][0] !== "");
  const idleBefore = idleThreshold();
  let idx = 0;

  return (
    <div className="space-y-3 mb-4">
      {named.map(([group, items]) => (
        <div key={group || "_"}>
          {showHeaders && (
            <div className="flex items-baseline justify-between gap-2 mb-1.5 px-0.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-ink-soft">{group || "Guruhsiz"}</p>
              <p className="text-xs text-ink-soft tabular-nums">
                {totalsByCurrency(items)
                  .map(([c, s]) => formatMoney(s, c))
                  .join(" · ")}
              </p>
            </div>
          )}
          <div className="flex gap-3 overflow-x-auto pb-1 sm:grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 sm:overflow-visible">
            {items.map((a) => {
              const color = a.color ?? FALLBACK[idx++ % FALLBACK.length];
              const delta = monthDelta.get(a.id) ?? 0;
              const last = lastActivity.get(a.id);
              const idle = !last || last.getTime() < idleBefore;
              return (
                <Link
                  key={a.id}
                  href={`/moliya/hisoblar/${a.id}`}
                  className={cn(
                    "shrink-0 w-[230px] sm:w-auto rounded-2xl p-4 text-white shadow-sm bg-gradient-to-br relative overflow-hidden hover:opacity-95 transition",
                    COLOR_GRADIENT[color] ?? COLOR_GRADIENT.indigo
                  )}
                >
                  <div className="absolute -right-8 -top-10 w-28 h-28 rounded-full bg-white/10" />
                  <div className="relative flex items-center justify-between">
                    <span className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center">
                      {a.type === "BANK" ? <Landmark size={17} /> : <Wallet size={17} />}
                    </span>
                    {idle && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider bg-black/20 rounded-full px-2 py-0.5" title={`${IDLE_DAYS} kundan beri operatsiya yo'q`}>
                        <Moon size={10} /> Harakatsiz
                      </span>
                    )}
                  </div>
                  <p className="relative mt-3 text-sm font-semibold truncate">{a.name}</p>
                  <p className="relative text-[10px] uppercase tracking-widest text-white/70 truncate">
                    {accountTypeLabel[a.type]}
                    {a.accountNumber && ` · ${a.accountNumber}`}
                  </p>
                  <p className={cn("relative mt-2 text-lg font-bold tabular-nums leading-tight", a.balanceCache < 0 && "text-amber-200")}>
                    {formatMoney(a.balanceCache, a.currency)}
                  </p>
                  <p className="relative mt-1 text-[11px] text-white/80 inline-flex items-center gap-1 tabular-nums">
                    {delta >= 0 ? <TrendingUp size={11} /> : <TrendingDown size={11} />}
                    Bu oy: {delta > 0 ? "+" : ""}
                    {formatMoney(delta, a.currency)}
                  </p>
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Shu vaqtdan beri harakat bo'lmagan hisob "faol emas" deb belgilanadi */
function idleThreshold(): number {
  return new Date().getTime() - IDLE_DAYS * 86_400_000;
}
