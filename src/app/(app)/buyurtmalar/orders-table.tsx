"use client";

import Link from "next/link";
import type { OrderStatus, OrderType, OrderPriority, Currency } from "@prisma/client";
import { orderStatusLabel, orderStatusColor, orderTypeLabel, orderPriorityLabel, orderPriorityColor } from "@/lib/labels";
import { formatMoney } from "@/lib/utils";
import { usePageColumns } from "@/lib/page-settings";
import { ORDER_COLUMNS, type OrderColumnKey } from "./columns";
import ClickableRow from "@/components/clickable-row";
import EmptyState from "@/components/empty-state";
import { ShoppingCart } from "lucide-react";

export interface TableOrder {
  id: string;
  orderNumber: string;
  createdAt: string;
  // Serverda tayyor formatlangan sana — jadval qatorida shuni ko'rsatamiz
  // (mijoz tomonida qayta formatlash server/brauzer ICU farqidan
  // hydration xatosiga olib kelishi mumkin edi).
  createdAtLabel: string;
  clientId: string | null;
  clientName: string;
  type: OrderType;
  status: OrderStatus;
  priority: OrderPriority;
  total: number;
  paidAmount: number;
  currency: Currency;
}

export default function OrdersTable({
  orders,
  footer,
  filtered = false,
}: {
  orders: TableOrder[];
  footer?: React.ReactNode;
  /** Qidiruv/filtr yoqilgan - bo'sh natija "topilmadi" deb ko'rsatiladi */
  filtered?: boolean;
}) {
  const { visible } = usePageColumns("buyurtmalar", ORDER_COLUMNS);
  const labelOf = Object.fromEntries(ORDER_COLUMNS.map((c) => [c.key, c.label])) as Record<OrderColumnKey, string>;
  const visibleCols = visible.map((key) => ({ key, label: labelOf[key] }));
  const right = (k: OrderColumnKey) => k === "total" || k === "paid" || k === "debt";

  return (
    <div className="panel overflow-hidden">
      {orders.length === 0 ? (
        filtered ? (
          <EmptyState
            title="Filtr bo'yicha hech narsa topilmadi"
            message="Qidiruv yoki filtrlarni o'zgartirib ko'ring"
            icon={<ShoppingCart size={22} aria-hidden />}
            action={
              <Link href="/buyurtmalar" className="btn-soft">
                Filtrni tozalash
              </Link>
            }
          />
        ) : (
          <EmptyState
            title="Buyurtma yo'q"
            message="Birinchi buyurtmani yaratish uchun 'Yangi buyurtma' tugmasini bosing"
            icon={<ShoppingCart size={22} aria-hidden />}
            action={
              <Link href="/buyurtmalar/yangi" className="btn-primary">
                Yangi buyurtma
              </Link>
            }
          />
        )
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]" data-page-table="buyurtmalar">
            <thead>
              <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
                {visibleCols.map((c) => (
                  <th
                    key={c.key}
                    className={`px-4 py-3 ${right(c.key) ? "text-right" : "text-left"}`}
                  >
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => {
                const debt = o.total - o.paidAmount;
                const paidFully = debt <= 0;
                const cellFor = (key: OrderColumnKey) => {
                  switch (key) {
                    case "orderNumber":
                      return (
                        <Link
                          href={`/buyurtmalar/${o.id}`}
                          className="inline-block py-1.5 font-semibold text-primary"
                        >
                          {o.orderNumber}
                        </Link>
                      );
                    case "createdAt":
                      return <span className="text-ink-soft">{o.createdAtLabel}</span>;
                    case "clientName":
                      return o.clientId ? (
                        <Link href={`/mijozlar/${o.clientId}`} className="inline-block py-1.5 hover:text-primary">
                          {o.clientName}
                        </Link>
                      ) : (
                        o.clientName
                      );
                    case "type":
                      return <span className="text-ink-soft">{orderTypeLabel[o.type]}</span>;
                    case "status":
                      return (
                        <span className={`chip ${orderStatusColor[o.status]}`}>
                          {orderStatusLabel[o.status]}
                        </span>
                      );
                    case "priority":
                      return o.priority !== "NORMAL" ? (
                        <span className={`chip ${orderPriorityColor[o.priority]}`}>
                          {orderPriorityLabel[o.priority]}
                        </span>
                      ) : null;
                    case "total":
                      return (
                        <span className="font-semibold whitespace-nowrap">
                          {formatMoney(o.total, o.currency)}
                        </span>
                      );
                    case "paid":
                      return o.paidAmount > 0 ? (
                        <span className="whitespace-nowrap">{formatMoney(o.paidAmount, o.currency)}</span>
                      ) : (
                        <span className="text-ink-soft">-</span>
                      );
                    case "debt":
                      return o.status === "CANCELLED" || paidFully ? (
                        <span className="text-ink-soft">-</span>
                      ) : (
                        <span className="text-danger font-bold whitespace-nowrap">{formatMoney(debt, o.currency)}</span>
                      );
                  }
                };
                return (
                  <ClickableRow
                    key={o.id}
                    href={`/buyurtmalar/${o.id}`}
                    className="border-b border-border last:border-0 hover:bg-panel-2"
                  >
                    {visibleCols.map((c) => (
                      <td
                        key={c.key}
                        className={`px-4 py-2 ${right(c.key) ? "text-right tabular-nums" : ""}`}
                      >
                        {cellFor(c.key)}
                      </td>
                    ))}
                  </ClickableRow>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {footer}
    </div>
  );
}
