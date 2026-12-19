import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getSession, hasPermission } from "@/lib/auth";
import { isClientScoped } from "@/lib/client-scope";
import OwnerPanel from "./owner-panel";
import { EFFECTIVE_PAYMENT_WHERE, tashkentToday } from "@/lib/finance-core";
import { latestUsdRate } from "@/lib/finance";
import { clientDebt, formatDebt, hasDebt, type DebtByCurrency } from "@/lib/debts";
import PageHeader from "@/components/page-header";
import LinkedTasks from "@/components/tasks/linked-tasks";
import { formatDate } from "@/lib/utils";
import { customerKindLabel } from "@/lib/labels";
import { Star } from "lucide-react";
import type { Currency } from "@prisma/client";
import CreditLimitPanel from "./credit-limit-panel";
import { loadFinanceOptions } from "@/lib/finance-options";
import ClientDebtPayButton from "@/components/finance/client-debt-pay-button";
import { EditPartyButton, DeletePartyButton, RestorePartyButton } from "../../kontragentlar/[id]/party-actions";
import PartyNotes from "../../kontragentlar/[id]/party-notes";
import { ContactPanel, PartyOrdersPanel, PartyPaymentsPanel } from "../../kontragentlar/[id]/party-sections";
import { fmtDateTime } from "@/lib/date-format";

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
      counterpartyNotes: { orderBy: { createdAt: "desc" }, take: 50 },
    },
  });
  if (!client || client.type !== "CLIENT") notFound();

  const session = await getSession();
  // Sotuvchi/menejer boshqa (yoki egasiz) mijoz kartochkasini ID bilan ham ocha olmaydi
  if (isClientScoped(session) && client.ownerId !== null && client.ownerId !== session?.id) notFound();
  const canAssign = hasPermission(session, "clients.assign");
  const owners = canAssign
    ? await prisma.user.findMany({
        where: { isActive: true, role: { in: ["SOTUVCHI", "SELLER", "MANAGER", "ADMIN", "RAHBAR", "SUPER_ADMIN"] } },
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      })
    : [];
  const ownerName = client.ownerId ? (await prisma.user.findUnique({ where: { id: client.ownerId }, select: { name: true } }))?.name ?? null : null;
  const canWrite = hasPermission(session, "counterparties.write") || hasPermission(session, "clients.write");
  const canCredit = hasPermission(session, "clients.write");
  const archived = !!client.deletedAt;

  const [orders, orderTotal, payments, paymentTotal, byCurrency, debt, usdRate] = await Promise.all([
    prisma.order.findMany({
      where: { clientId: id },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: { id: true, orderNumber: true, createdAt: true, status: true, agreedAmount: true, paidAmount: true, orderCurrency: true },
    }),
    prisma.order.count({ where: { clientId: id } }),
    prisma.payment.findMany({
      where: { counterpartyId: id, ...EFFECTIVE_PAYMENT_WHERE },
      orderBy: { date: "desc" },
      take: 20,
      select: {
        id: true, seq: true, type: true, date: true, amount: true, currency: true, description: true,
        account: { select: { name: true } },
        order: { select: { id: true, orderNumber: true } },
      },
    }),
    prisma.payment.count({ where: { counterpartyId: id, ...EFFECTIVE_PAYMENT_WHERE } }),
    prisma.order.groupBy({
      by: ["orderCurrency"],
      where: { clientId: id, status: { not: "CANCELLED" } },
      _sum: { agreedAmount: true, paidAmount: true },
      _count: true,
    }),
    // Yagona qarz hisobi (valyuta bo'yicha, har bir buyurtmaning musbat qarzi)
    clientDebt(prisma, id),
    latestUsdRate("UZS"),
  ]);

  const ordered: DebtByCurrency = {};
  const paid: DebtByCurrency = {};
  let orderCount = 0;
  for (const g of byCurrency) {
    ordered[g.orderCurrency as Currency] = g._sum.agreedAmount ?? 0;
    paid[g.orderCurrency as Currency] = g._sum.paidAmount ?? 0;
    orderCount += g._count;
  }
  const indebted = hasDebt(debt.byCurrency);
  const canFinance = !!session && hasPermission(session, "finance.write");
  const financeOptions = canFinance && indebted && !archived ? await loadFinanceOptions() : null;
  const hasHistory = orderTotal > 0 || paymentTotal > 0;
  const lockReason = hasHistory
    ? `Buyurtma (${orderTotal}) yoki to'lov (${paymentTotal}) tarixi bor - turini o'zgartirib bo'lmaydi`
    : null;

  return (
    <div>
      <PageHeader
        back="/mijozlar"
        title={client.name}
        subtitle={
          (client.clientProfile ? customerKindLabel[client.clientProfile.customerKind] : "Mijoz") +
          (archived ? " - arxivda" : client.status !== "active" ? " - nofaol" : "")
        }
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            {/* Qarz bo'lsagina ko'rsatiladi - "Qarz: 0" ortiqcha shovqin */}
            {indebted && (
              <span className="chip bg-rose-50 text-rose-700 py-1.5 px-3">
                <span className="font-semibold">Qarz:</span>
                <span className="font-bold ml-1 tabular-nums">{formatDebt(debt.byCurrency)}</span>
              </span>
            )}
            {financeOptions && (
              <ClientDebtPayButton
                options={financeOptions}
                clientId={client.id}
                clientName={client.name}
                debt={debt.byCurrency as Record<string, number>}
                orders={debt.orders}
              />
            )}
            {!archived && hasPermission(session, "orders.write") && (
              <Link href={`/buyurtmalar/yangi?clientId=${client.id}`} className="btn-primary">
                + Yangi buyurtma
              </Link>
            )}
            {canWrite && archived && <RestorePartyButton id={client.id} name={client.name} />}
            {canWrite && !archived && (
              <>
                <EditPartyButton
                  party={{
                    id: client.id,
                    name: client.name,
                    type: client.type,
                    phone: client.phone,
                    phone2: client.phone2,
                    email: client.email,
                    telegram: client.telegram,
                    address: client.address,
                    inn: client.inn,
                    status: client.status,
                    customerKind: client.clientProfile?.customerKind ?? "RETAIL",
                    rating: client.clientProfile?.rating ?? null,
                  }}
                  typeLockedReason={lockReason}
                />
                <DeletePartyButton id={client.id} name={client.name} hasHistory={hasHistory} redirectTo="/mijozlar" noun="mijoz" />
              </>
            )}
          </div>
        }
      />

      {archived && (
        <div className="alert-strip is-info mb-4 text-[13px]">
          Bu mijoz arxivda - ro&apos;yxatlarda ko&apos;rinmaydi, lekin buyurtma va to&apos;lovlar tarixi saqlangan.
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
        <div className="space-y-4">
          <ContactPanel
            c={client}
            extra={
              client.clientProfile?.rating ? (
                <div className="flex items-center gap-2">
                  <Star size={14} className="text-warning" aria-hidden />
                  <span>Reyting: {client.clientProfile.rating}/5</span>
                </div>
              ) : null
            }
          />

          <OwnerPanel clientId={client.id} ownerId={client.ownerId} ownerName={ownerName} owners={owners} canAssign={canAssign && !archived} />

          <CreditLimitPanel
            clientId={client.id}
            canWrite={canCredit && !archived}
            initial={{
              creditLimit: client.clientProfile?.creditLimit ?? 0,
              creditLimitCurrency: client.clientProfile?.creditLimitCurrency ?? "UZS",
              creditLimitEnabled: client.clientProfile?.creditLimitEnabled ?? false,
            }}
            debt={debt.byCurrency}
            usdRate={usdRate}
          />

          <div className="panel p-5">
            <h2 className="font-bold text-[15px] mb-3">Statistika</h2>
            <dl className="space-y-2 text-[13px]">
              <div className="flex justify-between">
                <dt className="text-ink-soft">Buyurtmalar</dt>
                <dd className="font-semibold">{orderCount} ta</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-soft">Umumiy summa</dt>
                <dd className="font-semibold tabular-nums text-right">{formatDebt(ordered, "0")}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-soft">To&apos;landi</dt>
                <dd className="font-semibold text-success tabular-nums text-right">{formatDebt(paid, "0")}</dd>
              </div>
              <div className="pt-2 border-t border-border flex justify-between gap-3">
                <dt className="font-bold">Qarz</dt>
                <dd className={`font-bold tabular-nums text-right ${indebted ? "text-danger" : "text-success"}`}>
                  {formatDebt(debt.byCurrency, "0")}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-ink-soft">Qo&apos;shildi</dt>
                <dd>{formatDate(client.createdAt)}</dd>
              </div>
            </dl>
          </div>
        </div>

        <div className="lg:col-span-2 space-y-4">
          <PartyOrdersPanel orders={orders} total={orderTotal} partyName={client.name} showDebt />
          <PartyPaymentsPanel payments={payments} total={paymentTotal} partyName={client.name} />

          {session && hasPermission(session, "tasks.read") && (
            <LinkedTasks
              counterparty={{ id: client.id, name: client.name }}
              department="sales"
              today={tashkentToday()}
              canWrite={hasPermission(session, "tasks.write")}
              me={session.id}
            />
          )}

          <PartyNotes
            partyId={client.id}
            canWrite={canWrite && !archived}
            notes={client.counterpartyNotes.map((n) => ({
              id: n.id,
              text: n.text,
              createdAt: fmtDateTime(n.createdAt.toISOString()),
              createdBy: n.createdBy,
            }))}
          />
        </div>
      </div>
    </div>
  );
}
