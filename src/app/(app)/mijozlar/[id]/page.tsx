import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getSession, hasPermission } from "@/lib/auth";
import { EFFECTIVE_PAYMENT_WHERE, tashkentToday } from "@/lib/finance-core";
import PageHeader from "@/components/page-header";
import LinkedTasks from "@/components/tasks/linked-tasks";
import { formatMoney, formatDate, formatDateTime, formatPhone } from "@/lib/utils";
import {
  customerKindLabel,
  orderStatusLabel,
  orderStatusColor,
  paymentTxLabel,
} from "@/lib/labels";
import {
  ArrowLeft,
  Phone,
  MessageCircle,
  MapPin,
  Building2,
  Star,
  ShoppingCart,
  CreditCard,
  ShieldAlert,
} from "lucide-react";
import CreditLimitPanel from "./credit-limit-panel";

export const dynamic = "force-dynamic";

export default async function ClientDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const raw = await params;
  const id = decodeURIComponent(raw.id);
  const client = await prisma.counterparty.findUnique({
    where: { id },
    include: {
      clientProfile: true,
      counterpartyNotes: {
        orderBy: { createdAt: "desc" },
        take: 20,
      },
      extraExpenses: {
        orderBy: { date: "desc" },
        take: 10,
      },
    },
  });
  if (!client || client.type !== "CLIENT") notFound();

  const session = await getSession();
  const [orders, payments, ordersAggregate] = await Promise.all([
    prisma.order.findMany({
      where: { clientId: id },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
    prisma.payment.findMany({
      where: { counterpartyId: id, ...EFFECTIVE_PAYMENT_WHERE },
      orderBy: { date: "desc" },
      take: 20,
    }),
    prisma.order.aggregate({
      where: { clientId: id, status: { not: "CANCELLED" } },
      _sum: { agreedAmount: true, paidAmount: true },
      _count: true,
    }),
  ]);

  const totalOrdered = ordersAggregate._sum.agreedAmount ?? 0;
  const totalPaid = ordersAggregate._sum.paidAmount ?? 0;
  const debt = totalOrdered - totalPaid;

  return (
    <div>
      <PageHeader
        back="/mijozlar"
        title={client.name}
        subtitle={
          client.clientProfile
            ? customerKindLabel[client.clientProfile.customerKind]
            : "Mijoz"
        }
        actions={
          <div className="flex items-center gap-2">
            {/* Qarz bo'lsagina ko'rsatiladi - "Qarz: 0" ortiqcha shovqin */}
            {debt > 0 && (
              <span className="chip bg-rose-50 text-rose-700 py-1.5 px-3">
                <span className="font-semibold">Qarz:</span>
                <span className="font-bold ml-1 tabular-nums">{formatMoney(debt, client.balanceCurrency)}</span>
              </span>
            )}
            <Link
              href={`/buyurtmalar/yangi?client=${client.id}`}
              className="btn-primary"
            >
              + Yangi buyurtma
            </Link>
          </div>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
        <div className="space-y-4">
          <div className="panel p-5">
            <h3 className="font-bold text-[15px] mb-3">Kontakt</h3>
            <dl className="space-y-2 text-[13px]">
              {client.phone && (
                <div className="flex items-center gap-2">
                  <Phone size={14} className="text-ink-soft" />
                  <a
                    href={`tel:${client.phone}`}
                    className="font-semibold text-primary"
                  >
                    {formatPhone(client.phone)}
                  </a>
                </div>
              )}
              {client.phone2 && (
                <div className="flex items-center gap-2">
                  <Phone size={14} className="text-ink-soft" />
                  <span>{formatPhone(client.phone2)}</span>
                </div>
              )}
              {client.telegram && (
                <div className="flex items-center gap-2">
                  <MessageCircle size={14} className="text-ink-soft" />
                  <span>{client.telegram}</span>
                </div>
              )}
              {client.email && (
                <div className="flex items-center gap-2">
                  <span className="text-ink-soft w-4">@</span>
                  <span>{client.email}</span>
                </div>
              )}
              {client.address && (
                <div className="flex items-start gap-2">
                  <MapPin size={14} className="text-ink-soft mt-0.5" />
                  <span>{client.address}</span>
                </div>
              )}
              {client.inn && (
                <div className="flex items-center gap-2">
                  <Building2 size={14} className="text-ink-soft" />
                  <span>INN: {client.inn}</span>
                </div>
              )}
              {client.clientProfile?.rating && (
                <div className="flex items-center gap-2">
                  <Star size={14} className="text-warning" />
                  <span>Reyting: {client.clientProfile.rating}/5</span>
                </div>
              )}
            </dl>
          </div>

          <CreditLimitPanel
            clientId={client.id}
            initial={{
              creditLimit: client.clientProfile?.creditLimit ?? 0,
              creditLimitCurrency: client.clientProfile?.creditLimitCurrency ?? "UZS",
              creditLimitEnabled: client.clientProfile?.creditLimitEnabled ?? false,
            }}
            currentDebt={debt}
          />

          <div className="panel p-5">
            <h3 className="font-bold text-[15px] mb-3">Statistika</h3>
            <dl className="space-y-2 text-[13px]">
              <div className="flex justify-between">
                <dt className="text-ink-soft">Buyurtmalar</dt>
                <dd className="font-semibold">{ordersAggregate._count} ta</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-ink-soft">Umumiy summa</dt>
                <dd className="font-semibold">
                  {formatMoney(totalOrdered, client.balanceCurrency)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-ink-soft">To'landi</dt>
                <dd className="font-semibold text-success">
                  {formatMoney(totalPaid, client.balanceCurrency)}
                </dd>
              </div>
              <div className="pt-2 border-t border-border flex justify-between">
                <dt className="font-bold">Qarz</dt>
                <dd
                  className={`font-bold ${
                    debt > 0 ? "text-danger" : "text-success"
                  }`}
                >
                  {formatMoney(debt, client.balanceCurrency)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-ink-soft">Qo'shildi</dt>
                <dd>{formatDate(client.createdAt)}</dd>
              </div>
            </dl>
          </div>
        </div>

        <div className="lg:col-span-2 space-y-4">
          <div className="panel overflow-hidden">
            <div className="p-4 border-b border-border flex items-center gap-2">
              <ShoppingCart size={16} className="text-primary" />
              <h3 className="font-bold">Buyurtmalar ({orders.length})</h3>
            </div>
            {orders.length === 0 ? (
              <p className="p-6 text-center text-ink-soft text-sm">
                Buyurtmalar yo'q
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-[13px]">
                  <thead>
                    <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
                      <th className="text-left px-5 py-2">Raqami</th>
                      <th className="text-left px-5 py-2">Sana</th>
                      <th className="text-left px-5 py-2">Holat</th>
                      <th className="text-right px-5 py-2">Summa</th>
                      <th className="text-right px-5 py-2">Qarz</th>
                    </tr>
                  </thead>
                  <tbody>
                    {orders.map((o) => {
                      const d = (o.agreedAmount ?? 0) - o.paidAmount;
                      return (
                        <tr key={o.id} className="border-b border-border/50">
                          <td className="px-5 py-2">
                            <Link
                              href={`/buyurtmalar/${o.id}`}
                              className="font-semibold text-primary"
                            >
                              {o.orderNumber}
                            </Link>
                          </td>
                          <td className="px-5 py-2 text-ink-soft">
                            {formatDate(o.createdAt)}
                          </td>
                          <td className="px-5 py-2">
                            <span className={`chip ${orderStatusColor[o.status]}`}>
                              {orderStatusLabel[o.status]}
                            </span>
                          </td>
                          <td className="px-5 py-2 text-right font-semibold whitespace-nowrap tabular-nums">
                            {formatMoney(o.agreedAmount ?? 0, o.orderCurrency)}
                          </td>
                          <td
                            className={`px-5 py-2 text-right font-semibold whitespace-nowrap tabular-nums ${
                              d > 0 ? "text-danger" : "text-ink-soft"
                            }`}
                          >
                            {d > 0 ? formatMoney(d, o.orderCurrency) : "-"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="panel overflow-hidden">
            <div className="p-4 border-b border-border flex items-center gap-2">
              <CreditCard size={16} className="text-primary" />
              <h3 className="font-bold">To'lovlar tarixi ({payments.length})</h3>
            </div>
            {payments.length === 0 ? (
              <p className="p-6 text-center text-ink-soft text-sm">
                To'lovlar yo'q
              </p>
            ) : (
              <div className="space-y-1 p-3">
                {payments.map((p) => (
                  <div
                    key={p.id}
                    className="flex justify-between items-center p-2 rounded-lg hover:bg-panel-2"
                  >
                    <div>
                      <p className="text-sm font-semibold">
                        {paymentTxLabel[p.type]}
                      </p>
                      <p className="text-xs text-ink-soft">
                        {formatDateTime(p.date)}
                      </p>
                    </div>
                    <span
                      className={`text-[13px] font-semibold whitespace-nowrap tabular-nums ${
                        ["CASH_IN", "BANK_IN"].includes(p.type)
                          ? "text-success"
                          : "text-danger"
                      }`}
                    >
                      {["CASH_IN", "BANK_IN"].includes(p.type) ? "+" : "-"}
                      {formatMoney(p.amount, p.currency)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {session && hasPermission(session, "tasks.read") && (
            <LinkedTasks
              counterparty={{ id: client.id, name: client.name }}
              department="sales"
              today={tashkentToday()}
              canWrite={hasPermission(session, "tasks.write")}
              me={session.id}
            />
          )}

          {client.counterpartyNotes.length > 0 && (
            <div className="panel p-5">
              <h3 className="font-bold text-[15px] mb-3">Izohlar</h3>
              <ul className="space-y-2">
                {client.counterpartyNotes.map((n) => (
                  <li key={n.id} className="text-[13px] p-2 rounded-lg border border-border">
                    <p>{n.text}</p>
                    <p className="text-xs text-ink-soft mt-1">
                      {formatDateTime(n.createdAt)}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
