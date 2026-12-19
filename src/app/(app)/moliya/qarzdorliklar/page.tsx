import { parsePageSize } from "@/lib/page-size";
import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight } from "lucide-react";
import PageHeader from "@/components/page-header";
import Pagination from "@/components/pagination";
import ListToolbar from "@/components/list-toolbar";
import { getSession, hasPermission } from "@/lib/auth";
import { formatMoney } from "@/lib/utils";
import { debtTotals, filterDebtRows, sortDebtRows } from "@/lib/finance-core";
import { latestUsdRate } from "@/lib/finance";
import { loadCreditors, loadDebtors } from "@/lib/finance-stats";
import { loadFinanceOptions } from "@/lib/finance-options";
import DebtsTable, { AddCreditorDebtButton } from "@/components/finance/debts-table";

export const dynamic = "force-dynamic";

const SIZES = [25, 50, 100];
const SORTS = [
  { key: "amount_desc", label: "Qarz: kattadan kichikka" },
  { key: "amount_asc", label: "Qarz: kichikdan kattaga" },
  { key: "name_asc", label: "Nom: A-Z" },
  { key: "name_desc", label: "Nom: Z-A" },
  { key: "orders_desc", label: "Buyurtmalar soni: ko'pdan kamga" },
];
const CURRENCIES = ["UZS", "USD", "EUR", "RUB"];

type SP = { tab?: string; q?: string; cur?: string; sort?: string; size?: string; page?: string };

// Qarzdorliklar: debitor (mijozlar bizga) va kreditor (biz yetkazib beruvchilarga).
// Debitor qarzi - YAGONA hisob (`lib/debts.ts`): har valyuta alohida, so'm va
// dollar hech qachon qo'shilmaydi. Har qatordan to'g'ridan-to'g'ri to'lov qilinadi.
export default async function DebtsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const session = await getSession();
  const canWrite = hasPermission(session, "finance.write");
  const tab = sp.tab === "creditors" ? "creditors" : "debtors";
  const size = parsePageSize(sp.size, SIZES, 50);
  const pageNum = Math.max(1, Number(sp.page) || 1);
  const cur = sp.cur && CURRENCIES.includes(sp.cur) ? sp.cur : undefined;

  const [debtors, creditors, options, usdRate] = await Promise.all([
    loadDebtors(),
    loadCreditors(),
    loadFinanceOptions(),
    latestUsdRate("UZS"),
  ]);

  const all = tab === "debtors" ? debtors : creditors;
  const filtered = sortDebtRows(filterDebtRows(all, { q: sp.q, cur }), sp.sort, usdRate);
  const totalPages = Math.max(1, Math.ceil(filtered.length / size));
  const page = Math.min(pageNum, totalPages);
  const rows = filtered.slice((page - 1) * size, page * size);
  const isFiltered = !!(sp.q?.trim() || cur);

  const keep = (extra: Record<string, string>) => {
    const p = new URLSearchParams(
      Object.entries(sp).filter(([k, v]) => typeof v === "string" && v && k !== "page") as [string, string][]
    );
    for (const [k, v] of Object.entries(extra)) p.set(k, v);
    return `/moliya/qarzdorliklar?${p.toString()}`;
  };

  return (
    <div>
      <PageHeader
        title="Qarzdorliklar"
        subtitle="Kim qancha qarzdor, kimga qancha qarzimiz bor - to'lovni shu yerdan qabul qiling"
        actions={tab === "creditors" && canWrite ? <AddCreditorDebtButton options={options} /> : undefined}
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
        <Kpi
          href={keep({ tab: "debtors" })}
          active={tab === "debtors"}
          icon={<ArrowDownLeft size={16} />}
          label="Debitor qarz"
          hint="Bizga qarzdorlar - mijozlarning to'lanmagan buyurtmalari"
          totals={debtTotals(debtors)}
          count={debtors.length}
          tone="text-success"
        />
        <Kpi
          href={keep({ tab: "creditors" })}
          active={tab === "creditors"}
          icon={<ArrowUpRight size={16} />}
          label="Kreditor qarz"
          hint="Biz qarzdormiz - yetkazib beruvchilar va qarz beruvchilarga"
          totals={debtTotals(creditors)}
          count={creditors.length}
          tone="text-danger"
        />
      </div>

      <ListToolbar
        searchPlaceholder={tab === "debtors" ? "Mijoz ismi yoki telefon..." : "Kontragent nomi yoki telefon..."}
        selects={[
          {
            key: "cur",
            label: "Valyuta",
            options: [{ value: "", label: "Hammasi" }, ...CURRENCIES.map((c) => ({ value: c, label: c }))],
          },
        ]}
        settings={{
          pageKey: "qarzdorliklar",
          title: tab === "debtors" ? "Debitorlar" : "Kreditorlar",
          sorts: tab === "debtors" ? SORTS : SORTS.filter((s) => s.key !== "orders_desc"),
          defaultSort: "amount_desc",
          sizes: SIZES,
          defaultSize: 50,
        }}
      />

      <section className="panel overflow-hidden">
        <h3 className="px-5 py-3 border-b border-border font-bold text-[15px] flex items-center justify-between">
          {tab === "debtors" ? "Debitorlar" : "Kreditorlar"}
          <span className="chip bg-slate-100 text-slate-700">{filtered.length} ta</span>
        </h3>
        <DebtsTable kind={tab} rows={rows} options={options} canWrite={canWrite} filtered={isFiltered} />
        <Pagination
          page={page}
          totalPages={totalPages}
          totalCount={filtered.length}
          pageSize={size}
          buildHref={(p) => keep({ page: String(p) })}
        />
      </section>
    </div>
  );
}

function Kpi({
  href,
  active,
  icon,
  label,
  hint,
  totals,
  count,
  tone,
}: {
  href: string;
  active: boolean;
  icon: React.ReactNode;
  label: string;
  hint: string;
  totals: Record<string, number>;
  count: number;
  tone: string;
}) {
  const entries = Object.entries(totals).sort((a, b) => b[1] - a[1]);
  return (
    <Link
      href={href}
      className={`panel p-5 block transition-colors ${active ? "ring-2 ring-primary/40" : "hover:bg-panel-2"}`}
      aria-current={active ? "page" : undefined}
    >
      <div className="flex items-center gap-2.5 mb-3">
        <span className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 grid place-items-center">{icon}</span>
        <span className="text-[11px] font-bold uppercase tracking-wider text-ink-soft">{label}</span>
      </div>
      {entries.length === 0 ? (
        <p className="text-2xl font-extrabold tabular-nums text-ink">{formatMoney(0, "UZS")}</p>
      ) : (
        <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
          {entries.map(([c, v], i) => (
            <p key={c} className={`font-extrabold tabular-nums ${i === 0 ? "text-2xl" : "text-lg"} ${tone}`}>
              {formatMoney(v, c)}
            </p>
          ))}
        </div>
      )}
      <p className="text-xs text-ink-soft mt-1">
        {hint} · {count} ta
      </p>
    </Link>
  );
}
