import Link from "next/link";
import { prisma } from "@/lib/prisma";
import AnimatedNumber from "@/components/animated-number";
import PageHeader from "@/components/page-header";
import { formatMoney } from "@/lib/utils";
import { ArrowDownLeft, ArrowUpRight } from "lucide-react";

export const dynamic = "force-dynamic";

interface Row {
  id: string;
  name: string;
  href: string;
  amount: number;
  currency: string;
  note?: string;
}

export default async function DebtsPage() {
  // Debitorlar - buyurtmalar bo'yicha (kelishilgan - to'langan). Bosh sahifadagi
  // «Debitor qarz» ham shu manbadan hisoblanadi, shuning uchun raqamlar mos.
  // Kreditorlar - yetkazib beruvchi/qarz beruvchilarning balansi.
  const [orders, creditorParties] = await Promise.all([
    prisma.order.findMany({
      where: { status: { not: "CANCELLED" } },
      select: {
        id: true,
        clientId: true,
        clientNameSnapshot: true,
        agreedAmount: true,
        paidAmount: true,
        orderCurrency: true,
        client: { select: { name: true } },
      },
    }),
    prisma.counterparty.findMany({
      where: { deletedAt: null, balanceValue: { gt: 0 }, type: { in: ["SUPPLIER", "LENDER", "OTHER"] } },
      orderBy: { balanceValue: "desc" },
      take: 100,
    }),
  ]);

  const byClient = new Map<string, Row & { orders: number }>();
  for (const o of orders) {
    const debt = (o.agreedAmount ?? 0) - o.paidAmount;
    if (debt <= 0.009) continue;
    const key = `${o.clientId ?? `snap:${o.clientNameSnapshot ?? o.id}`}:${o.orderCurrency}`;
    const prev = byClient.get(key);
    if (prev) {
      prev.amount += debt;
      prev.orders += 1;
    } else {
      byClient.set(key, {
        id: key,
        name: o.client?.name ?? o.clientNameSnapshot ?? "Noma'lum mijoz",
        href: o.clientId ? `/mijozlar/${o.clientId}` : `/buyurtmalar/${o.id}`,
        amount: debt,
        currency: o.orderCurrency,
        orders: 1,
      });
    }
  }
  const debtors = [...byClient.values()]
    .map((d) => ({ ...d, note: `${d.orders} ta buyurtma` }))
    .sort((a, b) => b.amount - a.amount);
  const creditors: Row[] = creditorParties.map((p) => ({
    id: p.id,
    name: p.name,
    href: `/kontragentlar/${p.id}`,
    amount: p.balanceValue,
    currency: p.balanceCurrency,
  }));

  const uzs = (rows: Row[]) => rows.filter((r) => r.currency === "UZS").reduce((s, r) => s + r.amount, 0);
  const totalDebt = uzs(debtors);
  const totalCredit = uzs(creditors);

  return (
    <div>
      <PageHeader title="Qarzdorliklar" subtitle="Kim qancha qarzdor, kimga qancha qarzimiz bor" />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
        <Kpi
          icon={<ArrowDownLeft size={16} />}
          label="Debitor qarz"
          hint="Bizga qarzdorlar - mijozlarning to'lanmagan buyurtmalari"
          value={totalDebt}
          count={debtors.length}
          tone={totalDebt > 0 ? "text-success" : "text-ink"}
        />
        <Kpi
          icon={<ArrowUpRight size={16} />}
          label="Kreditor qarz"
          hint="Biz qarzdormiz - yetkazib beruvchilar va qarz beruvchilarga"
          value={totalCredit}
          count={creditors.length}
          tone={totalCredit > 0 ? "text-danger" : "text-ink"}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        <List title="Debitorlar" rows={debtors} tone="text-success" empty="Qarzdor mijoz yo'q" />
        <List title="Kreditorlar" rows={creditors} tone="text-danger" empty="Biz hech kimga qarzdor emasmiz" />
      </div>
    </div>
  );
}

function Kpi({
  icon,
  label,
  hint,
  value,
  count,
  tone,
}: {
  icon: React.ReactNode;
  label: string;
  hint: string;
  value: number;
  count: number;
  tone: string;
}) {
  return (
    <div className="panel p-5">
      <div className="flex items-center gap-2.5 mb-3">
        <span className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 grid place-items-center">{icon}</span>
        <span className="text-[11px] font-bold uppercase tracking-wider text-ink-soft">{label}</span>
      </div>
      <p className={`text-2xl font-extrabold tabular-nums ${tone}`}>
        <AnimatedNumber value={value} kind="money" />
      </p>
      <p className="text-xs text-ink-soft mt-1">
        {hint} · {count} ta
      </p>
    </div>
  );
}

function List({ title, rows, tone, empty }: { title: string; rows: Row[]; tone: string; empty: string }) {
  return (
    <section className="panel overflow-hidden">
      <h3 className="px-5 py-3 border-b border-border font-bold text-[15px] flex items-center justify-between">
        {title}
        <span className="chip bg-slate-100 text-slate-700">{rows.length} ta</span>
      </h3>
      {rows.length === 0 ? (
        <p className="px-5 py-6 text-[13px] text-ink-soft text-center">{empty}</p>
      ) : (
        <ul className="divide-y divide-border">
          {rows.slice(0, 50).map((r) => (
            <li key={r.id}>
              <Link href={r.href} className="flex items-center justify-between gap-3 px-5 py-2.5 hover:bg-panel-2">
                <span className="min-w-0">
                  <span className="block text-[13px] font-semibold truncate">{r.name}</span>
                  {r.note && <span className="block text-xs text-ink-soft">{r.note}</span>}
                </span>
                <span className={`text-[13px] font-bold tabular-nums whitespace-nowrap ${tone}`}>
                  {formatMoney(r.amount, r.currency)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
