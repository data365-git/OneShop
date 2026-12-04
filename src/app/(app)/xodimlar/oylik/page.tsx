import { prisma } from "@/lib/prisma";
import { fmtMonth } from "@/lib/date-format";
import PageHeader from "@/components/page-header";
import SectionTabs from "@/components/section-tabs";
import { STAFF_TABS } from "@/components/staff/staff-tabs";
import { formatMoney } from "@/lib/utils";
import ListToolbar from "@/components/list-toolbar";
import Pagination from "@/components/pagination";
import PaySalaryButton from "./pay-salary-button";
import DeletePayrollButton from "./delete-payroll-button";
import type { Prisma } from "@prisma/client";

export default async function PayrollPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string; sort?: string; size?: string; oy?: string; xodim?: string }>;
}) {
  const sp = await searchParams;
  const pageSize = [20, 50, 100].includes(Number(sp.size)) ? Number(sp.size) : 20;
  const pageNum = Math.max(1, Number(sp.page) || 1);
  function hrefWith(patch: Record<string, string | undefined>) {
    const params = new URLSearchParams();
    const merged: Record<string, string | undefined> = { ...sp, ...patch };
    for (const [k, v] of Object.entries(merged)) if (v) params.set(k, v);
    const qs = params.toString();
    return qs ? `/xodimlar/oylik?${qs}` : "/xodimlar/oylik";
  }

  const where: Prisma.PayrollAccrualWhereInput = {
    ...(sp.oy ? { period: sp.oy } : {}),
    ...(sp.xodim ? { employeeId: sp.xodim } : {}),
    ...(sp.q
      ? {
          employee: {
            is: {
              counterparty: {
                is: { name: { contains: sp.q, mode: "insensitive" } },
              },
            },
          },
        }
      : {}),
  };

  const [visible, totalCount, employees, accounts] = await Promise.all([
    prisma.payrollAccrual.findMany({
      where,
      orderBy: [{ period: "desc" }],
      skip: (pageNum - 1) * pageSize,
      take: pageSize,
      include: { employee: { include: { counterparty: true } } },
    }),
    prisma.payrollAccrual.count({ where }),
    prisma.employee.findMany({
      include: { counterparty: { select: { name: true } } },
      orderBy: { counterparty: { name: "asc" } },
    }),
    prisma.account.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true, currency: true },
    }),
  ]);
  const periodRows = await prisma.payrollAccrual.findMany({
    distinct: ["period"],
    select: { period: true },
    orderBy: { period: "desc" },
    take: 24,
  });
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  // Har bir yozuvni yaratgan tranzaksiyani (qaysi hisobdan to'langanini
  // bilish uchun) sourceId orqali topamiz — tahrirlash formasida hisob
  // avvaldan tanlangan holda ochiladi.
  const payments = await prisma.payment.findMany({
    where: { sourceType: "PAYROLL", sourceId: { in: visible.map((a) => a.id) } },
    select: { sourceId: true, accountId: true },
  });
  const accountByAccrualId = new Map(
    payments.map((p) => [p.sourceId, p.accountId ?? ""])
  );

  return (
    <div>
      <PageHeader
        title="Oyliklar"
        subtitle="Xodimlar oylik hisoblari"
        actions={
          <PaySalaryButton
            employees={employees.map((e) => ({
              id: e.counterpartyId,
              name: e.counterparty.name,
              position: e.position,
            }))}
            accounts={accounts}
          />
        }
      />
      <SectionTabs tabs={STAFF_TABS} />
      <ListToolbar
        settings={{ pageKey: "xodimlar-oylik", title: "Oyliklar", sizes: [20, 50, 100], defaultSize: 20 }}
        searchPlaceholder="Xodim ismi bo'yicha qidirish..."
        selects={[
          { key: "oy", label: "Oy", options: periodRows.map((p) => ({ value: p.period, label: fmtMonth(p.period) })) },
          { key: "xodim", label: "Xodim", options: employees.map((e) => ({ value: e.counterpartyId, label: e.counterparty.name })) },
        ]}
      />
      <div className="panel overflow-hidden">
        <table className="w-full text-[13px]" data-page-table="xodimlar-oylik">
          <thead>
            <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
              <th className="text-left px-5 py-3">Oy</th>
              <th className="text-left px-5 py-3">Xodim</th>
              <th className="text-left px-5 py-3">Lavozimi</th>
              <th className="text-right px-5 py-3">Summa</th>
              <th className="text-left px-5 py-3">Izoh</th>
              <th className="text-right px-5 py-3">Amal</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((a) => (
              <tr key={a.id} className="border-b border-border/50">
                <td className="px-5 py-3 font-semibold whitespace-nowrap">{fmtMonth(a.period)}</td>
                <td className="px-5 py-3">{a.employee.counterparty.name}</td>
                <td className="px-5 py-3 text-ink-soft">
                  {a.employee.position ?? "-"}
                </td>
                <td className="px-5 py-3 text-right font-semibold whitespace-nowrap">
                  {formatMoney(a.amount, a.currency)}
                </td>
                <td className="px-5 py-3 text-ink-soft">{a.note ?? "-"}</td>
                <td className="px-5 py-3">
                  <div className="flex items-center justify-end gap-1">
                    <PaySalaryButton
                      employees={employees.map((e) => ({
                        id: e.counterpartyId,
                        name: e.counterparty.name,
                        position: e.position,
                      }))}
                      accounts={accounts}
                      editing={{
                        id: a.id,
                        employeeId: a.employeeId,
                        accountId: accountByAccrualId.get(a.id) ?? "",
                        period: a.period,
                        amount: a.amount,
                        note: a.note ?? "",
                      }}
                    />
                    <DeletePayrollButton
                      id={a.id}
                      label={`${a.employee.counterparty.name} - ${fmtMonth(a.period)}`}
                    />
                  </div>
                </td>
              </tr>
            ))}
            {visible.length === 0 && (
              <tr>
                <td colSpan={6} className="px-5 py-8 text-center text-ink-soft">
                  Oylik hisoblari yo'q
                </td>
              </tr>
            )}
          </tbody>
        </table>
        <Pagination
          page={pageNum}
          totalPages={totalPages}
          totalCount={totalCount}
          pageSize={pageSize}
          buildHref={(p) => hrefWith({ page: String(p) })}
        />
      </div>
    </div>
  );
}
