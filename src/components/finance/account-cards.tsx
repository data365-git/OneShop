import Link from "next/link";
import { Wallet, Landmark, Moon, Minus, TrendingUp, TrendingDown } from "lucide-react";
import { cn, formatMoney, formatMoneyRounded } from "@/lib/utils";
import { accountTypeLabel } from "@/lib/labels";
import { IDLE_DAYS } from "@/lib/finance-stats";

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

/** Ishora valyuta belgisidan oldin: "-$10.00", "+1 000 so'm" */
export function signedMoney(v: number, currency: string, plus = false): string {
  const sign = v < 0 ? "-" : plus && v > 0 ? "+" : "";
  return `${sign}${formatMoney(Math.abs(v), currency)}`;
}

/** Kartalar uchun qisqa ko'rinish (mln/mlrd); to'liq summa title'da */
export function signedMoneyRounded(v: number, currency: string): string {
  return `${v < 0 ? "-" : ""}${formatMoneyRounded(Math.abs(v), currency)}`;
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

  return (
    <div className="space-y-3 mb-4">
      {named.map(([group, items]) => (
        <div key={group || "_"}>
          {showHeaders && (
            <div className="flex items-baseline justify-between gap-2 mb-1.5 px-0.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-ink-soft">{group || "Guruhsiz"}</p>
              <p className="text-xs text-ink-soft tabular-nums">
                {totalsByCurrency(items)
                  .map(([c, s]) => signedMoney(s, c))
                  .join(" · ")}
              </p>
            </div>
          )}
          <div
            className={cn(
              "flex gap-3 overflow-x-auto pb-1 sm:grid sm:grid-cols-2 sm:overflow-visible",
              // 3 ta hisob bo'lsa - qator to'liq to'lsin (4-ustun bo'sh qolmasin)
              items.length === 3 ? "lg:grid-cols-3" : items.length >= 4 ? "lg:grid-cols-3 xl:grid-cols-4" : ""
            )}
          >
            {items.map((a) => {
              const delta = monthDelta.get(a.id) ?? 0;
              const last = lastActivity.get(a.id);
              const idle = !last || last.getTime() < idleBefore;
              return (
                <Link
                  key={a.id}
                  href={`/moliya/hisoblar/${a.id}`}
                  className="panel shrink-0 w-[230px] sm:w-auto p-4 block"
                >
                  <div className="flex items-start gap-2.5">
                    <span className="w-8 h-8 shrink-0 rounded-xl bg-blue-50 text-blue-600 grid place-items-center">
                      {a.type === "BANK" ? <Landmark size={16} /> : <Wallet size={16} />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-semibold text-ink truncate">{a.name}</p>
                      <p className="text-[10px] font-bold uppercase tracking-wider text-ink-soft truncate">
                        {accountTypeLabel[a.type]}
                        {a.accountNumber && ` · ${a.accountNumber}`}
                      </p>
                    </div>
                    {idle && (
                      <span className="chip bg-slate-100 text-slate-600 shrink-0" title={`${IDLE_DAYS} kundan beri operatsiya yo'q`}>
                        <Moon size={10} /> Harakatsiz
                      </span>
                    )}
                  </div>
                  <p
                    title={signedMoney(a.balanceCache, a.currency)}
                    className={cn("mt-3 text-[20px] font-bold tabular-nums leading-tight", a.balanceCache < 0 ? "text-danger" : "text-ink")}
                  >
                    {signedMoneyRounded(a.balanceCache, a.currency)}
                  </p>
                  <p
                    className={cn(
                      "mt-1 text-xs font-semibold inline-flex items-center gap-1 tabular-nums",
                      delta > 0 ? "text-success" : delta < 0 ? "text-danger" : "text-ink-soft"
                    )}
                  >
                    {delta > 0 ? <TrendingUp size={12} aria-hidden /> : delta < 0 ? <TrendingDown size={12} aria-hidden /> : <Minus size={12} aria-hidden />}
                    Bu oy: {signedMoney(delta, a.currency, true)}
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
