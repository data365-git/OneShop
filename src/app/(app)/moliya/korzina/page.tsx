import { prisma } from "@/lib/prisma";
import PageHeader from "@/components/page-header";
import EmptyState from "@/components/empty-state";
import Pagination from "@/components/pagination";
import { Trash2 } from "lucide-react";
import { getSession, hasPermission } from "@/lib/auth";
import { buildPaymentWhere, paymentInclude, toPaymentRow } from "@/lib/finance";
import FinanceTabs from "@/components/finance/finance-tabs";
import TrashTable from "@/components/finance/trash-table";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 50;

export default async function TrashPage({ searchParams }: { searchParams: Promise<{ page?: string; q?: string }> }) {
  const sp = await searchParams;
  const session = await getSession();
  const pageNum = Math.max(1, Number(sp.page) || 1);
  const where = buildPaymentWhere({ q: sp.q }, { trash: true });
  const [rows, total] = await Promise.all([
    prisma.payment.findMany({
      where,
      orderBy: { deletedAt: "desc" },
      skip: (pageNum - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: paymentInclude,
    }),
    prisma.payment.count({ where }),
  ]);
  return (
    <div>
      <PageHeader title="Korzina" subtitle="O'chirilgan operatsiyalar: tiklash yoki butunlay o'chirish" />
      <FinanceTabs trashCount={total} />
      <div className="panel overflow-hidden">
        {rows.length === 0 ? (
          <EmptyState title="Korzina bo'sh" icon={<Trash2 size={22} />} />
        ) : (
          <TrashTable
            rows={rows.map(toPaymentRow)}
            canWrite={hasPermission(session, "finance.write")}
            canManage={hasPermission(session, "finance.manage")}
          />
        )}
        <Pagination
          page={pageNum}
          totalPages={Math.max(1, Math.ceil(total / PAGE_SIZE))}
          totalCount={total}
          pageSize={PAGE_SIZE}
          buildHref={(p) => `/moliya/korzina?page=${p}`}
        />
      </div>
    </div>
  );
}
