import { parsePageSize } from "@/lib/page-size";
import Link from "next/link";
import AnimatedNumber from "@/components/animated-number";
import { prisma } from "@/lib/prisma";
import PageHeader from "@/components/page-header";
import PageSettings from "@/components/page-settings";
import LinkPending from "@/components/link-pending";
import EmptyState from "@/components/empty-state";
import { cn, formatMoney, formatQty } from "@/lib/utils";
import { orderStatusLabel, unitTypeLabel } from "@/lib/labels";
import {
  REPORT_PERIODS,
  cashflowByCurrency,
  rangeDays,
  reportPeriodRange,
  salesByBranch,
  salesBySeller,
  lateEmployeesReport,
  salesByStatus,
  salesTotals,
  topProductsByRevenue,
  type ReportPeriodKey,
} from "@/lib/reports";
import { ChevronRight, Users, BarChart3, ArrowUpRight } from "lucide-react";
import type { Currency } from "@prisma/client";
import { countCancelReasons } from "@/lib/order-cancel";

export const dynamic = "force-dynamic";

const SORTS = [
  { key: "amount", label: "Summa bo'yicha (kattadan kichikka)" },
  { key: "count", label: "Soni bo'yicha (kattadan kichikka)" },
  { key: "name", label: "Nomi bo'yicha (A-Z)" },
];

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ davr?: string; sort?: string; size?: string }>;
}) {
  const sp = await searchParams;
  const period: ReportPeriodKey = REPORT_PERIODS.some((p) => p.key === sp.davr) ? (sp.davr as ReportPeriodKey) : "month";
  const sort = SORTS.some((s) => s.key === sp.sort) ? sp.sort! : "amount";
  const size = parsePageSize(sp.size, [10, 20, 50], 10);
  const range = reportPeriodRange(period);
  const days = rangeDays(range);

  const [sales, byStatus, sellerRows, productRows, flow, branches, lateRows] = await Promise.all([
    salesTotals(range),
    salesByStatus(range),
    salesBySeller(range, 500),
    topProductsByRevenue(range, 500),
    cashflowByCurrency(range),
    salesByBranch(range),
    lateEmployeesReport(range),
  ]);

  // Bekor qilish sabablari (hozir bekor holatdagi buyurtmalar, davr ichida bekor qilinganlar)
  const [cancelRows, cancelCatalog] = await Promise.all([
    prisma.orderStatusHistory.findMany({
      where: { toStatus: "CANCELLED", changedAt: { gte: range.from, lte: range.to }, order: { status: "CANCELLED" } },
      select: { reasonCode: true },
    }),
    prisma.cancelReason.findMany({ select: { code: true, label: true } }),
  ]);
  const cancelStats = countCancelReasons(cancelRows, cancelCatalog);

  const [sellers, products] = await Promise.all([
    sellerRows.length
      ? prisma.counterparty.findMany({ where: { id: { in: sellerRows.map((s) => s.sellerId) } }, select: { id: true, name: true } })
      : Promise.resolve([]),
    productRows.length
      ? prisma.catalogProduct.findMany({
          where: { id: { in: productRows.map((p) => p.id) } },
          select: { id: true, name: true, displayName: true, sku: true },
        })
      : Promise.resolve([]),
  ]);
  const sellerName = new Map(sellers.map((s) => [s.id, s.name]));
  const productInfo = new Map(products.map((p) => [p.id, p]));

  const sellerList = sellerRows
    .map((s) => ({ ...s, name: sellerName.get(s.sellerId) ?? "-" }))
    .sort((a, b) => (sort === "name" ? a.name.localeCompare(b.name, "uz") : sort === "count" ? b.n - a.n : b.s - a.s))
    .slice(0, size);
  const productList = productRows
    .map((p) => ({ ...p, name: productInfo.get(p.id)?.displayName || productInfo.get(p.id)?.name || "-", sku: productInfo.get(p.id)?.sku ?? "" }))
    .sort((a, b) => (sort === "name" ? a.name.localeCompare(b.name, "uz") : sort === "count" ? b.qty - a.qty : b.revenue - a.revenue))
    .slice(0, size);

  const bestBranch = branches.find((w) => w.id);
  const currencies = Object.keys(flow) as Currency[];
  const uzs = flow.UZS ?? { income: 0, expense: 0 };
  // So'mdan boshqa valyutalar (masalan dollar) alohida qator bo'lib chiqadi - qo'shilmaydi
  const otherText = (pick: (v: { income: number; expense: number }) => number) => {
    const text = currencies
      .filter((c) => c !== "UZS")
      .map((c) => ({ c, v: pick(flow[c]!) }))
      .filter((x) => Math.abs(x.v) > 0.009)
      .map((x) => formatMoney(x.v, x.c))
      .join(" + ");
    return text ? `+ ${text}` : "";
  };

  const ordersHref = (status?: string) =>
    `/buyurtmalar?from=${days.from}&to=${days.to}&view=table${status ? `&status=${status}` : ""}`;
  const txHref = (dir: "IN" | "OUT") => `/moliya/tranzaksiyalar?dir=${dir}&from=${days.from}&to=${days.to}`;

  const periodLabel = REPORT_PERIODS.find((p) => p.key === period)!.label.toLowerCase();
  const net = uzs.income - uzs.expense;
  const kpi = [
    { label: "Savdo (buyurtmalar)", value: sales.amount, extra: `${sales.count} ta buyurtma, bekor qilinmaganlar`, cls: "text-ink", href: ordersHref() },
    { label: "Daromad (kirim)", value: uzs.income, extra: otherText((v) => v.income), cls: "text-success", href: txHref("IN") },
    { label: "Xarajat (chiqim)", value: uzs.expense, extra: otherText((v) => v.expense), cls: "text-danger", href: txHref("OUT") },
    {
      label: "Sof foyda (kirim - chiqim)",
      value: net,
      extra: otherText((v) => v.income - v.expense),
      cls: net >= 0 ? "text-ink" : "text-danger",
      href: `/moliya/tranzaksiyalar?from=${days.from}&to=${days.to}`,
    },
  ];
  const rank = (i: number) => (
    <span className="w-6 h-6 shrink-0 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-bold grid place-items-center tabular-nums">{i + 1}</span>
  );
  const empty = <EmptyState title="Bu davrda ma'lumot yo'q" message="Boshqa davrni tanlang." icon={<BarChart3 size={22} />} />;
  const th = "text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2";
  const activeStatuses = byStatus.filter((s) => s.status !== "CANCELLED");
  const totalActive = { n: activeStatuses.reduce((a, s) => a + s.n, 0), s: activeStatuses.reduce((a, s) => a + s.s, 0) };

  return (
    <div>
      <PageHeader
        title="Hisobotlar"
        subtitle={`Ko'rsatkichlar: ${periodLabel}`}
        actions={
          <div className="flex items-center gap-2">
            <Link href="/hisobotlar/mijoz-marja" className="btn-soft">
              <Users size={15} aria-hidden /> Mijoz marja hisoboti <ChevronRight size={15} aria-hidden />
            </Link>
            <PageSettings
              pageKey="hisobotlar"
              title="Hisobotlar"
              sorts={SORTS}
              defaultSort="amount"
              sizes={[10, 20, 50]}
              defaultSize={10}
              noColumns
            />
          </div>
        }
      />

      <div className="flex items-center gap-1 mb-4 overflow-x-auto">
        {REPORT_PERIODS.map((p) => (
          <Link
            key={p.key}
            href={p.key === "month" ? "/hisobotlar" : `/hisobotlar?davr=${p.key}`}
            className={cn(
              "px-3 py-1.5 min-h-8 inline-flex items-center rounded-lg text-[13px] font-semibold whitespace-nowrap transition-colors",
              period === p.key ? "bg-inverse text-inverse-ink" : "text-slate-600 hover:text-ink hover:bg-slate-100"
            )}
            aria-current={period === p.key ? "page" : undefined}
          >
            <LinkPending>{p.label}</LinkPending>
          </Link>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 mb-2">
        {kpi.map((k) => (
          <Link key={k.label} href={k.href} className="panel p-5 block hover:border-primary/40 transition-colors">
            <p className="text-[11px] font-bold uppercase tracking-wider text-ink-soft flex items-center justify-between gap-2">
              {k.label}
              <ArrowUpRight size={14} aria-hidden className="shrink-0" />
            </p>
            <p className={cn("text-[22px] font-extrabold tabular-nums mt-1", k.cls)}>
              <AnimatedNumber value={k.value} kind="money" rounded />
            </p>
            {k.extra && <p className="text-xs text-ink-soft mt-1 tabular-nums">{k.extra}</p>}
          </Link>
        ))}
      </div>
      <p className="text-xs text-ink-soft mb-4">
        Savdo - buyurtmalar summasi (dollardagilari buyurtmada saqlangan kurs bilan so&apos;mga o&apos;girilgan). Kirim va chiqim - tasdiqlangan to&apos;lovlar,
        hisoblar orasidagi ko&apos;chirishlarsiz; so&apos;m va boshqa valyutalar alohida hisoblanadi.
      </p>

      {/* Eng yaxshilar: filial, sotuvchi, mahsulot */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4" data-testid="best-cards">
        {[
          { label: "Eng yaxshi filial", name: bestBranch?.name ?? undefined, value: bestBranch ? formatMoney(bestBranch.s, "UZS") : "", sub: bestBranch ? `${bestBranch.n} ta buyurtma` : "", href: undefined as string | undefined },
          { label: "Eng yaxshi sotuvchi", name: sellerRows[0] ? sellerName.get(sellerRows[0].sellerId) : undefined, value: sellerRows[0] ? formatMoney(sellerRows[0].s, "UZS") : "", sub: sellerRows[0] ? `${sellerRows[0].n} ta buyurtma` : "", href: sellerRows[0] ? `/xodimlar/${sellerRows[0].sellerId}` : undefined },
          { label: "Eng ko'p sotilgan mahsulot", name: productRows[0] ? productInfo.get(productRows[0].id)?.displayName || productInfo.get(productRows[0].id)?.name : undefined, value: productRows[0] ? formatMoney(productRows[0].revenue, "UZS") : "", sub: productRows[0] ? `${+productRows[0].qty.toFixed(2)} ${unitTypeLabel[productRows[0].unit]}` : "", href: productRows[0] ? `/katalog/${productRows[0].id}` : undefined },
        ].map((c) => (
          <div key={c.label} className="panel p-5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-ink-soft">{c.label}</p>
            {c.name ? (
              <>
                <p className="text-lg font-extrabold mt-1 truncate" title={c.name}>
                  {c.href ? <Link href={c.href} className="hover:text-primary hover:underline">{c.name}</Link> : c.name}
                </p>
                <p className="text-sm text-ink-soft tabular-nums mt-0.5">{c.value} · {c.sub}</p>
              </>
            ) : (
              <p className="text-sm text-ink-soft mt-2">Bu davrda ma&apos;lumot yo&apos;q</p>
            )}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        <section className="panel overflow-hidden">
          <h2 className="px-5 py-3 border-b border-border font-bold text-[15px]">Filiallar bo&apos;yicha savdo</h2>
          {branches.length === 0 ? (
            empty
          ) : (
            <div className="overflow-x-auto"><table className="w-full text-[13px]" data-page-table="hisobotlar" data-sheet="Filiallar">
              <thead>
                <tr className={th}>
                  <th className="text-left px-5 py-2">Filial</th>
                  <th className="text-right px-5 py-2">Buyurtmalar</th>
                  <th className="text-right px-5 py-2">Tushum</th>
                </tr>
              </thead>
              <tbody>
                {branches.map((w, i) => (
                  <tr key={w.id ?? "none"} className="border-b border-border last:border-0 hover:bg-panel-2">
                    <td className="px-5 py-2.5"><span className="flex items-center gap-2.5 min-w-0">{rank(i)}<span className="truncate font-semibold">{w.name ?? "Ombor aniqlanmagan"}</span></span></td>
                    <td className="px-5 py-2.5 text-right tabular-nums text-ink-soft">{w.n} ta</td>
                    <td className="px-5 py-2.5 text-right font-bold tabular-nums whitespace-nowrap">{formatMoney(w.s, "UZS")}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
        </section>

        <section className="panel overflow-hidden">
          <h2 className="px-5 py-3 border-b border-border font-bold text-[15px]">Ishga kechikuvchi xodimlar</h2>
          {lateRows.length === 0 ? (
            <EmptyState title="Bu davrda kechikish yo'q" message="Davomat yozuvlari va ish jadvaliga ko'ra." icon={<BarChart3 size={22} />} />
          ) : (
            <div className="overflow-x-auto"><table className="w-full text-[13px]" data-page-table="hisobotlar" data-sheet="Kechikishlar">
              <thead>
                <tr className={th}>
                  <th className="text-left px-5 py-2">Xodim</th>
                  <th className="text-right px-5 py-2">Kechikkan kun</th>
                  <th className="text-right px-5 py-2">Jami kechikish</th>
                </tr>
              </thead>
              <tbody>
                {lateRows.slice(0, size).map((e, i) => (
                  <tr key={e.id} className="border-b border-border last:border-0 hover:bg-panel-2">
                    <td className="px-5 py-2.5"><span className="flex items-center gap-2.5 min-w-0">{rank(i)}<Link href={`/xodimlar/${e.id}`} className="truncate font-semibold hover:text-primary hover:underline">{e.name}</Link></span></td>
                    <td className="px-5 py-2.5 text-right tabular-nums">{e.lateDays} kun</td>
                    <td className="px-5 py-2.5 text-right font-bold tabular-nums whitespace-nowrap">{e.lateMinutes} daq</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
          <p className="px-5 py-2 text-xs text-ink-soft border-t border-border">
            <Link href="/xodimlar/davomat?kech=1" className="text-primary font-semibold hover:underline">Davomat sahifasida batafsil</Link>
          </p>
        </section>

        <section className="panel overflow-hidden">
          <h2 className="px-5 py-3 border-b border-border font-bold text-[15px]">Buyurtmalar holati bo&apos;yicha</h2>
          {byStatus.length === 0 ? (
            empty
          ) : (
            <div className="overflow-x-auto"><table className="w-full text-[13px]" data-page-table="hisobotlar" data-sheet="Holatlar">
              <thead>
                <tr className={th}>
                  <th className="text-left px-5 py-2">Holat</th>
                  <th className="text-right px-5 py-2">Summa</th>
                  <th className="text-right px-5 py-2">Soni</th>
                </tr>
              </thead>
              <tbody>
                {byStatus.map((s) => (
                  <tr key={s.status} className="border-b border-border last:border-0 hover:bg-panel-2">
                    <td className="px-5 py-2.5">
                      <Link href={ordersHref(s.status)} className={cn("hover:text-primary hover:underline", s.status === "CANCELLED" && "text-ink-soft")}>
                        {orderStatusLabel[s.status]}
                      </Link>
                    </td>
                    <td className="px-5 py-2.5 text-right text-ink-soft whitespace-nowrap tabular-nums">
                      {s.status === "CANCELLED" ? "savdoga kirmaydi" : formatMoney(s.s, "UZS")}
                    </td>
                    <td className="px-5 py-2.5 text-right font-bold tabular-nums">{s.n}</td>
                  </tr>
                ))}
                <tr className="bg-panel-2 font-bold">
                  <td className="px-5 py-2.5">Jami (bekor qilinmaganlar)</td>
                  <td className="px-5 py-2.5 text-right whitespace-nowrap tabular-nums">{formatMoney(totalActive.s, "UZS")}</td>
                  <td className="px-5 py-2.5 text-right tabular-nums">{totalActive.n}</td>
                </tr>
              </tbody>
            </table></div>
          )}
        </section>

        <section className="panel overflow-hidden">
          <h2 className="px-5 py-3 border-b border-border font-bold text-[15px]">TOP sotuvchilar</h2>
          {sellerList.length === 0 ? (
            empty
          ) : (
            <div className="overflow-x-auto"><table className="w-full text-[13px]" data-page-table="hisobotlar" data-sheet="Sotuvchilar">
              <thead>
                <tr className={th}>
                  <th className="text-left px-5 py-2">Sotuvchi</th>
                  <th className="text-right px-5 py-2">Buyurtmalar</th>
                  <th className="text-right px-5 py-2">Summa</th>
                </tr>
              </thead>
              <tbody>
                {sellerList.map((s, i) => (
                  <tr key={s.sellerId} className="border-b border-border last:border-0 hover:bg-panel-2">
                    <td className="px-5 py-2.5">
                      <span className="flex items-center gap-2.5 min-w-0">
                        {rank(i)}
                        <Link href={`/xodimlar/${s.sellerId}`} className="truncate font-semibold hover:text-primary hover:underline">
                          {s.name}
                        </Link>
                      </span>
                    </td>
                    <td className="px-5 py-2.5 text-right tabular-nums text-ink-soft">{s.n} ta</td>
                    <td className="px-5 py-2.5 text-right font-bold tabular-nums whitespace-nowrap">{formatMoney(s.s, "UZS")}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
        </section>

        <section className="panel overflow-hidden lg:col-span-2">
          <h2 className="px-5 py-3 border-b border-border font-bold text-[15px]">TOP mahsulotlar (tushum bo&apos;yicha)</h2>
          {productList.length === 0 ? (
            empty
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]" data-page-table="hisobotlar" data-sheet="Mahsulotlar">
                <thead>
                  <tr className={th}>
                    <th className="text-left px-5 py-2">Mahsulot</th>
                    <th className="text-left px-5 py-2">Kod</th>
                    <th className="text-right px-5 py-2">Sotilgan miqdor</th>
                    <th className="text-right px-5 py-2">Tushum</th>
                  </tr>
                </thead>
                <tbody>
                  {productList.map((p, i) => (
                    <tr key={`${p.id}-${p.unit}`} className="border-b border-border last:border-0 hover:bg-panel-2">
                      <td className="px-5 py-2.5">
                        <span className="flex items-center gap-2.5 min-w-0">
                          {rank(i)}
                          <Link href={`/katalog/${p.id}`} className="truncate font-semibold hover:text-primary hover:underline">
                            {p.name}
                          </Link>
                        </span>
                      </td>
                      <td className="px-5 py-2.5 text-ink-soft">{p.sku}</td>
                      <td className="px-5 py-2.5 text-right font-bold tabular-nums whitespace-nowrap">
                        {formatQty(p.qty, 2)} {unitTypeLabel[p.unit]}
                      </td>
                      <td className="px-5 py-2.5 text-right tabular-nums whitespace-nowrap">{formatMoney(p.revenue, "UZS")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <section className="panel overflow-hidden mt-4">
        <h2 className="px-5 py-3 border-b border-border font-bold text-[15px] flex items-center justify-between">
          Bekor qilish sabablari
          <span className="chip bg-slate-100 text-slate-700 tabular-nums">{cancelRows.length} ta</span>
        </h2>
        {cancelStats.length === 0 ? (
          <p className="px-5 py-4 text-[13px] text-ink-soft">Bu davrda bekor qilingan buyurtma yo&apos;q.</p>
        ) : (
          <table className="w-full text-[13px]">
            <thead>
              <tr className={th}>
                <th className="text-left px-5 py-2">Sabab</th>
                <th className="text-right px-5 py-2">Buyurtmalar</th>
                <th className="text-right px-5 py-2">Ulushi</th>
              </tr>
            </thead>
            <tbody>
              {cancelStats.map((c) => (
                <tr key={c.code} className="border-b border-border last:border-0">
                  <td className="px-5 py-2.5 font-semibold">{c.label}</td>
                  <td className="px-5 py-2.5 text-right tabular-nums">{c.count}</td>
                  <td className="px-5 py-2.5 text-right tabular-nums text-ink-soft">{Math.round((c.count / cancelRows.length) * 100)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
