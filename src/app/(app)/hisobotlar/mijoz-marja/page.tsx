import Link from "next/link";
import AnimatedNumber from "@/components/animated-number";
import { prisma } from "@/lib/prisma";
import PageHeader from "@/components/page-header";
import { formatDate, formatMoney } from "@/lib/utils";
import { tashkentToday } from "@/lib/finance-core";
import ListToolbar from "@/components/list-toolbar";
import { Percent, TrendingUp, Wallet } from "lucide-react";

export const dynamic = "force-dynamic";

interface ClientRow {
  clientId: string;
  clientName: string;
  ordersCount: number;
  revenue: number;
  cogs: number;
  discount: number;
  delivery: number;
  profit: number;
  marginPct: number;
}

export default async function ClientMarginReportPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; q?: string }>;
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

  // Fetch all orders in period grouped by client, with items and recipes to
  // compute cost of goods sold (COGS)
  const orders = await prisma.order.findMany({
    where: {
      status: { not: "CANCELLED" },
      createdAt: { gte: from, lte: to },
      clientId: { not: null },
    },
    include: {
      client: { select: { name: true } },
      items: {
        include: {
          catalogProduct: {
            select: {
              baseCost: true,
              recipes: {
                where: { isActive: true },
                include: { ingredients: true },
                take: 1,
              },
            },
          },
        },
      },
    },
  });

  const map = new Map<string, ClientRow>();
  for (const o of orders) {
    if (!o.clientId) continue;
    const revenue = o.agreedAmount ?? 0;
    let cogs = 0;
    for (const it of o.items) {
      const recipe = it.catalogProduct.recipes[0];
      let itemCost = 0;
      if (recipe) {
        for (const ing of recipe.ingredients) {
          // Taxminiy hisob - xomashyo tannarxi kerak
          itemCost += ing.quantity * (1 + ing.wastePercent / 100) * 5000; // fallback avg cost
        }
      } else {
        itemCost = (it.catalogProduct.baseCost ?? 0) * it.quantity;
      }
      cogs += itemCost;
    }
    const discount = o.discountAmount;
    const delivery = o.deliveryCost ?? 0;
    const profit = revenue - cogs - delivery;

    const existing = map.get(o.clientId);
    if (existing) {
      existing.ordersCount += 1;
      existing.revenue += revenue;
      existing.cogs += cogs;
      existing.discount += discount;
      existing.delivery += delivery;
      existing.profit += profit;
      existing.marginPct = existing.revenue > 0 ? (existing.profit / existing.revenue) * 100 : 0;
    } else {
      map.set(o.clientId, {
        clientId: o.clientId,
        clientName: o.client?.name ?? "-",
        ordersCount: 1,
        revenue,
        cogs,
        discount,
        delivery,
        profit,
        marginPct: revenue > 0 ? (profit / revenue) * 100 : 0,
      });
    }
  }

  const term = (sp.q ?? "").trim().toLowerCase();
  const rows = Array.from(map.values())
    .filter((r) => !term || r.clientName.toLowerCase().includes(term))
    .sort((a, b) => b.profit - a.profit);
  const pct = (n: number) => `${n.toFixed(1).replace(".", ",")}%`;
  const totalRevenue = rows.reduce((s, r) => s + r.revenue, 0);
  const totalProfit = rows.reduce((s, r) => s + r.profit, 0);

  return (
    <div>
      <PageHeader
        back="/hisobotlar"
        title="Mijoz marja hisoboti"
        subtitle={`${formatDate(from)} - ${formatDate(to)}`}
      />

      <ListToolbar searchPlaceholder="Mijoz nomi bo'yicha qidirish..." dateRange={{ label: "Davr" }} />

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
        {[
          { label: "Umumiy sotuv", icon: <TrendingUp size={16} />, value: <AnimatedNumber value={totalRevenue} kind="money" />, cls: "text-ink" },
          { label: "Sof foyda", icon: <Wallet size={16} />, value: <AnimatedNumber value={totalProfit} kind="money" />, cls: totalProfit >= 0 ? "text-success" : "text-danger" },
          {
            label: "O'rtacha marja",
            icon: <Percent size={16} />,
            value: pct(totalRevenue > 0 ? (totalProfit / totalRevenue) * 100 : 0),
            cls: "text-ink",
          },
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

      <div className="panel overflow-hidden">
        <h3 className="px-5 py-3 border-b border-border font-bold text-[15px]">Mijozlar bo&apos;yicha ({rows.length} ta)</h3>
        {rows.length === 0 ? (
          <p className="p-10 text-center text-[13px] text-ink-soft">Bu davrda mijozlar yo&apos;q</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
                  <th className="text-left px-5 py-3">Mijoz</th>
                  <th className="text-center px-5 py-3">Buyurtmalar</th>
                  <th className="text-right px-5 py-3">Sotuv</th>
                  <th className="text-right px-5 py-3">Tannarx</th>
                  <th className="text-right px-5 py-3">Chegirma</th>
                  <th className="text-right px-5 py-3">Yetkazish</th>
                  <th className="text-right px-5 py-3">Sof foyda</th>
                  <th className="text-right px-5 py-3">Marja</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.clientId} className="border-b border-border last:border-0 hover:bg-panel-2">
                    <td className="px-5 py-3 font-semibold">
                      <Link href={`/mijozlar/${r.clientId}`} className="text-primary hover:underline">
                        {r.clientName}
                      </Link>
                    </td>
                    <td className="px-5 py-3 text-center">{r.ordersCount}</td>
                    <td className="px-5 py-3 text-right whitespace-nowrap">
                      {formatMoney(r.revenue, "UZS")}
                    </td>
                    <td className="px-5 py-3 text-right text-ink-soft whitespace-nowrap">
                      {formatMoney(r.cogs, "UZS")}
                    </td>
                    <td className="px-5 py-3 text-right text-ink-soft whitespace-nowrap">
                      {r.discount > 0 ? `-${formatMoney(r.discount, "UZS")}` : "-"}
                    </td>
                    <td className="px-5 py-3 text-right text-ink-soft whitespace-nowrap">
                      {r.delivery > 0 ? formatMoney(r.delivery, "UZS") : "-"}
                    </td>
                    <td
                      className={`px-5 py-3 text-right font-bold whitespace-nowrap ${
                        r.profit >= 0 ? "text-success" : "text-danger"
                      }`}
                    >
                      {formatMoney(r.profit, "UZS")}
                    </td>
                    <td
                      className={`px-5 py-3 text-right font-bold ${
                        r.marginPct >= 0 ? "text-success" : "text-danger"
                      }`}
                    >
                      {pct(r.marginPct)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
