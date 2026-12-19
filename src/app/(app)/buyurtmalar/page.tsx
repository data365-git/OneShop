import { parsePageSize } from "@/lib/page-size";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import PageHeader from "@/components/page-header";
import { getSession, hasPermission } from "@/lib/auth";
import { ensureOrderStages } from "@/lib/order-stages";
import { formatDate, formatDateTime } from "@/lib/utils";
import { orderTypeLabel, orderStatusLabel } from "@/lib/labels";
import { Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { ORDER_COLUMNS, ORDER_SORTS } from "./columns";
import { Prisma } from "@prisma/client";
import type { OrderPriority, OrderStatus, OrderType } from "@prisma/client";
import { RETAIL_FLOW, MANUFACTURING_FLOW, ACTIVE_ORDER_STATUSES, stagesFor } from "@/lib/state-machine";
import { orderPriorityLabel } from "@/lib/labels";
import { isSellerRole, sellerScope } from "@/app/api/orders/helpers";
import ListToolbar from "@/components/list-toolbar";
import Pagination from "@/components/pagination";
import OrdersTable from "./orders-table";
import OrdersKanban from "./orders-kanban";
import StageStrip, { type StripItem } from "./stage-strip";

export const dynamic = "force-dynamic";

const KANBAN_CAP = 500;

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<{
    filter?: string;
    q?: string;
    from?: string;
    to?: string;
    type?: string;
    status?: string;
    priority?: string;
    seller?: string;
    clientId?: string;
    pay?: string;
    page?: string;
    view?: string;
    sort?: string;
    size?: string;
    hideCancelled?: string;
    sumMin?: string;
    sumMax?: string;
  }>;
}) {
  const sp = await searchParams;
  const filter = sp.filter;
  const pageSize = parsePageSize(sp.size, [20, 50, 100], 20);
  const pageNum = Math.max(1, Number(sp.page) || 1);
  const view = sp.view === "table" ? "table" : "kanban";
  const session = await getSession();

  // Joriy query'ni saqlab, faqat kerakli kalitlarni almashtiradigan href.
  // "page" — patch o'zi uni bermasa, filtr/ko'rinish o'zgarganda 1-sahifaga
  // qaytarish uchun avtomatik tozalanadi.
  function hrefWith(patch: Record<string, string | undefined>) {
    const params = new URLSearchParams();
    const merged: Record<string, string | undefined> = {
      ...sp,
      page: undefined,
      ...patch,
    };
    for (const [k, v] of Object.entries(merged)) {
      if (v) params.set(k, v);
    }
    const qs = params.toString();
    return qs ? `/buyurtmalar?${qs}` : "/buyurtmalar";
  }

  // SOTUVCHI faqat o'zi sotgan buyurtmalarni ko'radi (buyurtma yaratilganda
  // sotuvchi sifatida yozilgan xodim bo'yicha). Rahbar/admin - hammasini.
  const isSotuvchi = isSellerRole(session?.role);

  // "Qarzli" va "To'lov holati" - ikki ustunni solishtiradi (kelishilgan -
  // to'langan), Prisma buni bilmaydi: mos buyurtma id'lari SQL'da topiladi va
  // sahifalashdan OLDIN qo'llanadi (aks holda sahifalar va hisoblagich noto'g'ri
  // chiqardi).
  const payMode = filter === "debt" && !sp.pay ? "debt" : sp.pay;
  let payIds: string[] | null = null;
  if (payMode) {
    const cond =
      payMode === "full"
        ? Prisma.sql`status <> 'CANCELLED' AND COALESCE("agreedAmount",0) - "paidAmount" <= 0.009`
        : payMode === "partial"
          ? Prisma.sql`status <> 'CANCELLED' AND COALESCE("agreedAmount",0) - "paidAmount" > 0.009 AND "paidAmount" > 0`
          : payMode === "unpaid"
            ? Prisma.sql`status <> 'CANCELLED' AND "paidAmount" = 0`
            : Prisma.sql`status <> 'CANCELLED' AND COALESCE("agreedAmount",0) - "paidAmount" > 0.009`;
    const rows = await prisma.$queryRaw<{ id: string }[]>(Prisma.sql`SELECT id FROM "Order" WHERE ${cond}`);
    payIds = rows.map((r) => r.id);
  }
  // "Qarzli" tabi bilan "To'lov holati" birga tanlansa - ikkalasi ham bajarilsin
  let debtIds: string[] | null = null;
  if (filter === "debt" && sp.pay) {
    const rows = await prisma.$queryRaw<{ id: string }[]>(
      Prisma.sql`SELECT id FROM "Order" WHERE status <> 'CANCELLED' AND COALESCE("agreedAmount",0) - "paidAmount" > 0.009`
    );
    debtIds = rows.map((r) => r.id);
  }
  const idFilters: string[][] = [payIds, debtIds].filter((x): x is string[] => !!x);
  const idsIn =
    idFilters.length === 0
      ? null
      : idFilters.reduce((acc, cur) => acc.filter((id) => cur.includes(id)));

  const where: Prisma.OrderWhereInput = {
    ...(filter === "active" ? { status: { in: ACTIVE_ORDER_STATUSES } } : {}),
    ...(idsIn ? { id: { in: idsIn } } : {}),
    ...sellerScope(session),
    ...(sp.type ? { type: sp.type as OrderType } : {}),
    ...(sp.status ? { status: sp.status as OrderStatus } : {}),
    ...(sp.priority ? { priority: sp.priority as OrderPriority } : {}),
    ...(sp.seller && !isSotuvchi ? { sellerEmployeeId: sp.seller } : {}),
    ...(sp.clientId ? { clientId: sp.clientId } : {}),
    ...(sp.from || sp.to
      ? {
          createdAt: {
            ...(sp.from ? { gte: new Date(sp.from) } : {}),
            ...(sp.to ? { lte: new Date(`${sp.to}T23:59:59`) } : {}),
          },
        }
      : {}),
    ...(sp.q
      ? {
          OR: [
            { orderNumber: { contains: sp.q, mode: "insensitive" } },
            { clientNameSnapshot: { contains: sp.q, mode: "insensitive" } },
            { client: { is: { name: { contains: sp.q, mode: "insensitive" } } } },
          ],
        }
      : {}),
  };
  // Bekor qilinganlarni yashirish va summa oralig'i - sahifalashdan OLDIN (jadval
  // va kanban uchun bir xil), shuning uchun hisoblagich ham ularga amal qiladi.
  // Summa - buyurtmaning o'z valyutasidagi jami summasi (kurs bilan o'girilmaydi).
  const num = (v?: string) => {
    if (!v || v.trim() === "") return null;
    const n = Number(v.replace(/\s/g, "").replace(",", "."));
    return Number.isFinite(n) ? n : null;
  };
  const sumMin = num(sp.sumMin);
  const sumMax = num(sp.sumMax);
  const hideCancelled = sp.hideCancelled === "1";
  const extraAnd: Prisma.OrderWhereInput[] = [];
  if (hideCancelled) extraAnd.push({ status: { not: "CANCELLED" } });
  if (sumMin !== null || sumMax !== null) {
    extraAnd.push({
      agreedAmount: {
        ...(sumMin !== null ? { gte: sumMin } : {}),
        ...(sumMax !== null ? { lte: sumMax } : {}),
      },
    });
  }
  if (extraAnd.length > 0) where.AND = extraAnd;
  // "Aktiv" tab va "Bosqich" filtri ikkalasi ham status'ni cheklasa - kesishma
  if (filter === "active" && sp.status) {
    where.status = ACTIVE_ORDER_STATUSES.includes(sp.status as OrderStatus)
      ? (sp.status as OrderStatus)
      : { in: [] };
  }

  // Kanban ustunlarning hammasini to'liq ko'rsatishi kerak — sahifalash
  // qo'llanilmaydi, o'rniga kattaroq qopqoq bilan cheklaymiz. Jadval esa
  // haqiqiy sahifalash (raqamli) bilan ishlaydi.
  const skip = view === "table" ? (pageNum - 1) * pageSize : 0;
  const take = view === "table" ? pageSize : KANBAN_CAP + 1;

  const sortKey = sp.sort ?? (view === "kanban" ? "upd" : "new");
  const [fetched, totalCount, sellers, allStages, stageRows] = await Promise.all([
    prisma.order.findMany({
      where,
      orderBy:
        sortKey === "old"
          ? { createdAt: "asc" }
          : sortKey === "upd"
            ? { updatedAt: "desc" }
            : sortKey === "sum_desc"
              ? { agreedAmount: { sort: "desc", nulls: "last" } }
              : sortKey === "sum_asc"
                ? { agreedAmount: { sort: "asc", nulls: "last" } }
                : { createdAt: "desc" },
      skip,
      take,
      include: { client: { select: { name: true } } },
    }),
    prisma.order.count({ where }),
    isSotuvchi
      ? Promise.resolve([])
      : prisma.employee.findMany({
          where: { counterparty: { deletedAt: null, ordersAsSeller: { some: {} } } },
          select: { counterpartyId: true, counterparty: { select: { name: true } } },
          orderBy: { counterparty: { name: "asc" } },
        }),
    ensureOrderStages(),
    // OS-161: bosqichlar chizig'i uchun sonlar (bosqich filtrisiz, boshqa filtrlar bilan)
    prisma.order.groupBy({
      by: ["status", "stageId"],
      where: { ...where, status: filter === "active" ? { in: ACTIVE_ORDER_STATUSES } : hideCancelled ? { not: "CANCELLED" } : undefined },
      _count: { _all: true },
    }),
  ]);
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const kanbanCapped = view === "kanban" && fetched.length > KANBAN_CAP;
  const list = kanbanCapped ? fetched.slice(0, KANBAN_CAP) : fetched;
  const hasFilters = !!(
    sp.q || sp.type || sp.status || sp.priority || sp.seller || sp.clientId || sp.pay || sp.from || sp.to || filter || hideCancelled || sumMin !== null || sumMax !== null
  );

  // Kanban ustunlari: tanlangan tur oqimi + ro'yxatda uchragan, lekin oqimda
  // yo'q (eski) holatlar - aks holda bunday buyurtmalar umuman ko'rinmasdi
  const flow: OrderStatus[] =
    sp.type === "MANUFACTURING"
      ? MANUFACTURING_FLOW
      : sp.type === "POS"
        ? stagesFor("POS")
        : sp.type
          ? RETAIL_FLOW
          : Array.from(new Set([...RETAIL_FLOW, ...MANUFACTURING_FLOW.filter((st) => list.some((o) => o.status === st))]));
  const extra = Array.from(new Set(list.map((o) => o.status))).filter(
    (st) => !flow.includes(st) && st !== "CANCELLED"
  );
  const kanbanStages: OrderStatus[] = [...extra, ...flow, ...(hideCancelled ? [] : (["CANCELLED"] as OrderStatus[]))];

  // Ustunlar: sozlamadagi tartib va nomlar; yashirilgan/arxivdagilari doskada ko'rinmaydi
  const kanbanStatusSet = new Set(kanbanStages);
  const boardStages = allStages.filter((st) => kanbanStatusSet.has(st.status));
  const columns = boardStages
    .filter((st) => !st.hidden && !st.archivedAt)
    .map((st) => ({ id: st.id, status: st.status, name: st.name, color: st.color, isSystem: st.isSystem, description: st.description ?? null }));
  const hiddenColumns = boardStages.filter((st) => st.hidden || st.archivedAt).length;
  const systemIds: Partial<Record<OrderStatus, string>> = {};
  const statusNames: Partial<Record<OrderStatus, string>> = {};
  for (const st of allStages) {
    if (st.isSystem) {
      systemIds[st.status] = st.id;
      statusNames[st.status] = st.name;
    }
  }
  // Bosqichlar chizig'i: ko'rinadigan ustunlar, har birining rangi va soni
  const visibleStageIds = new Set(columns.map((c) => c.id));
  const stripItems: StripItem[] = columns.map((c) => {
    const count = stageRows
      .filter((r) =>
        c.isSystem
          ? r.status === c.status && (r.stageId === null || !visibleStageIds.has(r.stageId))
          : r.stageId === c.id
      )
      .reduce((a, r) => a + r._count._all, 0);
    const active = sp.status === c.status;
    return {
      key: c.id,
      name: c.name,
      color: c.color,
      count,
      description: c.description,
      href: hrefWith({ status: active ? undefined : c.status }),
      active,
    };
  });
  const stripTotal = stageRows.reduce((a, r) => a + r._count._all, 0);
  const canManageStages = !!session && hasPermission(session, "settings.write");

  const countLabel = totalCount;
  const subtitle =
    filter === "active"
      ? `Aktiv buyurtmalar (${countLabel})`
      : filter === "debt"
        ? `Qarzi bor buyurtmalar (${countLabel})`
        : `Barcha buyurtmalar (${countLabel})`;

  return (
    <div>
      <PageHeader
        title="Buyurtmalar"
        subtitle={subtitle}
        actions={
          <Link
            href="/buyurtmalar/yangi"
            className="btn-dark"
          >
            <Plus size={16} aria-hidden /> Yangi buyurtma
          </Link>
        }
      />

      <div className="flex items-center gap-1 mb-3 overflow-x-auto" data-print-hide>
        {[
          { key: undefined, label: "Barchasi" },
          { key: "active", label: "Aktiv" },
          { key: "debt", label: "Qarzli" },
        ].map((t) => (
          <Link
            key={t.label}
            href={hrefWith({ filter: t.key })}
            aria-current={filter === t.key ? "page" : undefined}
            className={cn(
              "px-3 py-2 rounded-lg text-[13px] font-semibold whitespace-nowrap transition-colors",
              filter === t.key ? "bg-inverse text-inverse-ink" : "text-slate-600 hover:text-ink hover:bg-slate-100"
            )}
          >
            {t.label}
          </Link>
        ))}
      </div>

      <StageStrip items={stripItems} total={stripTotal} allHref={hrefWith({ status: undefined })} allActive={!sp.status} />

      <ListToolbar
        settings={{
          pageKey: "buyurtmalar",
          title: "Buyurtmalar",
          views: [
            { key: "kanban", label: "Kanban", icon: "kanban" },
            { key: "table", label: "Jadval", icon: "table" },
          ],
          defaultView: "kanban",
          sorts: ORDER_SORTS,
          defaultSort: view === "kanban" ? "upd" : "new",
          sizes: view === "table" ? [20, 50, 100] : undefined,
          defaultSize: 20,
          columns: ORDER_COLUMNS.map((c) => ({ ...c })),
          noColumns: view !== "table",
        }}
        searchPlaceholder="Raqami yoki mijoz bo'yicha qidirish…"
        selects={[
          {
            key: "type",
            label: "Turi",
            options: Object.entries(orderTypeLabel).map(([value, label]) => ({
              value,
              label,
            })),
          },
          {
            key: "status",
            label: "Bosqich",
            options: Object.entries(orderStatusLabel).map(([value, label]) => ({
              value,
              label,
            })),
          },
          {
            key: "priority",
            label: "Ustuvorlik",
            options: Object.entries(orderPriorityLabel).map(([value, label]) => ({
              value,
              label,
            })),
          },
          ...(sellers.length > 0
            ? [
                {
                  key: "seller",
                  label: "Sotuvchi",
                  options: sellers.map((e) => ({ value: e.counterpartyId, label: e.counterparty.name })),
                },
              ]
            : []),
          {
            key: "pay",
            label: "To'lov holati",
            options: [
              { value: "full", label: "To'liq to'langan" },
              { value: "partial", label: "Qisman to'langan" },
              { value: "unpaid", label: "To'lanmagan" },
            ],
          },
        ]}
        toggles={[{ key: "hideCancelled", label: "Bekor qilinganlarni yashirish" }]}
        ranges={[{ key: "sum", label: "Jami summa (buyurtma valyutasida)" }]}
        dateRange={{ label: "Sana oralig'i" }}
      />

      {kanbanCapped && (
        <p className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-[13px] text-amber-800">
          Faqat dastlabki {KANBAN_CAP} ta buyurtma ko&apos;rsatilmoqda (jami {totalCount} ta). Qidiruv yoki filtrni
          toraytiring, yoki &laquo;Jadval&raquo; ko&apos;rinishiga o&apos;ting.
        </p>
      )}
      {view === "kanban" ? (
        <OrdersKanban
          columns={columns}
          systemIds={systemIds}
          statusNames={statusNames}
          hiddenColumns={hiddenColumns}
          canManageStages={canManageStages}
          orders={list.map((o) => ({
            id: o.id,
            orderNumber: o.orderNumber,
            type: o.type,
            status: o.status,
            stageId: o.stageId,
            clientId: o.clientId,
            clientName: o.client?.name ?? o.clientNameSnapshot ?? "-",
            total: o.agreedAmount ?? 0,
            paidAmount: o.paidAmount,
            currency: o.orderCurrency,
            createdAtLabel: formatDateTime(o.createdAt),
            updatedAt: o.updatedAt.toISOString(),
          }))}
        />
      ) : (
        <OrdersTable
          filtered={hasFilters}
          orders={list.map((o) => ({
            id: o.id,
            orderNumber: o.orderNumber,
            createdAt: o.createdAt.toISOString(),
            createdAtLabel: formatDate(o.createdAt),
            clientId: o.clientId,
            clientName: o.client?.name ?? o.clientNameSnapshot ?? "-",
            type: o.type,
            status: o.status,
            priority: o.priority,
            total: o.agreedAmount ?? 0,
            paidAmount: o.paidAmount,
            currency: o.orderCurrency,
          }))}
          footer={
            <Pagination
              page={pageNum}
              totalPages={totalPages}
              totalCount={totalCount}
              pageSize={pageSize}
              buildHref={(p) => hrefWith({ page: String(p) })}
            />
          }
        />
      )}
    </div>
  );
}
