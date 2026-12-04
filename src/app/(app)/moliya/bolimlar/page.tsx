import Link from "next/link";
import { prisma } from "@/lib/prisma";
import PageHeader from "@/components/page-header";
import FinanceTabs from "@/components/finance/finance-tabs";
import DepartmentsManager from "@/components/finance/departments-manager";
import { ColorDot } from "@/components/finance/ui";
import { cn, formatMoney } from "@/lib/utils";
import { EFFECTIVE_PAYMENT_WHERE, IN_TYPES, PERIODS, periodLabel, periodRange, tashkentDayEnd, tashkentDayStart, tashkentToday, type Period } from "@/lib/finance-core";

export const dynamic = "force-dynamic";

// Bo'limlar: ro'yxat va bo'limlar bo'yicha hisobot (kirim, chiqim, farq)
export default async function DepartmentsPage({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const sp = await searchParams;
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

  return (
    <div>
      <PageHeader title="Bo'limlar" subtitle="Xarajat va daromad markazlari" />
      <FinanceTabs />
      <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-4 items-start">
        <section className="panel p-5">
          <DepartmentsManager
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
        <section className="panel p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="font-bold">Bo&apos;limlar bo&apos;yicha hisobot</h3>
            <div className="flex flex-wrap gap-1">
              {PERIODS.map((p) => (
                <Link
                  key={p}
                  href={`/moliya/bolimlar?period=${p}`}
                  className={cn(
                    "px-2.5 py-1 rounded-lg text-xs font-semibold border",
                    p === period ? "bg-primary text-white border-primary" : "border-border text-ink-soft hover:bg-gray-50"
                  )}
                >
                  {periodLabel[p]}
                </Link>
              ))}
            </div>
          </div>
          <p className="text-xs text-ink-soft mb-3">
            {from} - {to}, faqat tasdiqlangan operatsiyalar (ko&apos;chirishlarsiz)
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
                  <th className="text-left px-3 py-2">Bo&apos;lim</th>
                  <th className="text-right px-3 py-2">Kirim</th>
                  <th className="text-right px-3 py-2">Chiqim</th>
                  <th className="text-right px-3 py-2">Farq</th>
                </tr>
              </thead>
              <tbody>
                {names.map((name) => {
                  const byCur = [...(report.get(name)?.entries() ?? [])];
                  const href = `/moliya/tranzaksiyalar?department=${encodeURIComponent(name || "none")}&from=${from}&to=${to}`;
                  return (
                    <tr key={name || "_none"} className="border-b border-border/50 align-top">
                      <td className="px-3 py-2.5">
                        <Link href={href} className="inline-flex items-center gap-2 font-semibold hover:text-primary">
                          <ColorDot color={colorOf.get(name)} />
                          {name || "Belgilanmagan"}
                        </Link>
                      </td>
                      {byCur.length === 0 ? (
                        <td colSpan={3} className="px-3 py-2.5 text-right text-ink-soft">-</td>
                      ) : (
                        <>
                          <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap text-success">
                            {byCur.map(([c, t]) => <div key={c}>{formatMoney(t.in, c)}</div>)}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap text-danger">
                            {byCur.map(([c, t]) => <div key={c}>{formatMoney(t.out, c)}</div>)}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap font-bold">
                            {byCur.map(([c, t]) => <div key={c}>{formatMoney(t.in - t.out, c)}</div>)}
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
