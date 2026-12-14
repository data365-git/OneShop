import { parsePageSize } from "@/lib/page-size";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import AnimatedNumber from "@/components/animated-number";
import PageHeader from "@/components/page-header";
import EmptyState from "@/components/empty-state";
import Pagination from "@/components/pagination";
import { formatMoney } from "@/lib/utils";
import { getSession, hasPermission } from "@/lib/auth";
import { CreditCard, ArrowDownLeft, ArrowUpRight, AlertTriangle, Clock, CircleAlert, Repeat } from "lucide-react";
import { buildPaymentWhere, paymentInclude, toPaymentRow, type PaymentFilters } from "@/lib/finance";
import { EFFECTIVE_PAYMENT_WHERE, IN_TYPES, OUT_TYPES, shiftDay, tashkentDayEnd, tashkentToday } from "@/lib/finance-core";
import { loadFinanceOptions } from "@/lib/finance-options";
import { accountActivity } from "@/lib/finance-stats";
import FinanceFilters from "@/components/finance/filters";
import { TX_COLUMNS } from "@/lib/finance-columns";
import NewPaymentButtons from "@/components/finance/new-payment-button";
import TransactionsTable from "@/components/finance/transactions-table";
import ExportCsvButton from "@/components/finance/export-csv-button";
import AccountCards, { totalsByCurrency } from "@/components/finance/account-cards";
import type { Prisma } from "@prisma/client";

export const dynamic = "force-dynamic";

const SIZES = [25, 50, 100];

type SP = PaymentFilters & { page?: string; open?: string; sort?: string; size?: string };

export default async function TransactionsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const session = await getSession();
  const canWrite = hasPermission(session, "finance.write");
  const pageNum = Math.max(1, Number(sp.page) || 1);
  const PAGE_SIZE = parsePageSize(sp.size, SIZES, 50);
  const where = buildPaymentWhere(sp);
  const effective: Prisma.PaymentWhereInput = { AND: [where, EFFECTIVE_PAYMENT_WHERE] };

  const soon = tashkentDayEnd(shiftDay(tashkentToday(), 3));
  const [rows, totalCount, options, accounts, kirim, chiqim, pendingCount, noRateCount, noRateFirst, dueRecurring, activity, overduePlanned] =
    await Promise.all([
      prisma.payment.findMany({
        where,
        orderBy:
          sp.sort === "old"
            ? [{ date: "asc" }, { seq: "asc" }]
            : sp.sort === "sum_desc"
              ? [{ amount: "desc" }, { date: "desc" }]
              : sp.sort === "sum_asc"
                ? [{ amount: "asc" }, { date: "desc" }]
                : [{ date: "desc" }, { seq: "desc" }],
        skip: (pageNum - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
        include: paymentInclude,
      }),
      prisma.payment.count({ where }),
      loadFinanceOptions(),
      prisma.account.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
      prisma.payment.groupBy({ by: ["currency"], where: { AND: [effective, { type: { in: IN_TYPES } }] }, _sum: { amount: true } }),
      prisma.payment.groupBy({ by: ["currency"], where: { AND: [effective, { type: { in: OUT_TYPES } }] }, _sum: { amount: true } }),
      prisma.payment.count({ where: { deletedAt: null, status: "PENDING" } }),
      prisma.payment.count({ where: buildPaymentWhere({ norate: "1" }) }),
      prisma.payment.findFirst({ where: buildPaymentWhere({ norate: "1" }), select: { id: true } }),
      prisma.recurringPayment.findMany({ where: { isActive: true, nextDueOn: { lte: soon } }, select: { id: true } }),
      accountActivity(),
      // Muddati o'tgan, hali to'lanmagan rejalangan to'lovlar
      prisma.plannedPayment.count({ where: { status: "PLANNED", deletedAt: null, dueDate: { lt: new Date(`${tashkentToday()}T00:00:00Z`) } } }),
    ]);
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const hasFilters = Object.entries(sp).some(([k, v]) => typeof v === "string" && v && !["page", "open", "sort", "size", "view"].includes(k));

  const totals = totalsByCurrency(accounts);
  const primary = totals[0]?.[0] ?? "UZS";
  const primaryTotal = totals[0]?.[1] ?? 0;
  const sumFor = (g: { currency: string; _sum: { amount: number | null } }[], c: string) =>
    g.find((x) => x.currency === c)?._sum.amount ?? 0;
  const otherFlows = [...new Set([...kirim, ...chiqim].map((g) => g.currency))].filter((c) => c !== primary);

  // Muhim ogohlantirishlar - bosilganda ro'yxat shu muammoga filtrlanadi
  const alerts: { key: string; tone: "danger" | "warning"; icon: React.ReactNode; title: string; detail: string; href: string; action: string }[] = [];
  for (const a of accounts.filter((x) => x.balanceCache < 0)) {
    alerts.push({
      key: `minus-${a.id}`,
      tone: "danger",
      icon: <CircleAlert size={16} />,
      title: `"${a.name}" hisobi minusda`,
      detail: `Qoldiq: ${formatMoney(a.balanceCache, a.currency)}`,
      href: `/moliya/tranzaksiyalar?account=${a.id}`,
      action: "Hisob operatsiyalari",
    });
  }
  if (pendingCount > 0) {
    alerts.push({
      key: "pending",
      tone: "warning",
      icon: <Clock size={16} />,
      title: `${pendingCount} ta operatsiya tasdiqlanmagan (kutilmoqda)`,
      detail: "Ular balansga kirmaydi - tekshirib, holatini o'zgartiring",
      href: "/moliya/tranzaksiyalar?status=PENDING",
      action: "Ko'rsatish",
    });
  }
  if (noRateCount > 0) {
    alerts.push({
      key: "norate",
      tone: "warning",
      icon: <AlertTriangle size={16} />,
      title: `${noRateCount} ta operatsiyada kurs kiritilmagan`,
      detail: "Ular dollar hisobiga kirmaydi - qatorni bosib, kursini yozing",
      href: noRateCount === 1 && noRateFirst ? `/moliya/tranzaksiyalar?norate=1&open=${noRateFirst.id}` : "/moliya/tranzaksiyalar?norate=1",
      action: noRateCount === 1 ? "Operatsiyani ochish" : "Shu operatsiyalarni ko'rsatish",
    });
  }
  if (overduePlanned > 0) {
    alerts.push({
      key: "planned",
      tone: "danger",
      icon: <CircleAlert size={16} />,
      title: `${overduePlanned} ta rejalangan to'lov muddati o'tgan`,
      detail: "To'langan bo'lsa, \"To'landi\" deb belgilang",
      href: "/moliya/prognoz#rejalangan",
      action: "Rejalangan to'lovlar",
    });
  }
  if (dueRecurring.length > 0) {
    alerts.push({
      key: "recurring",
      tone: "warning",
      icon: <Repeat size={16} />,
      title: `${dueRecurring.length} ta takroriy to'lov muddati yaqin yoki o'tgan`,
      detail: "Obunalar va doimiy xizmatlar",
      href: "/moliya/takroriy",
      action: "Takroriy to'lovlar",
    });
  }

  function hrefFor(p: number) {
    const params = new URLSearchParams(
      Object.entries(sp).filter(([k, v]) => typeof v === "string" && v && k !== "open") as [string, string][]
    );
    params.set("page", String(p));
    return `/moliya/tranzaksiyalar?${params.toString()}`;
  }

  return (
    <div>
      <PageHeader
        title="Tranzaksiyalar"
        subtitle="Barcha pul harakatlari bir joyda"
        actions={canWrite ? <NewPaymentButtons options={options} /> : undefined}
      />

      {alerts.length > 0 && (
        <div className="space-y-2 mb-4" role="region" aria-label="Muhim ogohlantirishlar">
          {alerts.map((a) => (
            <div
              key={a.key}
              className={
                a.tone === "danger"
                  ? "alert-strip is-danger"
                  : "alert-strip"
              }
            >
              <span className="shrink-0">{a.icon}</span>
              <p className="flex-1 min-w-[200px]">
                <span className="font-bold">{a.title}</span>
                <span className="opacity-80"> - {a.detail}</span>
              </p>
              <Link href={a.href} className="text-xs font-bold underline underline-offset-2 whitespace-nowrap">
                {a.action}
              </Link>
            </div>
          ))}
        </div>
      )}

      <div className="panel p-5 mb-4 flex flex-col lg:flex-row lg:items-center gap-5 lg:gap-8">
        <div className="lg:pr-8 lg:border-r lg:border-border shrink-0">
          <p className="text-[11px] font-bold text-ink-soft uppercase tracking-wider">Jami balans</p>
          <p className="sr-only">Faol hisoblardagi hozirgi qoldiq, filtrga bog&apos;liq emas</p>
          <p className="text-[26px] font-extrabold text-ink tabular-nums mt-1 leading-none">
            <AnimatedNumber value={primaryTotal} kind="money" currency={primary} />
          </p>
          {totals.length > 1 && (
            <p className="mt-2.5 text-xs text-ink-soft tabular-nums">
              {totals
                .slice(1)
                .map(([c, s]) => formatMoney(s, c))
                .join(" · ")}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-8 sm:gap-10">
          <div>
            <div className="flex items-center gap-1.5">
              <span className="w-6 h-6 rounded-lg bg-emerald-50 text-emerald-700 grid place-items-center">
                <ArrowDownLeft size={13} />
              </span>
              <span className="text-[11px] font-bold text-ink-soft uppercase tracking-wider">Kirim</span>
            </div>
            <p className="text-lg font-bold text-success tabular-nums mt-1.5 leading-none">
              <AnimatedNumber value={sumFor(kirim, primary)} kind="money" currency={primary} />
            </p>
            <p className="text-[11px] text-ink-soft mt-1">{hasFilters ? "Filtr bo'yicha" : "Barcha vaqt"}</p>
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="w-6 h-6 rounded-lg bg-rose-50 text-rose-600 grid place-items-center">
                <ArrowUpRight size={13} />
              </span>
              <span className="text-[11px] font-bold text-ink-soft uppercase tracking-wider">Chiqim</span>
            </div>
            <p className="text-lg font-bold text-danger tabular-nums mt-1.5 leading-none">
              <AnimatedNumber value={sumFor(chiqim, primary)} kind="money" currency={primary} />
            </p>
            <p className="text-[11px] text-ink-soft mt-1">{hasFilters ? "Filtr bo'yicha" : "Barcha vaqt"}</p>
          </div>
          <div>
            <span className="text-[11px] font-bold text-ink-soft uppercase tracking-wider">Farq</span>
            {(() => {
              const diff = sumFor(kirim, primary) - sumFor(chiqim, primary);
              return (
                <p className={`text-lg font-bold tabular-nums mt-1.5 leading-none ${diff > 0 ? "text-success" : diff < 0 ? "text-danger" : "text-ink"}`}>
                  {diff > 0 ? "+" : diff < 0 ? "-" : ""}
                  {formatMoney(Math.abs(diff), primary)}
                </p>
              );
            })()}
            <p className="text-[11px] text-ink-soft mt-1">{hasFilters ? "Filtr bo'yicha" : "Barcha vaqt"}</p>
          </div>
          {otherFlows.length > 0 && (
            <div className="text-xs text-ink-soft tabular-nums space-y-0.5">
              {otherFlows.map((c) => (
                <p key={c}>
                  {c}: <span className="text-success">+{formatMoney(sumFor(kirim, c), c)}</span>{" "}
                  <span className="text-danger">-{formatMoney(sumFor(chiqim, c), c)}</span>
                </p>
              ))}
            </div>
          )}
        </div>
      </div>

      {accounts.length > 0 && (
        <AccountCards accounts={accounts} monthDelta={activity.monthDelta} lastActivity={activity.lastActivity} />
      )}

      <div className="mb-4">
        <FinanceFilters
          options={options}
          actions={<ExportCsvButton />}
          settings={{
            pageKey: "tranzaksiyalar",
            title: "Tranzaksiyalar",
            sorts: [
              { key: "new", label: "Avval yangilari" },
              { key: "old", label: "Avval eskilari" },
              { key: "sum_desc", label: "Summa: kattadan kichikka" },
              { key: "sum_asc", label: "Summa: kichikdan kattaga" },
            ],
            defaultSort: "new",
            sizes: SIZES,
            defaultSize: 50,
            columns: TX_COLUMNS,
          }}
        />
      </div>

      <div className="panel overflow-hidden">
        {rows.length === 0 ? (
          hasFilters ? (
            <EmptyState
              title="Filtr bo'yicha hech narsa topilmadi"
              icon={<CreditCard size={22} />}
              action={
                <Link href="/moliya/tranzaksiyalar" className="btn-soft">
                  Filtrni tozalash
                </Link>
              }
            />
          ) : (
            <EmptyState title="Tranzaksiyalar yo'q" message={canWrite ? "Yuqoridagi tugmalar bilan birinchi kirim yoki chiqimni qo'shing" : undefined} icon={<CreditCard size={22} />} />
          )
        ) : (
          <TransactionsTable rows={rows.map(toPaymentRow)} options={options} canWrite={canWrite} openId={sp.open ?? null} />
        )}
        <Pagination page={pageNum} totalPages={totalPages} totalCount={totalCount} pageSize={PAGE_SIZE} buildHref={hrefFor} />
      </div>
    </div>
  );
}
