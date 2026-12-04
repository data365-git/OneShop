import Link from "next/link";
import { prisma } from "@/lib/prisma";
import PageHeader from "@/components/page-header";
import { getSession } from "@/lib/auth";
import { formatDate, formatDateTime } from "@/lib/utils";
import { orderTypeLabel, orderStatusLabel } from "@/lib/labels";
import { Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { ORDER_COLUMNS, ORDER_SORTS } from "./columns";
import type { OrderStatus, OrderType, Prisma } from "@prisma/client";
import { RETAIL_FLOW, MANUFACTURING_FLOW } from "@/lib/state-machine";
import ListToolbar from "@/components/list-toolbar";
import Pagination from "@/components/pagination";
import OrdersTable from "./orders-table";
import OrdersKanban from "./orders-kanban";

export const dynamic = "force-dynamic";

const ACTIVE_STATUSES: OrderStatus[] = [
  "BUYURTMA_OLINDI",
  "YETKAZILMOQDA",
  "PROCESSING",
  "READY",
];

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
    pay?: string;
    page?: string;
    view?: string;
    sort?: string;
    size?: string;
  }>;
}) {
  const sp = await searchParams;
  const filter = sp.filter;
  const pageSize = [20, 50, 100].includes(Number(sp.size)) ? Number(sp.size) : 20;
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

  // Mas'ul (otvetstvenniy) bo'yicha filter: SOTUVCHI faqat o'zi biriktirilgan
  // buyurtmalarni ko'radi.  Rahbar/Bosh admin — hammasini.
  // Kelajakda `seller.userId = session.id` bilan aniqlash mumkin.
  const isSotuvchi =
    session?.role === "SOTUVCHI" || session?.role === "SELLER";

  const where: Prisma.OrderWhereInput = {
    ...(filter === "active"
      ? { status: { in: ACTIVE_STATUSES } }
      : filter === "debt"
        ? { status: { not: "CANCELLED" as const } }
        : {}),
    ...(isSotuvchi
      ? {
          seller: {
            is: { employee: { is: { userId: session?.id ?? "__none__" } } },
          },
        }
      : {}),
    ...(sp.type ? { type: sp.type as OrderType } : {}),
    ...(sp.status ? { status: sp.status as OrderStatus } : {}),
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

  // Kanban ustunlarning hammasini to'liq ko'rsatishi kerak — sahifalash
  // qo'llanilmaydi, o'rniga kattaroq qopqoq bilan cheklaymiz. Jadval esa
  // haqiqiy sahifalash (raqamli) bilan ishlaydi.
  const skip = view === "table" ? (pageNum - 1) * pageSize : 0;
  const take = view === "table" ? pageSize : 500;

  const [orders, totalCount] = await Promise.all([
    prisma.order.findMany({
      where,
      orderBy:
        sp.sort === "old"
          ? { createdAt: "asc" }
          : sp.sort === "sum_desc"
            ? { agreedAmount: { sort: "desc", nulls: "last" } }
            : sp.sort === "sum_asc"
              ? { agreedAmount: { sort: "asc", nulls: "last" } }
              : { createdAt: "desc" },
      skip,
      take,
      include: { client: { select: { name: true } } },
    }),
    view === "table" ? prisma.order.count({ where }) : Promise.resolve(0),
  ]);
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  const list =
    filter === "debt"
      ? orders.filter((o) => (o.agreedAmount ?? 0) - o.paidAmount > 0)
      : sp.pay
        ? orders.filter((o) => {
            const debt = (o.agreedAmount ?? 0) - o.paidAmount;
            if (sp.pay === "full") return debt <= 0 && o.status !== "CANCELLED";
            if (sp.pay === "partial") return debt > 0 && o.paidAmount > 0;
            if (sp.pay === "unpaid") return o.paidAmount === 0 && o.status !== "CANCELLED";
            return true;
          })
        : orders;

  // Kanban ustunlari: tanlangan tur oqimi + ro'yxatda uchragan, lekin oqimda
  // yo'q (eski) holatlar - aks holda bunday buyurtmalar umuman ko'rinmasdi
  const flow: OrderStatus[] =
    sp.type === "MANUFACTURING"
      ? MANUFACTURING_FLOW
      : sp.type === "POS"
        ? ["YANGI_SOROV", "YAKUNLANDI"]
        : sp.type
          ? RETAIL_FLOW
          : [...RETAIL_FLOW, ...MANUFACTURING_FLOW.filter((st) => list.some((o) => o.status === st))];
  const extra = Array.from(new Set(list.map((o) => o.status))).filter(
    (st) => !flow.includes(st) && st !== "CANCELLED"
  );
  const kanbanStages: OrderStatus[] = [...extra, ...flow, "CANCELLED"];

  const countLabel = view === "table" ? totalCount : list.length;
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
            <Plus size={16} /> Yangi buyurtma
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
            className={cn(
              "px-3 py-1.5 rounded-lg text-[13px] font-semibold whitespace-nowrap transition-colors",
              filter === t.key ? "bg-[#0f172a] text-white dark:bg-slate-800 dark:text-[#0f172a]" : "text-slate-600 hover:text-ink hover:bg-slate-100"
            )}
          >
            {t.label}
          </Link>
        ))}
      </div>

      <ListToolbar
        settings={{
          pageKey: "buyurtmalar",
          title: "Buyurtmalar",
          views: [
            { key: "kanban", label: "Kanban", icon: "kanban" },
            { key: "table", label: "Jadval", icon: "table" },
          ],
          defaultView: "kanban",
          sorts: view === "table" ? ORDER_SORTS : undefined,
          defaultSort: "new",
          sizes: view === "table" ? [20, 50, 100] : undefined,
          defaultSize: 20,
          columns: ORDER_COLUMNS.map((c) => ({ ...c })),
          noColumns: view !== "table",
        }}
        searchPlaceholder="Raqami yoki mijoz bo'yicha qidirish..."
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
            key: "pay",
            label: "To'lov holati",
            options: [
              { value: "full", label: "To'liq to'langan" },
              { value: "partial", label: "Qisman to'langan" },
              { value: "unpaid", label: "To'lanmagan" },
            ],
          },
        ]}
        dateRange={{ label: "Sana oralig'i" }}
      />

      {view === "kanban" ? (
        <OrdersKanban
          stages={kanbanStages}
          orders={list.map((o) => ({
            id: o.id,
            orderNumber: o.orderNumber,
            type: o.type,
            status: o.status,
            clientName: o.client?.name ?? o.clientNameSnapshot ?? "-",
            total: o.agreedAmount ?? 0,
            currency: o.orderCurrency,
            createdAtLabel: formatDateTime(o.createdAt),
            updatedAt: o.updatedAt.toISOString(),
          }))}
        />
      ) : (
        <OrdersTable
          orders={list.map((o) => ({
            id: o.id,
            orderNumber: o.orderNumber,
            createdAt: o.createdAt.toISOString(),
            createdAtLabel: formatDate(o.createdAt),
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
