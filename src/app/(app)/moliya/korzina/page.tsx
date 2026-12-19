import { parsePageSize } from "@/lib/page-size";
import { prisma } from "@/lib/prisma";
import EmptyState from "@/components/empty-state";
import Pagination from "@/components/pagination";
import ListToolbar from "@/components/list-toolbar";
import { Trash2 } from "lucide-react";
import { getSession, hasPermission } from "@/lib/auth";
import { buildPaymentWhere, paymentInclude, payrollOrphanIds, PAYROLL_RESTORE_BLOCK, toPaymentRow } from "@/lib/finance";
import TrashTable, { TrashHeader, TrashNoMatch } from "@/components/finance/trash-table";
import { paymentDirLabel } from "@/lib/labels";
import { PageTableStyle } from "@/components/page-settings";

export const dynamic = "force-dynamic";

const SIZES = [25, 50, 100];

type SP = { page?: string; q?: string; dir?: string; sort?: string; size?: string; from?: string; to?: string };

export default async function TrashPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const session = await getSession();
  const pageNum = Math.max(1, Number(sp.page) || 1);
  const PAGE_SIZE = parsePageSize(sp.size, SIZES, 50);
  const where = buildPaymentWhere({ q: sp.q, dir: sp.dir, from: sp.from, to: sp.to }, { trash: true });
  const [rows, total, allTrash] = await Promise.all([
    prisma.payment.findMany({
      where,
      orderBy: [{ deletedAt: sp.sort === "old" ? "asc" : "desc" }, { seq: "desc" }],
      skip: (pageNum - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: paymentInclude,
    }),
    prisma.payment.count({ where }),
    prisma.payment.count({ where: { deletedAt: { not: null }, purgedAt: null } }),
  ]);
  const orphans = await payrollOrphanIds(rows);
  const viewRows = rows.map((r) => ({ ...toPaymentRow(r), restoreBlock: orphans.has(r.id) ? PAYROLL_RESTORE_BLOCK : null }));
  const hasFilters = !!(sp.q?.trim() || sp.dir || sp.from || sp.to);
  const keep = (p: number) => {
    const params = new URLSearchParams(
      Object.entries(sp).filter(([k, v]) => typeof v === "string" && v && k !== "page") as [string, string][]
    );
    params.set("page", String(p));
    return `/moliya/korzina?${params.toString()}`;
  };
  return (
    <div>
      <TrashHeader
        count={allTrash}
        filteredCount={total}
        filters={{ q: sp.q, dir: sp.dir, from: sp.from, to: sp.to }}
        canManage={hasPermission(session, "finance.delete_permanent")}
      />
      <ListToolbar
        searchPlaceholder="Raqam, kontragent, izoh, hisob, summa..."
        selects={[
          { key: "dir", label: "Tur", options: [{ value: "", label: "Hammasi" }, ...Object.entries(paymentDirLabel).map(([value, label]) => ({ value, label }))] },
        ]}
        dateRange={{ label: "Operatsiya sanasi" }}
        settings={{
          pageKey: "korzina",
          title: "Korzina",
          sorts: [
            { key: "new", label: "Avval yaqinda o'chirilganlari" },
            { key: "old", label: "Avval eskilari" },
          ],
          defaultSort: "new",
          sizes: SIZES,
          defaultSize: 50,
        }}
      />
      <div className="panel overflow-hidden">
        <PageTableStyle pageKey="korzina" />
        {rows.length === 0 ? (
          hasFilters ? <TrashNoMatch /> : <EmptyState title="Korzina bo'sh" message="O'chirilgan operatsiyalar shu yerda turadi - tiklash mumkin" icon={<Trash2 size={22} />} />
        ) : (
          <TrashTable
            rows={viewRows}
            canWrite={hasPermission(session, "finance.write")}
            canManage={hasPermission(session, "finance.delete_permanent")}
          />
        )}
        <Pagination page={pageNum} totalPages={Math.max(1, Math.ceil(total / PAGE_SIZE))} totalCount={total} pageSize={PAGE_SIZE} buildHref={keep} />
      </div>
    </div>
  );
}
