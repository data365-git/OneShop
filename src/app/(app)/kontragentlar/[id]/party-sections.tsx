// Mijoz va kontragent kartochkalari uchun umumiy bo'limlar (server komponentlar):
// kontakt, buyurtmalar, to'lovlar tarixi. Ikkala sahifa bir xil ko'rinadi.
import Link from "next/link";
import type { ReactNode } from "react";
import type { CounterpartyType, Currency, OrderStatus, PaymentTxType } from "@prisma/client";
import { Building2, CreditCard, Mail, MapPin, MessageCircle, Phone, ShoppingCart } from "lucide-react";
import ClickableRow from "@/components/clickable-row";
import { formatDate, formatDateTime, formatMoney, formatPhone } from "@/lib/utils";
import { orderStatusColor, orderStatusLabel, paymentTxLabel } from "@/lib/labels";
import { transactionNumber } from "@/lib/finance-core";

export interface ContactData {
  phone: string | null;
  phone2: string | null;
  telegram: string | null;
  email: string | null;
  address: string | null;
  inn: string | null;
}

export function ContactPanel({ c, extra }: { c: ContactData; extra?: ReactNode }) {
  const empty = !c.phone && !c.phone2 && !c.telegram && !c.email && !c.address && !c.inn;
  return (
    <div className="panel p-5">
      <h3 className="font-bold text-[15px] mb-3">Kontakt</h3>
      <dl className="space-y-2 text-[13px]">
        {c.phone && (
          <div className="flex items-center gap-2">
            <Phone size={14} className="text-ink-soft" />
            <a href={`tel:${c.phone}`} className="font-semibold text-primary">
              {formatPhone(c.phone)}
            </a>
          </div>
        )}
        {c.phone2 && (
          <div className="flex items-center gap-2">
            <Phone size={14} className="text-ink-soft" />
            <a href={`tel:${c.phone2}`}>{formatPhone(c.phone2)}</a>
          </div>
        )}
        {c.telegram && (
          <div className="flex items-center gap-2">
            <MessageCircle size={14} className="text-ink-soft" />
            <a href={`https://t.me/${c.telegram.replace(/^@/, "")}`} target="_blank" rel="noreferrer" className="text-primary hover:underline">{c.telegram}</a>
          </div>
        )}
        {c.email && (
          <div className="flex items-center gap-2">
            <Mail size={14} className="text-ink-soft" />
            <a href={`mailto:${c.email}`} className="text-primary hover:underline">{c.email}</a>
          </div>
        )}
        {c.address && (
          <div className="flex items-start gap-2">
            <MapPin size={14} className="text-ink-soft mt-0.5" />
            <span>{c.address}</span>
          </div>
        )}
        {c.inn && (
          <div className="flex items-center gap-2">
            <Building2 size={14} className="text-ink-soft" />
            <span>INN: {c.inn}</span>
          </div>
        )}
        {empty && <p className="text-ink-soft">Kontakt ma&apos;lumotlari kiritilmagan</p>}
        {extra}
      </dl>
    </div>
  );
}

export interface OrderRow {
  id: string;
  orderNumber: string;
  createdAt: Date;
  status: OrderStatus;
  agreedAmount: number | null;
  paidAmount: number;
  orderCurrency: Currency;
}

export function PartyOrdersPanel({ orders, total, partyName, showDebt }: { orders: OrderRow[]; total: number; partyName: string; showDebt: boolean }) {
  return (
    <div className="panel overflow-hidden">
      <div className="p-4 border-b border-border flex items-center gap-2">
        <ShoppingCart size={16} className="text-primary" />
        <h3 className="font-bold">
          Buyurtmalar ({orders.length === total ? total : `${orders.length} / ${total}`})
        </h3>
        {total > 0 && (
          <Link href={`/buyurtmalar?q=${encodeURIComponent(partyName)}`} className="ml-auto text-xs text-primary hover:underline">
            Barchasi
          </Link>
        )}
      </div>
      {orders.length === 0 ? (
        <p className="p-6 text-center text-ink-soft text-sm">Buyurtmalar yo&apos;q</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
                <th className="text-left px-5 py-2">Raqami</th>
                <th className="text-left px-5 py-2">Sana</th>
                <th className="text-left px-5 py-2">Holat</th>
                <th className="text-right px-5 py-2">Summa</th>
                {showDebt && <th className="text-right px-5 py-2">Qarz</th>}
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => {
                const d = (o.agreedAmount ?? 0) - o.paidAmount;
                return (
                  <ClickableRow key={o.id} href={`/buyurtmalar/${o.id}`} className="border-b border-border/50 hover:bg-panel-2">
                    <td className="px-5 py-2">
                      <Link href={`/buyurtmalar/${o.id}`} className="font-semibold text-primary hover:underline">
                        {o.orderNumber}
                      </Link>
                    </td>
                    <td className="px-5 py-2 text-ink-soft">{formatDate(o.createdAt)}</td>
                    <td className="px-5 py-2">
                      <span className={`chip ${orderStatusColor[o.status]}`}>{orderStatusLabel[o.status]}</span>
                    </td>
                    <td className="px-5 py-2 text-right font-semibold whitespace-nowrap tabular-nums">
                      {formatMoney(o.agreedAmount ?? 0, o.orderCurrency)}
                    </td>
                    {showDebt && (
                      <td className={`px-5 py-2 text-right font-semibold whitespace-nowrap tabular-nums ${d > 0.009 && o.status !== "CANCELLED" ? "text-danger" : "text-ink-soft"}`}>
                        {d > 0.009 && o.status !== "CANCELLED" ? formatMoney(d, o.orderCurrency) : "-"}
                      </td>
                    )}
                  </ClickableRow>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export interface PaymentRow {
  id: string;
  seq: number;
  type: PaymentTxType;
  date: Date;
  amount: number;
  currency: Currency;
  description: string | null;
  account: { name: string } | null;
  order: { id: string; orderNumber: string } | null;
}

export function PartyPaymentsPanel({ payments, total, partyName }: { payments: PaymentRow[]; total: number; partyName: string }) {
  return (
    <div className="panel overflow-hidden">
      <div className="p-4 border-b border-border flex items-center gap-2">
        <CreditCard size={16} className="text-primary" />
        <h3 className="font-bold">
          To&apos;lovlar tarixi ({payments.length === total ? total : `${payments.length} / ${total}`})
        </h3>
        {total > 0 && (
          <Link href={`/moliya/tranzaksiyalar?q=${encodeURIComponent(partyName)}`} className="ml-auto text-xs text-primary hover:underline">
            Barchasi
          </Link>
        )}
      </div>
      {payments.length === 0 ? (
        <p className="p-6 text-center text-ink-soft text-sm">To&apos;lovlar yo&apos;q</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <tbody>
              {payments.map((p) => {
                const isIn = p.type === "CASH_IN" || p.type === "BANK_IN";
                return (
                  <ClickableRow
                    key={p.id}
                    href={`/moliya/tranzaksiyalar?q=${transactionNumber(p.seq)}&open=${p.id}`}
                    className="border-b border-border/50 last:border-0 hover:bg-panel-2"
                  >
                    <td className="px-5 py-2">
                      <p className="font-semibold">{paymentTxLabel[p.type]}</p>
                      <p className="text-xs text-ink-soft">
                        {formatDateTime(p.date)} - {transactionNumber(p.seq)}
                      </p>
                    </td>
                    <td className="px-3 py-2 text-xs text-ink-soft">
                      {p.account?.name}
                      {p.order && (
                        <>
                          {p.account ? " - " : ""}
                          <Link href={`/buyurtmalar/${p.order.id}`} className="text-primary hover:underline">
                            {p.order.orderNumber}
                          </Link>
                        </>
                      )}
                      {p.description && <p className="truncate max-w-[220px]">{p.description}</p>}
                    </td>
                    <td className={`px-5 py-2 text-right font-semibold whitespace-nowrap tabular-nums ${isIn ? "text-success" : "text-danger"}`}>
                      {isIn ? "+" : "-"}
                      {formatMoney(p.amount, p.currency)}
                    </td>
                  </ClickableRow>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function partyHref(type: CounterpartyType, id: string): string {
  const enc = encodeURIComponent(id);
  return type === "CLIENT" ? `/mijozlar/${enc}` : type === "EMPLOYEE" ? `/xodimlar/${enc}` : `/kontragentlar/${enc}`;
}
