import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { EFFECTIVE_PAYMENT_WHERE, tashkentToday } from "@/lib/finance-core";
import PageHeader from "@/components/page-header";
import LinkedTasks from "@/components/tasks/linked-tasks";
import { formatMoney, formatDate } from "@/lib/utils";
import { counterpartyTypeLabel } from "@/lib/labels";
import { getSession, hasPermission } from "@/lib/auth";
import { fmtDateTime } from "@/lib/date-format";
import { ExternalLink } from "lucide-react";
import { loadFinanceOptions } from "@/lib/finance-options";
import PayDebtButton from "./pay-debt-button";
import { EditPartyButton, DeletePartyButton, RestorePartyButton } from "./party-actions";
import PartyNotes from "./party-notes";
import { ContactPanel, PartyOrdersPanel, PartyPaymentsPanel } from "./party-sections";

export const dynamic = "force-dynamic";

export default async function CounterpartyDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const raw = await params;
  const id = decodeURIComponent(raw.id);
  const party = await prisma.counterparty.findUnique({
    where: { id },
    include: {
      employee: true,
      counterpartyNotes: { orderBy: { createdAt: "desc" }, take: 50 },
    },
  });
  if (!party) notFound();
  // Bitta yozuv - bitta sahifa: mijoz va xodimning o'z kartochkasi bor
  if (party.type === "CLIENT") redirect(`/mijozlar/${encodeURIComponent(party.id)}`);
  if (party.type === "EMPLOYEE" && party.employee) redirect(`/xodimlar/${encodeURIComponent(party.id)}`);

  const session = await getSession();
  const canWrite = hasPermission(session, "counterparties.write");
  const archived = !!party.deletedAt;

  const [orders, orderTotal, payments, paymentTotal] = await Promise.all([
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
  ]);

  const owedByUs = ["SUPPLIER", "LENDER", "OTHER"].includes(party.type);
  const hasHistory = orderTotal > 0 || paymentTotal > 0 || Math.abs(party.balanceValue) > 0.01;
  const canPay = hasPermission(session, "finance.write") && !archived && owedByUs && party.balanceValue > 0.009;
  const financeOptions = canPay ? await loadFinanceOptions() : null;
  const lockReason = hasHistory ? "Buyurtma yoki to'lov tarixi bor - turini o'zgartirib bo'lmaydi" : null;

  return (
    <div>
      <PageHeader
        back="/kontragentlar"
        title={party.name}
        subtitle={
          counterpartyTypeLabel[party.type] +
          (archived ? " - arxivda" : party.status !== "active" ? " - nofaol" : "")
        }
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            {party.employee && (
              <Link href={`/xodimlar/${encodeURIComponent(party.id)}`} className="btn-soft">
                <ExternalLink size={15} /> Xodim kartochkasi
              </Link>
            )}
            {canPay && financeOptions && (
              <PayDebtButton
                options={financeOptions}
                partyId={party.id}
                partyName={party.name}
                partyType={party.type}
                debt={party.balanceValue}
                currency={party.balanceCurrency}
              />
            )}
            {canWrite && archived && <RestorePartyButton id={party.id} name={party.name} />}
            {canWrite && !archived && (
              <>
                <EditPartyButton
                  party={{
                    id: party.id,
                    name: party.name,
                    type: party.type,
                    phone: party.phone,
                    phone2: party.phone2,
                    email: party.email,
                    telegram: party.telegram,
                    address: party.address,
                    inn: party.inn,
                    status: party.status,
                    balanceValue: party.balanceValue,
                    balanceCurrency: party.balanceCurrency,
                  }}
                  typeLockedReason={lockReason}
                />
                <DeletePartyButton id={party.id} name={party.name} hasHistory={hasHistory} />
              </>
            )}
          </div>
        }
      />

      {archived && (
        <div className="alert-strip is-info mb-4 text-[13px]">
          Bu kontragent arxivda - ro&apos;yxatlarda ko&apos;rinmaydi, lekin buyurtma va to&apos;lovlar tarixi saqlangan.
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
        <div className="space-y-4">
          <ContactPanel c={party} />

          <div className="panel p-5">
            <h3 className="font-bold text-[15px] mb-3">Hisob-kitob</h3>
            <dl className="space-y-2 text-[13px]">
              {owedByUs ? (
                <div className="flex justify-between">
                  <dt className="text-ink-soft">Bizning qarzimiz</dt>
                  <dd className={`font-bold tabular-nums ${party.balanceValue > 0.009 ? "text-warning" : ""}`}>
                    {formatMoney(party.balanceValue, party.balanceCurrency)}
                  </dd>
                </div>
              ) : (
                <p className="text-ink-soft">Bu turdagi kontragentda qarz hisobi yuritilmaydi</p>
              )}
              <div className="flex justify-between">
                <dt className="text-ink-soft">Buyurtmalar</dt>
                <dd className="font-semibold">{orderTotal} ta</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-ink-soft">To&apos;lovlar</dt>
                <dd className="font-semibold">{paymentTotal} ta</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-ink-soft">Qo&apos;shildi</dt>
                <dd>{formatDate(party.createdAt)}</dd>
              </div>
            </dl>
          </div>
        </div>

        <div className="lg:col-span-2 space-y-4">
          {orderTotal > 0 && <PartyOrdersPanel orders={orders} total={orderTotal} partyName={party.name} showDebt={false} />}
          <PartyPaymentsPanel payments={payments} total={paymentTotal} partyName={party.name} />

          {session && hasPermission(session, "tasks.read") && (
            <LinkedTasks
              counterparty={{ id: party.id, name: party.name }}
              department={party.type === "SUPPLIER" ? "warehouse" : "general"}
              today={tashkentToday()}
              canWrite={hasPermission(session, "tasks.write")}
              me={session.id}
            />
          )}

          <PartyNotes
            partyId={party.id}
            canWrite={canWrite && !archived}
            notes={party.counterpartyNotes.map((n) => ({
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
