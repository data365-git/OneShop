import { parsePageSize } from "@/lib/page-size";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { getSession, hasPermission } from "@/lib/auth";
import { fmtDate, fmtMonth } from "@/lib/date-format";
import PageHeader from "@/components/page-header";
import SectionTabs from "@/components/section-tabs";
import EmptyState from "@/components/empty-state";
import { STAFF_TABS } from "@/components/staff/staff-tabs";
import { formatMoney } from "@/lib/utils";
import ListToolbar from "@/components/list-toolbar";
import Pagination from "@/components/pagination";
import { tashkentDayEnd, tashkentDayStart, tashkentToday, toTashkentParts, transactionNumber } from "@/lib/finance-core";
import { payrollRemaining } from "@/lib/staff-core";
import { Wallet } from "lucide-react";
import PaySalaryButton from "./pay-salary-button";
import PayrollRows, { type PayrollRowData } from "./payroll-rows";
import type { Currency, Prisma } from "@prisma/client";

export const dynamic = "force-dynamic";

export default async function PayrollPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string; sort?: string; size?: string; oy?: string; xodim?: string; cur?: string; hisob?: string; from?: string; to?: string }>;
}) {
  const sp = await searchParams;
  const session = await getSession();
  const canWrite = hasPermission(session, "payroll.write");
  const pageSize = parsePageSize(sp.size, [20, 50, 100], 20);
  const pageNum = Math.max(1, Number(sp.page) || 1);
  const currentMonth = tashkentToday().slice(0, 7);
  const summaryMonth = sp.oy && /^\d{4}-\d{2}$/.test(sp.oy) ? sp.oy : currentMonth;
  function hrefWith(patch: Record<string, string | undefined>) {
    const params = new URLSearchParams();
    const merged: Record<string, string | undefined> = { ...sp, ...patch };
    for (const [k, v] of Object.entries(merged)) if (v) params.set(k, v);
    const qs = params.toString();
    return qs ? `/xodimlar/oylik?${qs}` : "/xodimlar/oylik";
  }

  // Sana va hisob filtri - to'lovlar (moliya operatsiyasi) bo'yicha: kamida bitta mos to'lovi bor hisoblashlar
  let idsByPayment: string[] | null = null;
  if (sp.from || sp.to || sp.hisob) {
    const ps = await prisma.payment.findMany({
      where: {
        sourceType: "PAYROLL",
        deletedAt: null,
        ...(sp.hisob ? { accountId: sp.hisob } : {}),
        ...(sp.from || sp.to
          ? {
              date: {
                ...(sp.from ? { gte: tashkentDayStart(sp.from) } : {}),
                ...(sp.to ? { lte: tashkentDayEnd(sp.to) } : {}),
              },
            }
          : {}),
      },
      select: { sourceId: true },
    });
    idsByPayment = ps.map((p) => p.sourceId).filter((v): v is string => !!v);
  }

  const where: Prisma.PayrollAccrualWhereInput = {
    ...(sp.oy ? { period: sp.oy } : {}),
    ...(sp.xodim ? { employeeId: sp.xodim } : {}),
    ...(sp.cur ? { currency: sp.cur as Currency } : {}),
    ...(idsByPayment ? { id: { in: idsByPayment } } : {}),
    ...(sp.q ? { employee: { is: { counterparty: { is: { name: { contains: sp.q, mode: "insensitive" } } } } } } : {}),
  };
  const orderBy: Prisma.PayrollAccrualOrderByWithRelationInput[] =
    sp.sort === "old" ? [{ period: "asc" }, { createdAt: "asc" }]
    : sp.sort === "amount_desc" ? [{ amount: "desc" }]
    : sp.sort === "amount_asc" ? [{ amount: "asc" }]
    : sp.sort === "name" ? [{ employee: { counterparty: { name: "asc" } } }, { period: "desc" }]
    : [{ period: "desc" }, { createdAt: "desc" }];

  const [visible, totalCount, totals, allEmployees, accounts, periodRows, monthPayments] = await Promise.all([
    prisma.payrollAccrual.findMany({
      where,
      orderBy,
      skip: (pageNum - 1) * pageSize,
      take: pageSize,
      include: { employee: { include: { counterparty: { select: { name: true } } } } },
    }),
    prisma.payrollAccrual.count({ where }),
    prisma.payrollAccrual.groupBy({ by: ["currency"], where, _sum: { amount: true } }),
    prisma.employee.findMany({
      where: { counterparty: { is: { deletedAt: null } } },
      select: {
        counterpartyId: true, position: true, baseSalary: true, salaryCurrency: true, salaryType: true, kpiPercentage: true,
        counterparty: { select: { name: true, status: true } },
      },
      orderBy: { counterparty: { name: "asc" } },
    }),
    prisma.account.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, currency: true } }),
    prisma.payrollAccrual.findMany({ distinct: ["period"], select: { period: true }, orderBy: { period: "desc" }, take: 24 }),
    prisma.payrollAccrual.findMany({ where: { period: summaryMonth }, select: { employeeId: true, amount: true, currency: true } }),
  ]);
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  // To'lov formasi faqat ishlayotgan xodimlar uchun; tarix filtrida hammasi
  const payable = allEmployees.filter((e) => e.counterparty.status !== "inactive");
  const employeeOpts = payable.map((e) => ({ id: e.counterpartyId, name: e.counterparty.name, position: e.position, salaryCurrency: e.salaryCurrency }));

  // Tanlangan oy bo'yicha: asos oylik / to'langan / qoldiq
  const paidBy = new Map<string, { amount: number; currency: string }[]>();
  for (const p of monthPayments) paidBy.set(p.employeeId, [...(paidBy.get(p.employeeId) ?? []), p]);
  const summary = payable
    .filter((e) => e.baseSalary > 0 || paidBy.has(e.counterpartyId))
    .map((e) => ({ e, ...payrollRemaining(e.baseSalary, e.salaryCurrency, paidBy.get(e.counterpartyId) ?? []) }));

  const payments = await prisma.payment.findMany({
    where: { sourceType: "PAYROLL", sourceId: { in: visible.map((a) => a.id) }, deletedAt: null },
    select: { id: true, seq: true, sourceId: true, accountId: true, date: true, account: { select: { name: true } } },
  });
  const payOf = new Map(payments.map((p) => [p.sourceId, p]));
  const rows: PayrollRowData[] = visible.map((a) => {
    const p = payOf.get(a.id);
    const date = toTashkentParts(p?.date ?? a.createdAt).date;
    return {
      id: a.id,
      employeeId: a.employeeId,
      employeeName: a.employee.counterparty.name,
      position: a.employee.position,
      period: a.period,
      amount: a.amount,
      currency: a.currency,
      note: a.note ?? "",
      accountId: p?.accountId ?? "",
      accountName: p?.account?.name ?? null,
      date,
      dateLabel: fmtDate(date),
      txHref: p ? `/moliya/tranzaksiyalar?q=${transactionNumber(p.seq)}&open=${p.id}` : null,
    };
  });
  const filtered = !!(sp.q || sp.oy || sp.xodim || sp.cur || sp.hisob || sp.from || sp.to);

  return (
    <div>
      <PageHeader
        title="Oyliklar"
        subtitle="Xodimlar oylik to'lovlari va qoldiq"
        actions={canWrite ? <PaySalaryButton employees={employeeOpts} accounts={accounts} /> : undefined}
      />
      <SectionTabs tabs={STAFF_TABS} />
      <ListToolbar
        settings={{
          pageKey: "xodimlar-oylik",
          title: "Oyliklar",
          sizes: [20, 50, 100],
          defaultSize: 20,
          sorts: [
            { key: "new", label: "Avval yangi oylar" },
            { key: "old", label: "Avval eski oylar" },
            { key: "amount_desc", label: "Summa (katta -> kichik)" },
            { key: "amount_asc", label: "Summa (kichik -> katta)" },
            { key: "name", label: "Xodim (A-Z)" },
          ],
          defaultSort: "new",
        }}
        searchPlaceholder="Xodim ismi bo'yicha qidirish…"
        selects={[
          { key: "oy", label: "Oy", options: periodRows.map((p) => ({ value: p.period, label: fmtMonth(p.period) })) },
          { key: "xodim", label: "Xodim", options: allEmployees.map((e) => ({ value: e.counterpartyId, label: e.counterparty.name })) },
          { key: "cur", label: "Valyuta", options: ["UZS", "USD", "EUR", "RUB"].map((c) => ({ value: c, label: c })) },
          { key: "hisob", label: "Hisob", options: accounts.map((a) => ({ value: a.id, label: `${a.name} (${a.currency})` })) },
        ]}
        dateRange={{ label: "To'lov sanasi" }}
      />

      {summary.length > 0 && (
        <div className="panel overflow-x-auto mb-4">
          <div className="px-5 py-3 border-b border-border flex items-center gap-2">
            <Wallet size={16} className="text-primary" />
            <h2 className="font-bold text-[15px]">{fmtMonth(summaryMonth)} - hisob-kitob</h2>
            <span className="text-xs text-ink-soft">Belgilangan oylikdan qancha to&apos;langan va qancha qolgan</span>
          </div>
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
                <th className="text-left px-5 py-2.5">Xodim</th>
                <th className="text-right px-5 py-2.5">Oylik</th>
                <th className="text-right px-5 py-2.5">To&apos;langan</th>
                <th className="text-right px-5 py-2.5">Qoldiq</th>
                {canWrite && <th className="text-right px-5 py-2.5">Amal</th>}
              </tr>
            </thead>
            <tbody>
              {summary.map(({ e, base, paid, paidOther, remaining, over }) => (
                <tr key={e.counterpartyId} className="border-b border-border/50">
                  <td className="px-5 py-2.5">
                    <Link href={`/xodimlar/${encodeURIComponent(e.counterpartyId)}`} className="font-semibold text-primary hover:underline">
                      {e.counterparty.name}
                    </Link>
                    <div className="text-xs text-ink-soft">
                      {e.position ?? ""}
                      {e.salaryType !== "FIXED" && ` ${e.position ? "- " : ""}${e.salaryType === "KPI" ? "KPI" : "Aralash"} ${e.kpiPercentage}% (qo'lda hisoblanadi)`}
                    </div>
                  </td>
                  <td className="px-5 py-2.5 text-right tabular-nums whitespace-nowrap">{base > 0 ? formatMoney(base, e.salaryCurrency) : <span className="text-ink-soft">belgilanmagan</span>}</td>
                  <td className={`px-5 py-2.5 text-right tabular-nums whitespace-nowrap ${paid > 0 ? "text-success" : "text-ink-soft"}`}>
                    {formatMoney(paid, e.salaryCurrency)}
                    {Object.entries(paidOther).map(([c, v]) => (
                      <div key={c} className="text-xs text-ink-soft">
                        + {formatMoney(v, c)}
                      </div>
                    ))}
                  </td>
                  <td className="px-5 py-2.5 text-right tabular-nums whitespace-nowrap font-semibold">
                    {remaining > 0 ? (
                      <span className="text-danger">{formatMoney(remaining, e.salaryCurrency)}</span>
                    ) : over > 0 ? (
                      <span className="text-warning" title="Belgilangandan ko'p to'langan">+{formatMoney(over, e.salaryCurrency)} ortiqcha</span>
                    ) : base > 0 ? (
                      <span className="text-success">To&apos;liq to&apos;langan</span>
                    ) : (
                      "-"
                    )}
                  </td>
                  {canWrite && (
                    <td className="px-5 py-2 text-right">
                      <PaySalaryButton
                        employees={employeeOpts}
                        accounts={accounts}
                        label="To'lash"
                        variant="small"
                        prefill={{ employeeId: e.counterpartyId, period: summaryMonth, amount: remaining > 0 ? remaining : undefined }}
                      />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="panel overflow-hidden">
        <h2 className="px-5 py-3 border-b border-border font-bold text-[15px]">To&apos;lovlar tarixi</h2>
        {rows.length === 0 ? (
          filtered ? (
            <EmptyState
              title="Filtr bo'yicha hech narsa topilmadi"
              message="Qidiruv yoki filtrlarni o'zgartirib ko'ring"
              icon={<Wallet size={22} />}
              action={
                <Link href="/xodimlar/oylik" className="btn-soft">
                  Filtrni tozalash
                </Link>
              }
            />
          ) : (
            <EmptyState
              title="Oylik to'lovlari yo'q"
              message={canWrite ? "Birinchi oylik yoki avansni to'lang" : "Hozircha to'lov qilinmagan"}
              icon={<Wallet size={22} />}
              action={canWrite ? <PaySalaryButton employees={employeeOpts} accounts={accounts} /> : undefined}
            />
          )
        ) : (
          <PayrollRows
            rows={rows}
            employees={employeeOpts}
            accounts={accounts}
            canWrite={canWrite}
            footer={
              <tfoot>
                <tr className="border-t border-border bg-panel-2 font-bold">
                  <td colSpan={4} className="px-5 py-3 text-ink-soft">
                    Jami{filtered ? " (filtr bo'yicha)" : ""} - {totalCount} ta yozuv
                  </td>
                  <td className="px-5 py-3 text-right tabular-nums whitespace-nowrap">
                    {totals.map((t) => (
                      <div key={t.currency}>{formatMoney(t._sum.amount ?? 0, t.currency)}</div>
                    ))}
                  </td>
                  <td colSpan={2} />
                </tr>
              </tfoot>
            }
          />
        )}
        <Pagination page={pageNum} totalPages={totalPages} totalCount={totalCount} pageSize={pageSize} buildHref={(p) => hrefWith({ page: String(p) })} />
      </div>
    </div>
  );
}
