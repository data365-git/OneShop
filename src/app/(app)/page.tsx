import { redirect } from "next/navigation";
import { isCourierRole } from "@/lib/permissions-core";
import { Suspense } from "react";
import { cache } from "react";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import PageHeader from "@/components/page-header";
import ClickableRow from "@/components/clickable-row";
import { formatMoney, formatDate, formatQty } from "@/lib/utils";
import { orderStatusLabel, orderStatusColor, accountTypeLabel, unitTypeLabel } from "@/lib/labels";
import { ACTIVE_ORDER_STATUSES } from "@/lib/state-machine";
import { getSession, hasPermission, type SessionUser } from "@/lib/auth";
import { debtInUzs, formatDebt } from "@/lib/debts";
import {
  DAY_MS,
  MONTHS_UZ,
  TK_OFFSET_MS,
  cashflowMonthly,
  collectionTotals,
  currentUsdRate,
  dailySales,
  debtTotals,
  lowStockProducts,
  monthDays,
  salesTotals,
  tashkentBounds,
  topClientsByAmount,
  trackedProductCount,
} from "@/lib/reports";
import { myTaskSummary } from "@/lib/tasks";
import { tashkentToday } from "@/lib/finance-core";
import { ShoppingCart, Package, Wallet, AlertTriangle, TrendingUp, Users, ListTodo } from "lucide-react";
import Link from "next/link";
import { CashflowChart, CollectionGauge, type CashflowPoint } from "./dashboard-charts";
import { DeltaChip, MiniBar, Sparkline } from "./kpi-extras";
import AnimatedNumber from "@/components/animated-number";
import { CardSkeleton, PanelSkeleton } from "@/components/skeletons";

export const dynamic = "force-dynamic";

function pctChange(cur: number, prev: number): number | null {
  if (prev === 0) return cur === 0 ? 0 : null; // 0 dan o'sishni foizda ifodalab bo'lmaydi
  return ((cur - prev) / Math.abs(prev)) * 100;
}

interface StatCardProps {
  icon: React.ReactNode;
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  color?: string;
  href: string;
  /** o'ng pastki burchakdagi analitika (sparkline) */
  extra?: React.ReactNode;
  /** qiymat yonidagi o'zgarish chipi */
  delta?: React.ReactNode;
}

const ICON_TONE: Record<string, string> = {
  primary: "bg-blue-50 text-blue-600",
  info: "bg-blue-50 text-blue-600",
  warning: "bg-amber-50 text-amber-600",
  danger: "bg-rose-50 text-rose-600",
  neutral: "bg-slate-100 text-slate-600",
};

function StatCard({ icon, label, value, hint, color = "primary", href, extra, delta }: StatCardProps) {
  return (
    <Link href={href} className="panel p-5 group block relative min-w-0">
      <div className="flex items-start justify-between gap-3 mb-4">
        <span className="text-[13px] text-ink font-semibold">{label}</span>
        <div className={`w-8 h-8 shrink-0 rounded-xl grid place-items-center ${ICON_TONE[color] ?? ICON_TONE.primary}`}>
          {icon}
        </div>
      </div>
      <div className="flex items-baseline gap-2 flex-wrap">
        <p className="text-2xl 2xl:text-[28px] leading-tight font-extrabold tracking-tight tabular-nums text-ink min-w-0 [overflow-wrap:anywhere]">{value}</p>
        {delta}
      </div>
      <div className="flex flex-wrap items-end justify-between gap-3 mt-3 min-h-10">
        {hint && <div className="text-xs text-ink-soft pb-0.5 flex-1 basis-[140px] min-w-0">{hint}</div>}
        {extra && <div className="shrink-0">{extra}</div>}
      </div>
    </Link>
  );
}

function PanelHead({ icon, title, href, linkLabel = "Barchasi →" }: { icon: React.ReactNode; title: string; href?: string; linkLabel?: string }) {
  return (
    <div className="flex items-center justify-between mb-4">
      <h2 className="font-bold text-ink flex items-center gap-2">
        {icon}
        {title}
      </h2>
      {href && (
        <Link href={href} className="text-sm text-primary font-semibold" aria-label={`${title}: barchasi`}>
          {linkLabel}
        </Link>
      )}
    </div>
  );
}

// Bir nechta blokda kerak bo'ladigan so'rovlar bir so'rov (request) ichida
// faqat bir marta bajariladi
const getCollection = cache(() => collectionTotals());
const getLowStock = cache(() => lowStockProducts().catch(() => []));
const getTracked = cache(() => trackedProductCount().catch(() => 0));

// Hafta oldin kam buyurtma bo'lsa (masalan 1 ta) «+800%» ma'nosiz - ko'rsatmaymiz
const MIN_BASE_FOR_DELTA = 5;

interface Ctx {
  session: SessionUser | null;
  sellerUserId: string | null;
  sellerWhere: Prisma.OrderWhereInput;
  canClients: boolean;
  bounds: ReturnType<typeof tashkentBounds>;
}

export default async function DashboardPage() {
  const session = await getSession();
  // Kuryerning bosh sahifasi - "Mening yetkazishlarim" (summasiz)
  if (session && isCourierRole(session.role) && !hasPermission(session, "dashboard.read")) redirect("/yetkazishlar");
  // Har bir blok o'z sahifasining ruxsatiga bog'liq: bo'lim ko'rinmasa, uning
  // raqamlari ham bosh sahifada ko'rinmaydi (va so'rovi umuman bajarilmaydi)
  const canOrders = hasPermission(session, "orders.read");
  const canFinance = hasPermission(session, "finance.read");
  const canWarehouse = hasPermission(session, "warehouse.read");
  const canClients = hasPermission(session, "clients.read");
  const canTasks = hasPermission(session, "tasks.read");
  const isSeller = session?.role === "SOTUVCHI" || session?.role === "SELLER";
  // Sotuvchi faqat o'zi sotgan buyurtmalarni ko'radi (buyurtmalar sahifasidagidek)
  const sellerUserId = isSeller && session ? session.id : null;
  const sellerWhere: Prisma.OrderWhereInput = sellerUserId ? { seller: { is: { employee: { is: { userId: sellerUserId } } } } } : {};
  const ctx: Ctx = { session, sellerUserId, sellerWhere, canClients, bounds: tashkentBounds() };

  // Har bir blok o'z so'rovlarini kutadi va tayyor bo'lishi bilan chiqadi
  // (Suspense) - sekin hisobot butun sahifani ushlab turmaydi
  const statCount = (canOrders ? 2 : 0) + (canFinance ? 1 : 0) + (canWarehouse ? 1 : 0);
  const showMoneyRow = canFinance;
  const showTopClients = canOrders && canClients;
  const bottomPanels = [showTopClients, canWarehouse, canTasks].filter(Boolean).length;
  const bottomGrid = bottomPanels >= 3 ? "lg:grid-cols-3" : bottomPanels === 2 ? "lg:grid-cols-2" : "lg:grid-cols-1";

  return (
    <div>
      <PageHeader back={false} title="Bosh sahifa" subtitle={`Bugun: ${formatDate(new Date())}`} />

      {statCount > 0 && (
        <div
          className={`grid grid-cols-1 md:grid-cols-2 gap-4 mb-6 ${statCount >= 4 ? "lg:grid-cols-4" : statCount === 3 ? "lg:grid-cols-3" : ""}`}
        >
          {canOrders && (
            <Suspense fallback={<><CardSkeleton /><CardSkeleton /></>}>
              <OrderCards ctx={ctx} />
            </Suspense>
          )}
          {canFinance && (
            <Suspense fallback={<CardSkeleton />}>
              <DebtCard />
            </Suspense>
          )}
          {canWarehouse && (
            <Suspense fallback={<CardSkeleton />}>
              <LowStockCard />
            </Suspense>
          )}
        </div>
      )}

      {showMoneyRow && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-6">
          <Suspense fallback={<PanelSkeleton chart className="lg:col-span-2" />}>
            <CashflowPanel ctx={ctx} />
          </Suspense>
          <Suspense fallback={<PanelSkeleton rows={4} />}>
            <CollectionPanel />
          </Suspense>
        </div>
      )}

      {(canOrders || canFinance) && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-6">
          {canOrders && (
            <Suspense fallback={<PanelSkeleton rows={6} className={canFinance ? "lg:col-span-2" : "lg:col-span-3"} />}>
              <RecentOrdersPanel ctx={ctx} wide={!canFinance} />
            </Suspense>
          )}
          {canFinance && (
            <Suspense fallback={<PanelSkeleton rows={4} className={canOrders ? "" : "lg:col-span-3"} />}>
              <AccountsPanel wide={!canOrders} />
            </Suspense>
          )}
        </div>
      )}

      {bottomPanels > 0 && (
        <div className={`grid grid-cols-1 ${bottomGrid} gap-4 items-start`}>
          {showTopClients && (
            <Suspense fallback={<PanelSkeleton rows={5} />}>
              <TopClientsPanel ctx={ctx} />
            </Suspense>
          )}
          {canWarehouse && (
            <Suspense fallback={<PanelSkeleton rows={4} />}>
              <StockPanel />
            </Suspense>
          )}
          {canTasks && session && (
            <Suspense fallback={<PanelSkeleton rows={4} />}>
              <TasksPanel session={session} />
            </Suspense>
          )}
        </div>
      )}

      {statCount === 0 && !showMoneyRow && bottomPanels === 0 && !canOrders && (
        <div className="panel p-8 text-center text-sm text-ink-soft">
          Bosh sahifada ko&apos;rsatish uchun ma&apos;lumot yo&apos;q. Chap menyudan kerakli bo&apos;limni oching.
        </div>
      )}
    </div>
  );
}

// ── KPI kartochkalari ──────────────────────────────────────────────────

async function OrderCards({ ctx }: { ctx: Ctx }) {
  const { tkNow, monthStart, prevMonthStart, prevSamePoint, todayStart } = ctx.bounds;
  const days30Start = new Date(todayStart - 29 * DAY_MS);
  const monthFrom = `${tkNow.getUTCFullYear()}-${String(tkNow.getUTCMonth() + 1).padStart(2, "0")}-01`;
  const [ordersThisMonth, ordersPrevMtd, dailyOrders, ordersActive] = await Promise.all([
    salesTotals({ from: monthStart }, ctx.sellerUserId),
    salesTotals({ from: prevMonthStart, to: prevSamePoint }, ctx.sellerUserId),
    dailySales(days30Start, ctx.sellerUserId),
    prisma.order.count({ where: { status: { in: ACTIVE_ORDER_STATUSES }, ...ctx.sellerWhere } }),
  ]);
  if (!ordersThisMonth) return null;

  // 30 kunlik kunlik qatorlar - buyurtmasi yo'q kun 0 bo'lib turadi
  const byDay = new Map((dailyOrders ?? []).map((r) => [r.d, r]));
  const days = Array.from({ length: 30 }, (_, i) => {
    const key = new Date(days30Start.getTime() + i * DAY_MS + TK_OFFSET_MS).toISOString().slice(0, 10);
    const row = byDay.get(key);
    return { amount: row?.amount ?? 0, n: row?.n ?? 0 };
  });
  const salesSpark = days.map((d) => d.amount);
  const ordersSpark = days.map((d) => d.n);
  const newThisWeek = ordersSpark.slice(-7).reduce((a, b) => a + b, 0);
  const newPrevWeek = ordersSpark.slice(-14, -7).reduce((a, b) => a + b, 0);
  const ordersDelta = newPrevWeek < MIN_BASE_FOR_DELTA ? null : pctChange(newThisWeek, newPrevWeek);
  const salesDelta = ordersThisMonth && ordersPrevMtd ? pctChange(ordersThisMonth.amount, ordersPrevMtd.amount) : null;

  return (
    <>
      <StatCard
        icon={<ShoppingCart size={16} />}
        label="Oylik savdo"
        value={<AnimatedNumber value={ordersThisMonth.amount} kind="money" rounded />}
        delta={<DeltaChip value={salesDelta} />}
        hint={`${ordersThisMonth.count} ta buyurtma (bekor qilinmaganlar) · o'tgan oyning shu davriga nisbatan`}
        extra={<Sparkline data={salesSpark} label="Kunlik savdo, oxirgi 30 kun" />}
        color="primary"
        href={`/buyurtmalar?from=${monthFrom}&view=table`}
      />
      <StatCard
        icon={<TrendingUp size={16} />}
        label="Aktiv buyurtmalar"
        value={<AnimatedNumber value={ordersActive ?? 0} />}
        delta={<DeltaChip value={ordersDelta} />}
        hint={`Bu hafta ${newThisWeek} ta yangi${ordersDelta === null ? "" : " · o'tgan haftaga nisbatan"}`}
        extra={<Sparkline data={ordersSpark} label="Kunlik yangi buyurtmalar, oxirgi 30 kun" />}
        color="info"
        href="/buyurtmalar?filter=active&view=table"
      />
    </>
  );
}

async function DebtCard() {
  const [debt, usdRate, collection] = await Promise.all([debtTotals(), currentUsdRate(), getCollection()]);
  if (!debt) return null;
  // Qarz: lib/debts.ts (Moliya -> Qarzdorliklar bilan bir xil hisob), valyuta bo'yicha
  const debtUzs = debt.byCurrency.UZS ?? 0;
  const debtOther = Object.fromEntries(Object.entries(debt.byCurrency).filter(([c]) => c !== "UZS"));
  const debtOtherText = formatDebt(debtOther, "");
  const debtEq = debtInUzs(debt.byCurrency, usdRate ?? null).uzs;
  const agreedAll = collection?.agreed ?? 0;
  const debtShare = agreedAll > 0 ? Math.min(100, (debtEq / agreedAll) * 100) : 0;
  return (
    <StatCard
      icon={<Wallet size={16} />}
      label="Debitor qarz"
      value={<AnimatedNumber value={debtUzs} kind="money" rounded />}
      hint={
        <>
          {debtOtherText && <span className="block mb-1 font-semibold text-ink tabular-nums">+ {debtOtherText}</span>}
          <span className="flex justify-between mb-1.5">
            <span>{debt.debtors} ta qarzdor · jami savdodan ulushi</span>
            <b className="text-ink">{debtShare.toFixed(1).replace(".", ",")}%</b>
          </span>
          <MiniBar percent={debtShare} tone="warning" />
        </>
      }
      color="warning"
      href="/moliya/qarzdorliklar"
    />
  );
}

async function LowStockCard() {
  const [lowStock, trackedProducts] = await Promise.all([getLowStock(), getTracked()]);
  const lowCount = lowStock.length;
  const tracked = trackedProducts ?? 0;
  const lowShare = tracked > 0 ? (lowCount / tracked) * 100 : 0;
  return (
    <StatCard
      icon={lowCount > 0 ? <AlertTriangle size={16} /> : <Package size={16} />}
      label="Kam qoldiq (mahsulot)"
      value={<AnimatedNumber value={lowCount} />}
      hint={
        tracked > 0 ? (
          <>
            <span className="flex justify-between mb-1.5">
              <span>Kuzatiladigan {tracked} ta mahsulotdan</span>
              <b className="text-ink">{lowShare.toFixed(0)}%</b>
            </span>
            <MiniBar percent={lowShare} tone="danger" />
          </>
        ) : (
          // Chegara qo'yilmagan: «0 / 0%» o'rniga nima qilish kerakligi
          <span>Mahsulotlarga kam qoldiq chegarasi qo&apos;yilmagan</span>
        )
      }
      color={lowCount > 0 ? "danger" : "neutral"}
      href="/omborxona?stock=low"
    />
  );
}

// ── Pul oqimi va undirish ──────────────────────────────────────────────

async function CashflowPanel({ ctx }: { ctx: Ctx }) {
  const { tkNow } = ctx.bounds;
  const cashflowRows = await cashflowMonthly(12).catch(() => []);
  // 12 ta oyni to'liq chiqaramiz - tranzaksiyasi yo'q oy ham bo'sh ustun bo'lib turadi
  const byMonth = new Map((cashflowRows ?? []).map((r) => [r.m, r]));
  const cashflow: CashflowPoint[] = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(tkNow.getUTCFullYear(), tkNow.getUTCMonth() - 11 + i, 1));
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    const row = byMonth.get(key);
    const r = monthDays(key);
    return {
      month: key,
      label: MONTHS_UZ[d.getUTCMonth()],
      income: row?.income ?? 0,
      expense: row?.expense ?? 0,
      href: `/moliya/tranzaksiyalar?from=${r.from}&to=${r.to}`,
    };
  });
  return (
    <div className="lg:col-span-2 panel p-5">
      <CashflowChart data={cashflow} allHref="/moliya/tranzaksiyalar" />
    </div>
  );
}

async function CollectionPanel() {
  const collection = await getCollection();
  const agreedAll = collection?.agreed ?? 0;
  const paidAll = collection?.paid ?? 0;
  const collectedPct = agreedAll > 0 ? (paidAll / agreedAll) * 100 : 0;
  return (
    <div className="panel p-5">
      <CollectionGauge percent={collectedPct} orders={collection?.orders ?? 0} agreed={agreedAll} paid={paidAll} href="/moliya/qarzdorliklar" />
    </div>
  );
}

// ── Ro'yxatlar ─────────────────────────────────────────────────────────

async function RecentOrdersPanel({ ctx, wide }: { ctx: Ctx; wide: boolean }) {
  const recentOrders = await prisma.order.findMany({
    where: ctx.sellerWhere,
    take: 6,
    orderBy: { createdAt: "desc" },
    include: { client: { select: { id: true, name: true } } },
  });
  const canClients = ctx.canClients;
  return (
    <div className={`${wide ? "lg:col-span-3" : "lg:col-span-2"} panel p-5`}>
      <PanelHead icon={<ShoppingCart size={18} className="text-primary" />} title="So'nggi buyurtmalar" href="/buyurtmalar" />
      <div className="overflow-x-auto -mx-5">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
              <th className="text-left px-5 py-2">Raqami</th>
              <th className="text-left px-5 py-2">Mijoz</th>
              <th className="text-left px-5 py-2 hidden sm:table-cell">Holat</th>
              <th className="text-right px-5 py-2">Summa</th>
            </tr>
          </thead>
          <tbody>
            {recentOrders.map((o) => (
              <ClickableRow key={o.id} href={`/buyurtmalar/${o.id}`} className="border-b border-border last:border-0 hover:bg-panel-2">
                <td className="px-5 py-2.5 whitespace-nowrap">
                  <Link href={`/buyurtmalar/${o.id}`} className="font-semibold text-primary">
                    {o.orderNumber}
                  </Link>
                </td>
                <td className="px-5 py-2.5">
                  {o.client && canClients ? (
                    <Link href={`/mijozlar/${o.client.id}`} className="hover:text-primary hover:underline">
                      {o.client.name}
                    </Link>
                  ) : (
                    (o.client?.name ?? o.clientNameSnapshot ?? "-")
                  )}
                </td>
                <td className="px-5 py-2.5 hidden sm:table-cell">
                  <span className={`chip ${orderStatusColor[o.status]}`}>{orderStatusLabel[o.status]}</span>
                </td>
                <td className="px-5 py-2.5 text-right font-semibold whitespace-nowrap tabular-nums">
                  {formatMoney(o.agreedAmount ?? 0, o.orderCurrency)}
                </td>
              </ClickableRow>
            ))}
            {recentOrders.length === 0 && (
              <tr>
                <td colSpan={4} className="px-5 py-8 text-center text-ink-soft">
                  Hozircha buyurtmalar yo&apos;q.{" "}
                  <Link href="/buyurtmalar/yangi" className="text-primary font-semibold">
                    Birinchi buyurtmani yarating
                  </Link>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

async function AccountsPanel({ wide }: { wide: boolean }) {
  const accounts = await prisma.account.findMany({ where: { isActive: true }, orderBy: { name: "asc" } });
  return (
    <div className={`panel p-5 ${wide ? "lg:col-span-3" : ""}`}>
      <PanelHead icon={<Wallet size={18} className="text-primary" />} title="Hisoblar" href="/moliya/hisoblar" />
      <div className="space-y-2">
        {accounts.map((a) => (
          <Link
            key={a.id}
            href={`/moliya/hisoblar/${a.id}`}
            className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border border-border hover:bg-panel-2 transition-colors"
          >
            <div className="min-w-0">
              <p className="text-[13px] font-semibold truncate">{a.name}</p>
              <p className="text-xs text-ink-soft">{accountTypeLabel[a.type]}</p>
            </div>
            <p className="text-[13px] font-bold text-ink tabular-nums whitespace-nowrap">{formatMoney(a.balanceCache, a.currency)}</p>
          </Link>
        ))}
        {accounts.length === 0 && (
          <p className="text-sm text-ink-soft text-center py-4">
            Hisoblar qo&apos;shilmagan.{" "}
            <Link href="/moliya/hisoblar" className="text-primary font-semibold">
              Hisob qo&apos;shish
            </Link>
          </p>
        )}
      </div>
    </div>
  );
}

async function TopClientsPanel({ ctx }: { ctx: Ctx }) {
  const topClients = await topClientsByAmount(5, ctx.sellerUserId);
  // Mijoz nomlari (TOP mijozlar)
  const topClientData = topClients.length
    ? await prisma.counterparty.findMany({ where: { id: { in: topClients.map((t) => t.clientId) } }, select: { id: true, name: true } })
    : [];
  const clientNameMap = Object.fromEntries(topClientData.map((c) => [c.id, c.name]));
  return (
    <div className="panel p-5">
      <PanelHead icon={<Users size={18} className="text-primary" />} title="TOP mijozlar" href="/mijozlar" />
      <div className="space-y-2">
        {topClients.map((c, i) => (
          <Link
            key={c.clientId}
            href={`/mijozlar/${c.clientId}`}
            className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border border-border hover:bg-panel-2 transition-colors"
          >
            <div className="flex items-center gap-3 min-w-0">
              <span className="w-6 h-6 shrink-0 rounded-lg bg-blue-50 text-blue-700 text-xs font-bold grid place-items-center">{i + 1}</span>
              <span className="text-[13px] font-semibold truncate">{clientNameMap[c.clientId] ?? "-"}</span>
            </div>
            <span className="text-[13px] font-semibold tabular-nums whitespace-nowrap">{formatMoney(c.s, "UZS")}</span>
          </Link>
        ))}
        {topClients.length === 0 && <p className="text-sm text-ink-soft text-center py-4">Ma&apos;lumot yo&apos;q</p>}
      </div>
    </div>
  );
}

async function StockPanel() {
  const [lowStock, trackedProducts] = await Promise.all([getLowStock(), getTracked()]);
  const lowCount = lowStock.length;
  return (
    <div className="panel p-5">
      <PanelHead icon={<Package size={18} className="text-primary" />} title="Ombor holati" href="/omborxona?stock=low" linkLabel="Ombor →" />
      {lowStock.length === 0 ? (
        <div className="flex items-center gap-3 px-3 py-2.5 rounded-xl border border-border">
          <span className="w-8 h-8 shrink-0 rounded-xl bg-emerald-50 text-emerald-600 grid place-items-center">
            <Package size={16} />
          </span>
          <div className="min-w-0">
            <p className="text-[13px] font-semibold">Kam qolgan mahsulot yo&apos;q</p>
            <p className="text-xs text-ink-soft">
              {(trackedProducts ?? 0) > 0
                ? `Kuzatiladigan ${trackedProducts} ta mahsulotning hammasi yetarli`
                : "Mahsulotlarga kam qoldiq chegarasi qo'yilmagan"}
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          {lowStock.slice(0, 5).map((it) => (
            <Link
              key={it.id}
              href={`/omborxona?q=${encodeURIComponent(it.sku)}`}
              className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border border-border hover:bg-panel-2 transition-colors"
            >
              <span className="text-[13px] font-semibold truncate">{it.name}</span>
              <span className="chip bg-rose-50 text-rose-700 whitespace-nowrap tabular-nums">
                {formatQty(it.remaining, 2)} / {formatQty(it.threshold)} {unitTypeLabel[it.unitType]}
              </span>
            </Link>
          ))}
          {lowCount > 5 && (
            <Link href="/omborxona?stock=low" className="block text-xs text-primary font-semibold pt-1">
              Yana {lowCount - 5} ta mahsulot
            </Link>
          )}
        </div>
      )}
    </div>
  );
}

async function TasksPanel({ session }: { session: SessionUser }) {
  const myTasks = await myTaskSummary(session, tashkentToday());
  return (
    <div className="panel p-5">
      <PanelHead icon={<ListTodo size={18} className="text-primary" />} title="Mening vazifalarim" href="/vazifalar?mine=1" />
      <div className="grid grid-cols-2 gap-2 mb-3">
        <Link href="/vazifalar?mine=1" className="px-3 py-2.5 rounded-xl border border-border hover:bg-panel-2 transition-colors">
          <p className="text-[11px] font-bold uppercase tracking-wider text-ink-soft">Ochiq</p>
          <p className="text-xl font-extrabold tabular-nums">{myTasks.open}</p>
        </Link>
        <Link href="/vazifalar?mine=1&overdue=1" className="px-3 py-2.5 rounded-xl border border-border hover:bg-panel-2 transition-colors">
          <p className="text-[11px] font-bold uppercase tracking-wider text-ink-soft">Muddati o&apos;tgan</p>
          <p className={`text-xl font-extrabold tabular-nums ${myTasks.overdue > 0 ? "text-danger" : ""}`}>{myTasks.overdue}</p>
        </Link>
      </div>
      <div className="space-y-2">
        {myTasks.next.map((t) => (
          <Link
            key={t.id}
            href={`/vazifalar?task=${t.id}`}
            className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border border-border hover:bg-panel-2 transition-colors"
          >
            <span className="text-[13px] font-semibold truncate">
              <span className="text-ink-soft tabular-nums">#{t.number}</span> {t.title}
            </span>
            {t.dueDate && (
              <span className={`chip whitespace-nowrap tabular-nums ${t.overdue ? "bg-rose-50 text-rose-700" : "bg-slate-100 text-slate-700"}`}>
                {formatDate(t.dueDate)}
              </span>
            )}
          </Link>
        ))}
        {myTasks.next.length === 0 && <p className="text-sm text-ink-soft text-center py-4">Sizga biriktirilgan ochiq vazifa yo&apos;q</p>}
      </div>
    </div>
  );
}
