import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import AnimatedNumber from "@/components/animated-number";
import PageHeader from "@/components/page-header";
import EmptyState from "@/components/empty-state";
import Pagination from "@/components/pagination";
import { cn, formatMoney } from "@/lib/utils";
import { accountTypeLabel, paymentSourceLabel } from "@/lib/labels";
import { CreditCard, TrendingUp, TrendingDown, Wallet } from "lucide-react";
import { paymentEffects, round2, tashkentDayStart, tashkentToday } from "@/lib/finance-core";
import { paymentInclude, toPaymentRow } from "@/lib/finance";
import { DirBadge, StatusBadge } from "@/components/finance/ui";
import FinanceTabs from "@/components/finance/finance-tabs";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 50;

// Hisob ko'chirmasi: eng yangisi tepada, har operatsiyadan keyingi qoldiq.
// Qoldiq hozirgi balansdan orqaga qarab hisoblanadi - shuning uchun u doim
// hisob kartasidagi balansga to'g'ri keladi.
export default async function AccountLedgerPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ page?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const pageNum = Math.max(1, Number(sp.page) || 1);
  const account = await prisma.account.findUnique({ where: { id } });
  if (!account) notFound();

  const involve = { OR: [{ accountId: id }, { targetAccountId: id }], deletedAt: null };
  const all = await prisma.payment.findMany({
    where: involve,
    orderBy: [{ date: "desc" }, { seq: "desc" }],
    select: {
      id: true,
      date: true,
      type: true,
      amount: true,
      status: true,
      accountId: true,
      targetAccountId: true,
      targetAmount: true,
      orderId: true,
      deletedAt: true,
      voidedAt: true,
    },
  });

  // Har qatordan keyingi qoldiq (yangidan eskiga)
  const balanceAfter = new Map<string, number>();
  const deltaOf = new Map<string, number>();
  let bal = account.balanceCache;
  let income = 0;
  let expense = 0;
  let monthIn = 0;
  let monthOut = 0;
  const monthStart = tashkentDayStart(`${tashkentToday().slice(0, 7)}-01`);
  for (const p of all) {
    const d = paymentEffects(p).accounts[id] ?? 0;
    deltaOf.set(p.id, d);
    balanceAfter.set(p.id, round2(bal));
    bal -= d;
    if (d > 0) income += d;
    else expense -= d;
    if (p.date >= monthStart) {
      if (d > 0) monthIn += d;
      else monthOut -= d;
    }
  }
  const opening = round2(bal);

  const pageIds = all.slice((pageNum - 1) * PAGE_SIZE, pageNum * PAGE_SIZE).map((p) => p.id);
  const rows = (
    await prisma.payment.findMany({
      where: { id: { in: pageIds } },
      include: paymentInclude,
    })
  )
    .map(toPaymentRow)
    .sort((a, b) => pageIds.indexOf(a.id) - pageIds.indexOf(b.id));
  const totalPages = Math.max(1, Math.ceil(all.length / PAGE_SIZE));

  const cards = [
    { label: "Boshlang'ich qoldiq", value: opening, icon: <Wallet size={18} />, cls: "bg-slate-500" },
    { label: "Umumiy kirim", value: income, icon: <TrendingUp size={18} />, cls: "bg-success", sub: `Bu oy: +${formatMoney(monthIn, account.currency)}` },
    { label: "Umumiy chiqim", value: expense, icon: <TrendingDown size={18} />, cls: "bg-danger", sub: `Bu oy: -${formatMoney(monthOut, account.currency)}` },
  ];

  return (
    <div>
      <PageHeader
        back="/moliya/hisoblar"
        title={account.name}
        subtitle={`${accountTypeLabel[account.type]} · ${account.currency}${account.accountNumber ? ` · ${account.accountNumber}` : ""}${account.isActive ? "" : " · arxivda"}`}
        actions={
          <div className="flex items-center gap-2">
            <Link
              href={`/moliya/tranzaksiyalar?account=${account.id}`}
              className="h-9 inline-flex items-center px-3 rounded-xl border border-border text-sm font-semibold hover:bg-gray-50"
            >
              Filtrlangan ro&apos;yxat
            </Link>
            <span className={cn("chip text-base font-bold py-1.5 px-4", account.balanceCache < 0 ? "bg-danger/10 text-danger" : "bg-primary/10 text-primary")}>
              {formatMoney(account.balanceCache, account.currency)}
            </span>
          </div>
        }
      />
      <FinanceTabs />

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
        {cards.map((c) => (
          <div key={c.label} className="panel p-5">
            <div className="flex items-center gap-3 mb-2">
              <div className={cn("w-10 h-10 rounded-xl grid place-items-center text-white", c.cls)}>{c.icon}</div>
              <span className="text-sm text-ink-soft font-medium">{c.label}</span>
            </div>
            <p className="text-2xl font-bold">
              <AnimatedNumber value={c.value} kind="money" currency={account.currency} />
            </p>
            {c.sub && <p className="text-xs text-ink-soft mt-1">{c.sub}</p>}
          </div>
        ))}
      </div>

      <div className="panel overflow-hidden">
        <div className="p-4 border-b border-border flex items-center justify-between">
          <h3 className="font-bold">Ko&apos;chirma</h3>
          <span className="text-xs text-ink-soft">{all.length} ta operatsiya</span>
        </div>
        {rows.length === 0 ? (
          <EmptyState title="Operatsiyalar yo'q" message="Bu hisobda hozircha kirim yoki chiqim qilinmagan" icon={<CreditCard size={22} />} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
                  <th className="text-left px-4 py-3">Raqam</th>
                  <th className="text-left px-4 py-3">Sana</th>
                  <th className="text-left px-4 py-3">Tur</th>
                  <th className="text-left px-4 py-3">Kim / nima</th>
                  <th className="text-left px-4 py-3">Manba</th>
                  <th className="text-left px-4 py-3">Holat</th>
                  <th className="text-right px-4 py-3">Summa</th>
                  <th className="text-right px-4 py-3">Qoldiq</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => {
                  const d = deltaOf.get(p.id) ?? 0;
                  const after = balanceAfter.get(p.id) ?? 0;
                  const transferIn = p.dir === "TRANSFER" && p.targetAccountId === id;
                  return (
                    <tr key={p.id} className={cn("border-b border-border/50", (p.voided || p.status !== "CONFIRMED") && "opacity-50")}>
                      <td className="px-4 py-3 font-mono text-xs text-ink-soft">
                        <Link href={`/moliya/tranzaksiyalar?q=${p.number}&open=${p.id}`} className="hover:text-primary">
                          {p.number}
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-ink-soft whitespace-nowrap">
                        {p.dateOnly.split("-").reverse().join(".")} {p.time}
                      </td>
                      <td className="px-4 py-3">
                        <DirBadge dir={p.dir} />
                      </td>
                      <td className="px-4 py-3 max-w-[260px]">
                        <p className="font-medium truncate">
                          {p.dir === "TRANSFER"
                            ? transferIn
                              ? `← ${p.accountName}`
                              : `→ ${p.targetAccountName}`
                            : (p.counterpartyName ?? p.categoryName ?? "-")}
                        </p>
                        {p.description && <p className="text-xs text-ink-soft truncate">{p.description}</p>}
                      </td>
                      <td className="px-4 py-3 text-ink-soft">
                        {p.orderId ? (
                          <Link href={`/buyurtmalar/${p.orderId}`} className="text-primary font-semibold">
                            {p.orderNumber}
                          </Link>
                        ) : (
                          paymentSourceLabel[p.sourceType as keyof typeof paymentSourceLabel]
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={p.status} />
                      </td>
                      <td className={cn("px-4 py-3 text-right font-bold whitespace-nowrap tabular-nums", d > 0 ? "text-success" : d < 0 ? "text-danger" : "text-ink-soft")}>
                        {d > 0 ? "+" : d < 0 ? "-" : ""}
                        {formatMoney(Math.abs(d) || (transferIn ? (p.targetAmount ?? p.amount) : p.amount), account.currency)}
                      </td>
                      <td className={cn("px-4 py-3 text-right font-semibold tabular-nums whitespace-nowrap", after < 0 && "text-danger")}>
                        {formatMoney(after, account.currency)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <Pagination page={pageNum} totalPages={totalPages} totalCount={all.length} pageSize={PAGE_SIZE} buildHref={(p) => `/moliya/hisoblar/${id}?page=${p}`} />
      </div>
    </div>
  );
}
