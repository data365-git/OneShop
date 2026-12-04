import { prisma } from "@/lib/prisma";
import PageHeader from "@/components/page-header";
import Link from "next/link";
import { formatDate, formatPhone } from "@/lib/utils";
import { Target } from "lucide-react";

export default async function CrmPage() {
  const [stages, clients] = await Promise.all([
    prisma.crmStageConfig.findMany({
      where: { funnel: "LEAD" },
      orderBy: { order: "asc" },
    }),
    prisma.counterparty.findMany({
      where: {
        type: "CLIENT",
        deletedAt: null,
        clientProfile: { funnel: "LEAD" },
      },
      include: { clientProfile: true },
      take: 200,
    }),
  ]);

  const byStage = new Map<string, typeof clients>();
  for (const s of stages) byStage.set(s.stageKey, []);
  for (const c of clients) {
    const k = c.clientProfile?.stage ?? "new";
    if (!byStage.has(k)) byStage.set(k, []);
    byStage.get(k)!.push(c);
  }

  return (
    <div>
      <PageHeader
        title="CRM - Lead voronka"
        subtitle="Mijozlarning bosqichma-bosqich holati"
      />

      {stages.length === 0 ? (
        <div className="panel p-10 text-center">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-slate-100 grid place-items-center text-ink-soft mb-4">
            <Target size={24} />
          </div>
          <h3 className="font-semibold">CRM bosqichlari sozlanmagan</h3>
          <p className="text-sm text-ink-soft mt-1">
            Sozlamalar sahifasidan yoki seed skriptidan bosqichlarni yarating
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto pb-4">
          {/* Ustunlar sig'sa - teng to'ladi, sig'masa - yonga suriladi */}
          <div className="flex gap-3 items-start">
            {stages.map((s, i) => {
              const list = byStage.get(s.stageKey) ?? [];
              return (
                <div
                  key={s.id}
                  className="flex-1 basis-0 min-w-[240px] max-w-[360px] rounded-2xl bg-panel border border-border overflow-hidden"
                >
                  <div className={`border-l-[3px] ${stripeFor(s.stageKey, i, stages.length)} border-b border-b-border px-4 py-3 flex items-center justify-between gap-2`}>
                    <span className="font-bold text-[13px] truncate">{s.label}</span>
                    <span className="chip bg-slate-100 text-slate-700 tabular-nums shrink-0">{list.length}</span>
                  </div>
                  <div className="space-y-2 p-3 bg-panel-2 max-h-[65vh] overflow-y-auto">
                    {list.slice(0, 50).map((c) => (
                      <Link
                        key={c.id}
                        href={`/mijozlar/${encodeURIComponent(c.id)}`}
                        className="block p-3 rounded-xl bg-panel border border-border hover:border-blue-300 transition-colors"
                      >
                        <p className="font-semibold text-[13px] truncate">{c.name}</p>
                        {c.phone && <p className="text-xs text-ink-soft">{formatPhone(c.phone)}</p>}
                        <p className="text-xs text-ink-soft mt-1">{formatDate(c.createdAt)}</p>
                      </Link>
                    ))}
                    {list.length === 0 && (
                      <p className="text-xs text-ink-soft text-center py-3">Bo&apos;sh</p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// Bosqich rangi faqat chapdagi 3px chiziqda, ruxsat etilgan ranglardan:
// rad etilgan - qizil, yutilgan - yashil, birinchisi - kulrang, qolganlari -
// ko'k/sariq navbatma-navbat
function stripeFor(key: string, i: number, total: number): string {
  const k = key.toLowerCase();
  if (/(lost|rad|cancel|bekor|yutqaz)/.test(k)) return "border-l-rose-500";
  if (/(won|yutil|success|yakun|done|mijoz)/.test(k) || i === total - 1) return "border-l-emerald-500";
  if (i === 0) return "border-l-slate-400";
  return i % 2 ? "border-l-blue-500" : "border-l-amber-500";
}
