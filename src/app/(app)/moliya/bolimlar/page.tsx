import Link from "next/link";
import { Suspense } from "react";
import { prisma } from "@/lib/prisma";
import PageHeader from "@/components/page-header";
import { getSession, hasPermission } from "@/lib/auth";
import DepartmentsManager from "@/components/finance/departments-manager";
import { ColorDot } from "@/components/finance/ui";
import { formatMoney } from "@/lib/utils";
import { fmtDate } from "@/lib/date-format";
import PeriodSelect from "@/components/finance/period-select";
import { EFFECTIVE_PAYMENT_WHERE, IN_TYPES, PERIODS, periodLabel, periodRange, tashkentDayEnd, tashkentDayStart, tashkentToday, type Period } from "@/lib/finance-core";

export const dynamic = "force-dynamic";

// Bo'limlar: ro'yxat va bo'limlar bo'yicha hisobot (kirim, chiqim, farq)
export default async function DepartmentsPage({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const sp = await searchParams;
  const session = await getSession();
  const period: Period = (PERIODS as readonly string[]).includes(sp.period ?? "") ? (sp.period as Period) : "this_month";
  const [from, to] = periodRange(period, tashkentToday());
  const [departments, usage, sums] = await Promise.all([
    prisma.financeDepartment.findMany({ orderBy: [{ isActive: "desc" }, { sortOrder: "asc" }, { name: "asc" }] }),
    prisma.payment.groupBy({ by: ["department"], where: { purgedAt: null }, _count: true }),
    prisma.payment.groupBy({
      by: ["department", "type", "currency"],
      where: { ...EFFECTIVE_PAYMENT_WHERE, type: { not: "TRANSFER" }, date: { gte: tashkentDayStart(from), lte: tashkentDayEnd(to) } },
      _sum: { amount: true },
    }),
  ]);
  const count = new Map(usage.map((u) => [u.department, u._count]));

  // bo'lim -> valyuta -> {in, out}
  const report = new Map<string, Map<string, { in: number; out: number }>>();
  for (const s of sums) {
    const key = s.department ?? "";
    const byCur = report.get(key) ?? new Map();
    const t = byCur.get(s.currency) ?? { in: 0, out: 0 };
    if (IN_TYPES.includes(s.type)) t.in += s._sum.amount ?? 0;
    else t.out += s._sum.amount ?? 0;
    byCur.set(s.currency, t);
    report.set(key, byCur);
  }
  const names = [...new Set([...departments.map((d) => d.name), ...report.keys()])].sort((a, b) =>
    a === "" ? 1 : b === "" ? -1 : 0
  );
  const colorOf = new Map(departments.map((d) => [d.name, d.color]));

  // Hamma bo'limlar bo'yicha valyutadagi jami
  const grandMap = new Map<string, { in: number; out: number }>();
  for (const byCurrency of report.values()) {
    for (const [c, t] of byCurrency) {
      const g = grandMap.get(c) ?? { in: 0, out: 0 };
      g.in += t.in;
      g.out += t.out;
      grandMap.set(c, g);
    }
  }
  const grand = [...grandMap.entries()];

  return (
    <div>
      <PageHeader title="Bo'limlar" subtitle="Xarajat va daromad markazlari" />
      <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-4 items-start">
        <section className="panel p-5">
          <DepartmentsManager
            canWrite={hasPermission(session, "finance.write")}
            departments={departments.map((d) => ({
              id: d.id,
              name: d.name,
              description: d.description,
              color: d.color,
              isActive: d.isActive,
              usage: count.get(d.name) ?? 0,
            }))}
          />
        </section>
        <section className="panel overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 border-b border-border">
            <div>
              <h3 className="font-bold text-[15px]">Bo&apos;limlar bo&apos;yicha hisobot</h3>
              <p className="text-xs text-ink-soft mt-0.5">
                {fmtDate(from)} - {fmtDate(to)} · faqat tasdiqlangan, ko&apos;chirishlarsiz
              </p>
            </div>
            <Suspense>
              <PeriodSelect value={period} options={PERIODS.map((p) => ({ value: p, label: periodLabel[p] }))} />
            </Suspense>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
                  <th className="text-left px-5 py-2.5">Bo&apos;lim</th>
                  <th className="text-right px-3 py-2.5">Kirim</th>
                  <th className="text-right px-3 py-2.5">Chiqim</th>
                  <th className="text-right px-5 py-2.5">Farq</th>
                </tr>
              </thead>
              <tbody>
                {names.map((name) => {
                  const byCur = [...(report.get(name)?.entries() ?? [])];
                  const href = `/moliya/tranzaksiyalar?department=${encodeURIComponent(name || "none")}&from=${from}&to=${to}`;
                  return (
                    <tr key={name || "_none"} className="border-b border-border last:border-0 align-top hover:bg-panel-2">
                      <td className="px-5 py-2.5">
                        <Link href={href} className="inline-flex items-center gap-2 text-[13px] font-semibold hover:text-primary">
                          <ColorDot color={colorOf.get(name)} />
                          {name || "Belgilanmagan"}
                        </Link>
                      </td>
                      <Cell values={byCur.map(([c, t]) => [c, t.in])} tone="text-success" />
                      <Cell values={byCur.map(([c, t]) => [c, t.out])} tone="text-danger" />
                      <Cell values={byCur.map(([c, t]) => [c, t.in - t.out])} bold last />
                    </tr>
                  );
                })}
                {report.size === 0 && (
                  <tr>
                    <td colSpan={4} className="px-5 py-6 text-center text-ink-soft">
                      Bu davrda operatsiya yo&apos;q
                    </td>
                  </tr>
                )}
              </tbody>
              {report.size > 0 && (
                <tfoot>
                  <tr className="border-t-2 border-border bg-panel-2 align-top font-bold">
                    <td className="px-5 py-2.5">Jami</td>
                    <Cell values={grand.map(([c, t]) => [c, t.in])} tone="text-success" />
                    <Cell values={grand.map(([c, t]) => [c, t.out])} tone="text-danger" />
                    <Cell values={grand.map(([c, t]) => [c, t.in - t.out])} bold last />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}

// Summa katakchasi: 0 yoki ma'lumot yo'q - neytral "-"
function Cell({ values, tone, bold, last }: { values: [string, number][]; tone?: string; bold?: boolean; last?: boolean }) {
  const nonZero = values.filter(([, v]) => Math.abs(v) > 0.009);
  return (
    <td className={`${last ? "pl-3 pr-5" : "px-3"} py-2.5 text-right tabular-nums whitespace-nowrap ${bold ? "font-bold" : ""}`}>
      {nonZero.length === 0 ? (
        <span className="text-ink-soft font-normal">-</span>
      ) : (
        nonZero.map(([c, v]) => (
          <div key={c} className={tone ?? (v < 0 ? "text-danger" : "text-ink")}>
            {v < 0 ? "-" : ""}
            {formatMoney(Math.abs(v), c)}
          </div>
        ))
      )}
    </td>
  );
}
