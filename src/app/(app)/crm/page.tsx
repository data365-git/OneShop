import { clientScope } from "@/lib/client-scope";
import { redirect } from "next/navigation";
import { CRM_ENABLED } from "@/lib/features";
import type { Prisma } from "@prisma/client";
import PageHeader from "@/components/page-header";
import ListToolbar from "@/components/list-toolbar";
import { prisma } from "@/lib/prisma";
import { getSession, hasPermission } from "@/lib/auth";
import { formatDate } from "@/lib/utils";
import { ensureStages } from "@/app/api/crm/stages";
import LeadsKanban from "./leads-kanban";

export const dynamic = "force-dynamic";

const CAP = 1000;
const SORTS = [
  { key: "new", label: "Avval yangilari" },
  { key: "old", label: "Avval eskilari" },
  { key: "az", label: "Ism: A-Z" },
  { key: "za", label: "Ism: Z-A" },
];

export default async function CrmPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; source?: string; sort?: string }>;
}) {
  if (!CRM_ENABLED) redirect("/");
  const sp = await searchParams;
  const session = await getSession();
  const canWrite = !!session && hasPermission(session, "clients.write");
  const canOrder = !!session && hasPermission(session, "orders.write");

  const stages = await ensureStages("LEAD");

  const where: Prisma.CounterpartyWhereInput = {
    type: "CLIENT",
    ...clientScope(session),
    deletedAt: null,
    clientProfile: { is: { funnel: "LEAD", ...(sp.source ? { source: sp.source } : {}) } },
    ...(sp.q
      ? {
          OR: [
            { name: { contains: sp.q, mode: "insensitive" } },
            { phone: { contains: sp.q } },
            { notes: { contains: sp.q, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [fetched, total, sourceRows] = await Promise.all([
    prisma.counterparty.findMany({
      where,
      include: { clientProfile: true },
      orderBy:
        sp.sort === "old"
          ? { createdAt: "asc" }
          : sp.sort === "az"
            ? { name: "asc" }
            : sp.sort === "za"
              ? { name: "desc" }
              : { createdAt: "desc" },
      take: CAP + 1,
    }),
    prisma.counterparty.count({ where }),
    prisma.clientProfile.findMany({
      where: { funnel: "LEAD", source: { not: null }, counterparty: { deletedAt: null } },
      select: { source: true },
      distinct: ["source"],
    }),
  ]);
  const capped = fetched.length > CAP;
  const leads = capped ? fetched.slice(0, CAP) : fetched;
  const filtered = !!(sp.q || sp.source);

  return (
    <div>
      <PageHeader title="CRM - Lid voronkasi" subtitle={`Lidlar (${total})`} />

      <ListToolbar
        searchPlaceholder="Ism, telefon yoki izoh bo'yicha qidirish..."
        selects={[
          {
            key: "source",
            label: "Manba",
            options: sourceRows.filter((r) => r.source).map((r) => ({ value: r.source!, label: r.source! })),
          },
        ]}
        settings={{
          pageKey: "crm",
          title: "CRM lidlar",
          sorts: SORTS,
          defaultSort: "new",
          noColumns: true,
        }}
      />

      {capped && (
        <p className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-[13px] text-amber-800">
          Faqat dastlabki {CAP} ta lid ko&apos;rsatilmoqda (jami {total} ta). Qidiruv yoki filtrni toraytiring.
        </p>
      )}

      <LeadsKanban
        canWrite={canWrite}
        canOrder={canOrder}
        filtered={filtered}
        stages={stages.map((s) => ({
          key: s.stageKey,
          label: s.label,
          isTerminal: s.isTerminal,
          requiresReason: s.requiresReason,
          reasons: s.reasons.map((r) => r.reasonLabel),
        }))}
        leads={leads.map((c) => ({
          id: c.id,
          name: c.name,
          phone: c.phone,
          note: c.notes,
          source: c.clientProfile?.source ?? null,
          stage: c.clientProfile?.stage ?? stages[0]?.stageKey ?? "new",
          createdAtLabel: formatDate(c.createdAt),
        }))}
      />
    </div>
  );
}
