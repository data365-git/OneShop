import { prisma } from "@/lib/prisma";
import { getSession, hasPermission } from "@/lib/auth";
import PageHeader from "@/components/page-header";
import FinanceTabs from "@/components/finance/finance-tabs";
import RecurringManager from "@/components/finance/recurring-manager";
import { loadFinanceOptions } from "@/lib/finance-options";
import { RECURRENCE_INTERVALS, tashkentToday, type RecurrenceInterval } from "@/lib/finance-core";

export const dynamic = "force-dynamic";

export default async function RecurringPage() {
  const session = await getSession();
  const [items, options] = await Promise.all([
    prisma.recurringPayment.findMany({
      orderBy: [{ isActive: "desc" }, { nextDueOn: "asc" }],
      include: {
        account: { select: { name: true } },
        category: { select: { name: true } },
        _count: { select: { payments: { where: { deletedAt: null } } } },
      },
    }),
    loadFinanceOptions(),
  ]);
  return (
    <div>
      <PageHeader title="Takroriy to'lovlar" subtitle="Ijara, obunalar va doimiy xarajatlar - muddati yaqinlashganda eslatma keladi" />
      <FinanceTabs />
      <RecurringManager
        today={tashkentToday()}
        options={options}
        canWrite={!!session && hasPermission(session, "finance.write")}
        items={items.map((i) => ({
          id: i.id,
          name: i.name,
          amount: i.amount,
          currency: i.currency,
          accountId: i.accountId,
          accountName: i.account?.name ?? null,
          categoryId: i.categoryId,
          categoryName: i.category?.name ?? null,
          department: i.department,
          counterpartyName: i.counterpartyName,
          interval: ((RECURRENCE_INTERVALS as readonly string[]).includes(i.interval) ? i.interval : "monthly") as RecurrenceInterval,
          nextDueOn: i.nextDueOn.toISOString().slice(0, 10),
          isActive: i.isActive,
          notes: i.notes,
          lastPaidAt: i.lastPaidAt?.toISOString() ?? null,
          paymentsCount: i._count.payments,
        }))}
      />
    </div>
  );
}
