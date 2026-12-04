import Link from "next/link";
import AnimatedNumber from "@/components/animated-number";
import { prisma } from "@/lib/prisma";
import { EFFECTIVE_PAYMENT_WHERE, tashkentToday } from "@/lib/finance-core";
import PageHeader from "@/components/page-header";
import { cn, formatMoney } from "@/lib/utils";
import { orderStatusLabel } from "@/lib/labels";
import { ChevronRight, Users } from "lucide-react";

export const dynamic = "force-dynamic";

const PERIODS = [
  { key: "month", label: "Shu oy" },
  { key: "prev", label: "O'tgan oy" },
  { key: "quarter", label: "Oxirgi 3 oy" },
  { key: "year", label: "Shu yil" },
] as const;
type PeriodKey = (typeof PERIODS)[number]["key"];

/** Toshkent vaqti bo'yicha davr chegaralari (UTC+5) */
function periodRange(key: PeriodKey): { from: Date; to: Date } {
  const [y, m] = tashkentToday().split("-").map(Number);
  const at = (yy: number, mm: number) => new Date(Date.UTC(yy, mm - 1, 1) - 5 * 3600_000);
  if (key === "prev") return { from: at(y, m - 1), to: at(y, m) };
  if (key === "quarter") return { from: at(y, m - 2), to: at(y, m + 1) };
  if (key === "year") return { from: at(y, 1), to: at(y + 1, 1) };
  return { from: at(y, m), to: at(y, m + 1) };
}

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ davr?: string }> }) {
  const sp = await searchParams;
  const period: PeriodKey = PERIODS.some((p) => p.key === sp.davr) ? (sp.davr as PeriodKey) : "month";
  const { from, to } = periodRange(period);
  const inPeriod = { gte: from, lt: to };

  const [ordersByStatus, salesByEmployee, topProducts, income, expense] = await Promise.all([
    prisma.order.groupBy({
      by: ["status"],
      where: { createdAt: inPeriod },
      _count: true,
      _sum: { agreedAmount: true },
    }),
    prisma.order.groupBy({
      by: ["sellerEmployeeId"],
      where: {
        sellerEmployeeId: { not: null },
        status: { not: "CANCELLED" },
        createdAt: inPeriod,
      },
      _count: true,
      _sum: { agreedAmount: true },
      orderBy: { _sum: { agreedAmount: "desc" } },
      take: 10,
    }),
    prisma.orderItem.groupBy({
      by: ["catalogProductId"],
      where: { order: { createdAt: inPeriod, status: { not: "CANCELLED" } } },
      _sum: { quantity: true },
      orderBy: { _sum: { quantity: "desc" } },
      take: 10,
    }),
    prisma.payment.aggregate({
      where: {
        type: { in: ["CASH_IN", "BANK_IN"] },
        ...EFFECTIVE_PAYMENT_WHERE,
        date: inPeriod,
      },
      _sum: { amount: true },
    }),
    prisma.payment.aggregate({
      where: {
        type: { in: ["CASH_OUT", "BANK_OUT"] },
        ...EFFECTIVE_PAYMENT_WHERE,
        date: inPeriod,
      },
      _sum: { amount: true },
    }),
  ]);

  const sellerIds = salesByEmployee
    .map((s) => s.sellerEmployeeId)
    .filter(Boolean) as string[];
  const productIds = topProducts.map((p) => p.catalogProductId);

  const [sellers, products] = await Promise.all([
    sellerIds.length
      ? prisma.counterparty.findMany({
          where: { id: { in: sellerIds } },
          select: { id: true, name: true },
        })
      : Promise.resolve([]),
    productIds.length
      ? prisma.catalogProduct.findMany({
          where: { id: { in: productIds } },
          select: { id: true, name: true, sku: true },
        })
      : Promise.resolve([]),
  ]);

  const sellerMap = Object.fromEntries(sellers.map((s) => [s.id, s.name]));
  const productMap = Object.fromEntries(products.map((p) => [p.id, p]));

  const netProfit = (income._sum.amount ?? 0) - (expense._sum.amount ?? 0);

  const periodLabel = PERIODS.find((p) => p.key === period)!.label.toLowerCase();
  const kpi = [
    { label: "Daromad", value: income._sum.amount ?? 0, cls: "text-success" },
    { label: "Xarajat", value: expense._sum.amount ?? 0, cls: "text-danger" },
    { label: "Sof foyda", value: netProfit, cls: netProfit >= 0 ? "text-ink" : "text-danger" },
  ];
  const rank = (i: number) => (
    <span className="w-6 h-6 shrink-0 rounded-lg bg-slate-100 text-slate-700 text-[11px] font-bold grid place-items-center tabular-nums">{i + 1}</span>
  );
  const empty = <p className="px-5 py-6 text-[13px] text-ink-soft text-center">Bu davrda ma&apos;lumot yo&apos;q</p>;

  return (
    <div>
      <PageHeader
        title="Hisobotlar"
        subtitle={`Ko'rsatkichlar: ${periodLabel}`}
        actions={
          <Link href="/hisobotlar/mijoz-marja" className="btn-soft">
            <Users size={15} /> Mijoz marja hisoboti <ChevronRight size={15} />
          </Link>
        }
      />

      <div className="flex items-center gap-1 mb-4 overflow-x-auto">
        {PERIODS.map((p) => (
          <Link
            key={p.key}
            href={p.key === "month" ? "/hisobotlar" : `/hisobotlar?davr=${p.key}`}
            className={cn(
              "px-3 py-1.5 rounded-lg text-[13px] font-semibold whitespace-nowrap transition-colors",
              period === p.key ? "bg-[#0f172a] text-white dark:bg-slate-800 dark:text-[#0f172a]" : "text-slate-600 hover:text-ink hover:bg-slate-100"
            )}
          >
            {p.label}
          </Link>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
        {kpi.map((k) => (
          <div key={k.label} className="panel p-5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-ink-soft">{k.label}</p>
            <p className={cn("text-[22px] font-extrabold tabular-nums mt-1", k.cls)}>
              <AnimatedNumber value={k.value} kind="money" />
            </p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        <section className="panel overflow-hidden">
          <h3 className="px-5 py-3 border-b border-border font-bold text-[15px]">Buyurtmalar holati bo&apos;yicha</h3>
          {ordersByStatus.length === 0 ? (
            empty
          ) : (
            <ul className="divide-y divide-border">
              {ordersByStatus.map((s) => (
                <li key={s.status} className="px-5 py-2.5 flex items-center justify-between gap-3 text-[13px]">
                  <span>{orderStatusLabel[s.status]}</span>
                  <span className="flex items-center gap-3 tabular-nums">
                    <span className="text-ink-soft whitespace-nowrap">{formatMoney(s._sum.agreedAmount ?? 0, "UZS")}</span>
                    <span className="font-bold w-8 text-right">{s._count}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="panel overflow-hidden">
          <h3 className="px-5 py-3 border-b border-border font-bold text-[15px]">TOP sotuvchilar</h3>
          {salesByEmployee.length === 0 ? (
            empty
          ) : (
            <ul className="divide-y divide-border">
              {salesByEmployee.map((s, i) => (
                <li key={s.sellerEmployeeId} className="px-5 py-2.5 flex items-center justify-between gap-3 text-[13px]">
                  <span className="flex items-center gap-2.5 min-w-0">
                    {rank(i)}
                    <span className="truncate font-semibold">{sellerMap[s.sellerEmployeeId ?? ""] ?? "-"}</span>
                    <span className="text-xs text-ink-soft whitespace-nowrap">{s._count} ta</span>
                  </span>
                  <span className="font-bold tabular-nums whitespace-nowrap">{formatMoney(s._sum.agreedAmount ?? 0, "UZS")}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="panel overflow-hidden lg:col-span-2">
          <h3 className="px-5 py-3 border-b border-border font-bold text-[15px]">TOP mahsulotlar (sotilgan miqdor)</h3>
          {topProducts.length === 0 ? (
            empty
          ) : (
            <ul className="grid grid-cols-1 md:grid-cols-2 md:divide-x divide-border">
              {[topProducts.slice(0, 5), topProducts.slice(5)].map((col, c) => (
                <li key={c} className="divide-y divide-border">
                  {col.map((p, j) => (
                    <div key={p.catalogProductId} className="px-5 py-2.5 flex items-center justify-between gap-3 text-[13px]">
                      <span className="flex items-center gap-2.5 min-w-0">
                        {rank(c * 5 + j)}
                        <span className="min-w-0">
                          <span className="block font-semibold truncate">{productMap[p.catalogProductId]?.name ?? "-"}</span>
                          {productMap[p.catalogProductId]?.sku && (
                            <span className="block text-xs text-ink-soft">{productMap[p.catalogProductId]?.sku}</span>
                          )}
                        </span>
                      </span>
                      <span className="font-bold tabular-nums">{p._sum.quantity ?? 0}</span>
                    </div>
                  ))}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
