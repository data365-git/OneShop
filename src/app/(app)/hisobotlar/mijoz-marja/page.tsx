import { parsePageSize } from "@/lib/page-size";
import Tip from "@/components/tip";
import Link from "next/link";
import AnimatedNumber from "@/components/animated-number";
import PageHeader from "@/components/page-header";
import ClickableRow from "@/components/clickable-row";
import EmptyState from "@/components/empty-state";
import Pagination from "@/components/pagination";
import ListToolbar from "@/components/list-toolbar";
import { formatDate, formatMoney } from "@/lib/utils";
import { tashkentToday } from "@/lib/finance-core";
import { clientMarginRows, marginPercent } from "@/lib/reports";
import { Percent, TrendingUp, Wallet, Info, Users } from "lucide-react";

export const dynamic = "force-dynamic";

const SORTS = [
  { key: "profit", label: "Foyda bo'yicha (kattadan kichikka)" },
  { key: "margin", label: "Marja bo'yicha (kattadan kichikka)" },
  { key: "revenue", label: "Sotuv bo'yicha (kattadan kichikka)" },
  { key: "orders", label: "Buyurtmalar soni bo'yicha" },
  { key: "name", label: "Mijoz nomi (A-Z)" },
];

export default async function ClientMarginReportPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; q?: string; sort?: string; size?: string; page?: string }>;
}) {
  const sp = await searchParams;
  // Toshkent kuni chegaralari (UTC+5); standart - oxirgi 90 kun
  const today = tashkentToday();
  const fromDay = /^\d{4}-\d{2}-\d{2}$/.test(sp.from ?? "")
    ? sp.from!
    : new Date(Date.parse(`${today}T00:00:00Z`) - 89 * 86400_000).toISOString().slice(0, 10);
  const toDay = /^\d{4}-\d{2}-\d{2}$/.test(sp.to ?? "") ? sp.to! : today;
  const from = new Date(`${fromDay}T00:00:00+05:00`);
  const to = new Date(`${toDay}T23:59:59.999+05:00`);
  const sort = SORTS.some((s) => s.key === sp.sort) ? sp.sort! : "profit";
  const size = parsePageSize(sp.size, [20, 50, 100], 20);
  const pageNum = Math.max(1, Number(sp.page) || 1);

  const { rows: all, usdRate } = await clientMarginRows({ from, to });

  const term = (sp.q ?? "").trim().toLowerCase();
  const filtered = all.filter((r) => !term || r.clientName.toLowerCase().includes(term));
  const rows = [...filtered].sort((a, b) => {
    switch (sort) {
      case "margin":
        return b.marginPct - a.marginPct;
      case "revenue":
        return b.revenue - a.revenue;
      case "orders":
        return b.ordersCount - a.ordersCount;
      case "name":
        return a.clientName.localeCompare(b.clientName, "uz");
      default:
        return b.profit - a.profit;
    }
  });
  const totalPages = Math.max(1, Math.ceil(rows.length / size));
  const page = Math.min(pageNum, totalPages);
  const pageRows = rows.slice((page - 1) * size, page * size);

  const pct = (n: number) => `${n.toFixed(1).replace(".", ",")}%`;
  // Jami - filtrdan keyingi BARCHA qatorlar (faqat ekrandagi sahifa emas)
  const totalRevenue = filtered.reduce((s, r) => s + r.revenue, 0);
  const totalProfit = filtered.reduce((s, r) => s + r.profit, 0);
  const missing = filtered.reduce((s, r) => s + r.missingCost, 0);

  const buildHref = (p: number) => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...sp, page: p > 1 ? String(p) : undefined })) if (v) params.set(k, v);
    const qs = params.toString();
    return qs ? `/hisobotlar/mijoz-marja?${qs}` : "/hisobotlar/mijoz-marja";
  };
  const hasFilters = !!(term || sp.from || sp.to);

  return (
    <div>
      <PageHeader back="/hisobotlar" title="Mijoz marja hisoboti" titleTip={<Tip k="marja" />} subtitle={`${formatDate(from)} - ${formatDate(to)}`} />

      <ListToolbar
        searchPlaceholder="Mijoz nomi bo'yicha qidirish..."
        dateRange={{ label: "Davr" }}
        settings={{
          pageKey: "mijoz-marja",
          title: "Mijoz marja hisoboti",
          sorts: SORTS,
          defaultSort: "profit",
          sizes: [20, 50, 100],
          defaultSize: 20,
        }}
      />

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-3">
        {[
          { label: "Umumiy sotuv", icon: <TrendingUp size={16} />, value: <AnimatedNumber value={totalRevenue} kind="money" />, cls: "text-ink" },
          { label: "Taxminiy sof foyda", icon: <Wallet size={16} />, value: <AnimatedNumber value={totalProfit} kind="money" />, cls: totalProfit >= 0 ? "text-success" : "text-danger" },
          { label: "O'rtacha marja", icon: <Percent size={16} />, value: pct(marginPercent(totalRevenue, totalProfit)), cls: "text-ink" },
        ].map((k) => (
          <div key={k.label} className="panel p-5">
            <div className="flex items-center gap-2.5 mb-2">
              <span className="w-8 h-8 rounded-xl grid place-items-center bg-blue-50 text-blue-600">{k.icon}</span>
              <span className="text-[11px] font-bold uppercase tracking-wider text-ink-soft">{k.label}</span>
            </div>
            <p className={`text-[22px] font-extrabold tabular-nums ${k.cls}`}>{k.value}</p>
          </div>
        ))}
      </div>

      <div className="flex items-start gap-2 text-xs text-ink-soft mb-4 px-1">
        <Info size={14} className="shrink-0 mt-0.5" />
        <p>
          Hisob taxminiy: tannarx = buyurtmadagi miqdor x mahsulot tannarxi (yoki retsept bo&apos;yicha xomashyo tannarxi + ish haqi). Sotuv buyurtmada
          saqlangan kurs bilan so&apos;mga o&apos;girilgan{usdRate ? ` (tannarxdagi dollar - joriy kurs: 1 $ = ${formatMoney(usdRate, "UZS")})` : ""}. Chegirma sotuv
          summasiga kiritilgan, shuning uchun foydadan alohida ayirilmaydi. Foyda = sotuv - tannarx - yetkazish.
          {missing > 0 && <b className="text-warning"> {missing} ta qatorda tannarx kiritilmagan - ular tannarxsiz (0) hisoblandi.</b>}
        </p>
      </div>

      <div className="panel overflow-hidden">
        <h2 className="px-5 py-3 border-b border-border font-bold text-[15px]">Mijozlar bo&apos;yicha ({filtered.length} ta)</h2>
        {rows.length === 0 ? (
          hasFilters ? (
            <EmptyState
              icon={<Users size={22} />}
              title="Filtr bo'yicha hech narsa topilmadi"
              action={
                <Link href="/hisobotlar/mijoz-marja" className="btn-soft">
                  Filtrni tozalash
                </Link>
              }
            />
          ) : (
            <EmptyState icon={<Users size={22} />} title="Bu davrda buyurtmalar yo'q" message="Boshqa davrni tanlang yoki yangi buyurtma yarating." />
          )
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]" data-page-table="mijoz-marja">
                <thead>
                  <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
                    <th className="text-left px-5 py-3">Mijoz</th>
                    <th className="text-center px-5 py-3">Buyurtmalar</th>
                    <th className="text-right px-5 py-3">Sotuv</th>
                    <th className="text-right px-5 py-3">Tannarx (taxminiy) <Tip k="tannarx" /></th>
                    <th className="text-right px-5 py-3" title="Chegirma sotuv summasiga kiritilgan, foydadan alohida ayirilmaydi">Chegirma</th>
                    <th className="text-right px-5 py-3">Yetkazish</th>
                    <th className="text-right px-5 py-3">Sof foyda</th>
                    <th className="text-right px-5 py-3">Marja</th>
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((r) => {
                    const cells = (
                      <>
                        <td className="px-5 py-3 font-semibold">
                          {r.clientId ? (
                            <Link href={`/mijozlar/${r.clientId}`} className="text-primary hover:underline">
                              {r.clientName}
                            </Link>
                          ) : (
                            <span className="text-ink-soft">{r.clientName}</span>
                          )}
                          {r.missingCost > 0 && (
                            <span className="chip bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/30 ml-2" title="Bu mijoz buyurtmalarida tannarxi kiritilmagan mahsulot bor">
                              tannarx to&apos;liq emas
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-3 text-center tabular-nums">{r.ordersCount}</td>
                        <td className="px-5 py-3 text-right whitespace-nowrap tabular-nums">{formatMoney(r.revenue, "UZS")}</td>
                        <td className="px-5 py-3 text-right text-ink-soft whitespace-nowrap tabular-nums">{formatMoney(r.cogs, "UZS")}</td>
                        <td className="px-5 py-3 text-right text-ink-soft whitespace-nowrap tabular-nums">
                          {r.discount > 0 ? formatMoney(r.discount, "UZS") : "-"}
                        </td>
                        <td className="px-5 py-3 text-right text-ink-soft whitespace-nowrap tabular-nums">
                          {r.delivery > 0 ? formatMoney(r.delivery, "UZS") : "-"}
                        </td>
                        <td className={`px-5 py-3 text-right font-bold whitespace-nowrap tabular-nums ${r.profit >= 0 ? "text-success" : "text-danger"}`}>
                          {formatMoney(r.profit, "UZS")}
                        </td>
                        <td className={`px-5 py-3 text-right font-bold tabular-nums ${r.revenue <= 0 ? "text-ink-soft" : r.marginPct >= 0 ? "text-success" : "text-danger"}`}>{r.revenue <= 0 ? "-" : pct(r.marginPct)}</td>
                      </>
                    );
                    return r.clientId ? (
                      <ClickableRow key={r.clientId} href={`/mijozlar/${r.clientId}`} className="border-b border-border last:border-0 hover:bg-panel-2">
                        {cells}
                      </ClickableRow>
                    ) : (
                      <tr key="__none__" className="border-b border-border last:border-0 hover:bg-panel-2">
                        {cells}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination page={page} totalPages={totalPages} totalCount={rows.length} pageSize={size} buildHref={buildHref} />
          </>
        )}
      </div>
    </div>
  );
}
