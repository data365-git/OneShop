import { parsePageSize } from "@/lib/page-size";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { getSession, hasPermission } from "@/lib/auth";
import PageHeader from "@/components/page-header";
import EmptyState from "@/components/empty-state";
import { formatDate, formatPhone } from "@/lib/utils";
import { customerKindLabel } from "@/lib/labels";
import { Users, Phone } from "lucide-react";
import AddClientButton from "./add-client-button";
import ListToolbar from "@/components/list-toolbar";
import Pagination from "@/components/pagination";
import ClickableRow from "@/components/clickable-row";
import SectionTabs from "@/components/section-tabs";
import { clientDebts, debtInUzs, formatDebt, hasDebt, type ClientDebt } from "@/lib/debts";
import { latestUsdRate } from "@/lib/finance";
import { PARTY_TABS } from "./tabs";
import type { Prisma } from "@prisma/client";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function ClientsPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    kind?: string;
    debt?: string;
    holat?: string;
    from?: string;
    to?: string;
    page?: string;
    sort?: string;
    size?: string;
  }>;
}) {
  const sp = await searchParams;
  const session = await getSession();
  const canWrite = hasPermission(session, "counterparties.write") || hasPermission(session, "clients.write");
  const pageSize = parsePageSize(sp.size, [20, 50, 100], 20);
  const pageNum = Math.max(1, Number(sp.page) || 1);
  function hrefWith(patch: Record<string, string | undefined>) {
    const params = new URLSearchParams();
    const merged: Record<string, string | undefined> = { ...sp, ...patch };
    for (const [k, v] of Object.entries(merged)) if (v) params.set(k, v);
    const qs = params.toString();
    return qs ? `/mijozlar?${qs}` : "/mijozlar";
  }

  const archivedView = sp.holat === "arxiv";
  const where: Prisma.CounterpartyWhereInput = {
    type: "CLIENT",
    deletedAt: archivedView ? { not: null } : null,
    ...(sp.kind ? { clientProfile: { is: { customerKind: sp.kind as "RETAIL" | "RESELLER" } } } : {}),
    ...(sp.from || sp.to
      ? {
          createdAt: {
            ...(sp.from ? { gte: new Date(sp.from) } : {}),
            ...(sp.to ? { lte: new Date(`${sp.to}T23:59:59`) } : {}),
          },
        }
      : {}),
    ...(sp.q
      ? {
          OR: [
            { name: { contains: sp.q, mode: "insensitive" } },
            { phone: { contains: sp.q, mode: "insensitive" } },
            { phone2: { contains: sp.q, mode: "insensitive" } },
            { inn: { contains: sp.q, mode: "insensitive" } },
            { address: { contains: sp.q, mode: "insensitive" } },
            { telegram: { contains: sp.q, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const include = { clientProfile: true, _count: { select: { ordersAsClient: true } } } satisfies Prisma.CounterpartyInclude;
  const sort = sp.sort ?? "new";
  const onlyDebtors = sp.debt === "1";
  const byDebt = sort === "debt";

  let visible: Prisma.CounterpartyGetPayload<{ include: typeof include }>[];
  let totalCount: number;
  let debtOf: Map<string, ClientDebt>;

  if (onlyDebtors || byDebt) {
    // Qarz buyurtmalardan hisoblanadi - bazada saralab bo'lmaydi, shuning uchun
    // barcha qarzdorlar hisoblanib, keyin sahifalanadi.
    debtOf = await clientDebts(prisma);
    if (onlyDebtors) where.id = { in: [...debtOf.entries()].filter(([, d]) => hasDebt(d.byCurrency)).map(([cid]) => cid) };
    const rows = await prisma.counterparty.findMany({ where, select: { id: true, name: true } });
    totalCount = rows.length;
    if (byDebt) {
      const rate = await latestUsdRate("UZS");
      const weight = (cid: string) => {
        const d = debtOf.get(cid);
        if (!d) return 0;
        const r = debtInUzs(d.byCurrency, rate);
        return r.uzs + Object.values(r.unconverted).reduce((s, v) => s + (v ?? 0), 0);
      };
      rows.sort((a, b) => weight(b.id) - weight(a.id) || a.name.localeCompare(b.name));
    } else {
      rows.sort((a, b) => a.name.localeCompare(b.name));
    }
    const ids = rows.slice((pageNum - 1) * pageSize, pageNum * pageSize).map((r) => r.id);
    const found = await prisma.counterparty.findMany({ where: { id: { in: ids } }, include });
    visible = ids.map((cid) => found.find((c) => c.id === cid)!).filter(Boolean);
  } else {
    const orderBy: Prisma.CounterpartyOrderByWithRelationInput =
      sort === "old" ? { createdAt: "asc" }
      : sort === "name" ? { name: "asc" }
      : sort === "name_desc" ? { name: "desc" }
      : sort === "orders" ? { ordersAsClient: { _count: "desc" } }
      : { createdAt: "desc" };
    const [rows, count] = await Promise.all([
      prisma.counterparty.findMany({ where, orderBy, include, skip: (pageNum - 1) * pageSize, take: pageSize }),
      prisma.counterparty.count({ where }),
    ]);
    visible = rows;
    totalCount = count;
    debtOf = await clientDebts(prisma, rows.map((c) => c.id));
  }
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const filtered = !!(sp.q || sp.kind || sp.from || sp.to || sp.debt || sp.holat);

  return (
    <div>
      <PageHeader
        title="Mijozlar"
        subtitle={`${totalCount} ta mijoz${archivedView ? " (arxivda)" : ""}`}
        actions={canWrite ? <AddClientButton /> : undefined}
      />

      <SectionTabs tabs={PARTY_TABS} />

      {/* Kundalik savol "kim qarzdor" bir bosishda */}
      <div className="flex items-center gap-1 mb-3 overflow-x-auto" data-print-hide>
        {[
          { label: "Barchasi", active: !sp.debt && !sp.holat, patch: { debt: undefined, holat: undefined } },
          { label: "Qarzdorlar", active: sp.debt === "1" && !sp.holat, patch: { debt: "1", holat: undefined } },
          { label: "Arxiv", active: sp.holat === "arxiv", patch: { debt: undefined, holat: "arxiv" } },
        ].map((t) => (
          <Link
            key={t.label}
            href={hrefWith({ ...t.patch, page: undefined })}
            aria-current={t.active ? "page" : undefined}
            className={cn(
              "px-3 py-2 rounded-lg text-[13px] font-semibold whitespace-nowrap transition-colors",
              t.active ? "bg-inverse text-inverse-ink" : "text-slate-600 hover:text-ink hover:bg-slate-100"
            )}
          >
            {t.label}
          </Link>
        ))}
      </div>

      <ListToolbar
        settings={{
          pageKey: "mijozlar",
          title: "Mijozlar",
          sizes: [20, 50, 100],
          defaultSize: 20,
          sorts: [
            { key: "new", label: "Avval yangilari" },
            { key: "old", label: "Avval eskilari" },
            { key: "name", label: "Nomi (A-Z)" },
            { key: "name_desc", label: "Nomi (Z-A)" },
            { key: "debt", label: "Qarzi ko'pi avval" },
            { key: "orders", label: "Buyurtmasi ko'pi avval" },
          ],
          defaultSort: "new",
        }}
        popover
        searchPlaceholder="Ism, telefon, INN yoki manzil bo'yicha qidirish…"
        selects={[
          {
            key: "kind",
            label: "Turi",
            options: [
              { value: "RETAIL", label: "Chakana" },
              { value: "RESELLER", label: customerKindLabel.RESELLER },
            ],
          },
          { key: "debt", label: "Qarz", options: [{ value: "1", label: "Faqat qarzdorlar" }] },
          { key: "holat", label: "Holati", options: [{ value: "arxiv", label: "Arxivdagilar" }] },
        ]}
        dateRange={{ label: "Qo'shilgan sana" }}
      />

      <div className="panel overflow-hidden">
        {visible.length === 0 ? (
          filtered ? (
            <EmptyState
              title="Filtr bo'yicha hech narsa topilmadi"
              message="Qidiruv yoki filtrlarni o'zgartirib ko'ring"
              icon={<Users size={22} aria-hidden />}
              action={
                <Link href="/mijozlar" className="btn-soft">
                  Filtrni tozalash
                </Link>
              }
            />
          ) : (
            <EmptyState
              title="Mijozlar yo'q"
              message={canWrite ? "Birinchi mijozni qo'shing" : "Hozircha mijoz qo'shilmagan"}
              icon={<Users size={22} />}
              action={canWrite ? <AddClientButton /> : undefined}
            />
          )
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]" data-page-table="mijozlar">
              <thead>
                <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
                  <th className="text-left px-5 py-3">Ismi</th>
                  <th className="text-left px-5 py-3">Telefon</th>
                  <th className="text-left px-5 py-3">Turi</th>
                  <th className="text-center px-5 py-3">Buyurtmalar</th>
                  <th className="text-right px-5 py-3">Qarz</th>
                  <th className="text-left px-5 py-3">Qo&apos;shildi</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((c) => {
                  const debt = debtOf.get(c.id)?.byCurrency;
                  return (
                    <ClickableRow
                      key={c.id}
                      href={`/mijozlar/${encodeURIComponent(c.id)}`}
                      className="border-b border-border last:border-0 hover:bg-panel-2"
                    >
                      <td className="px-5 py-3">
                        <Link href={`/mijozlar/${encodeURIComponent(c.id)}`} className="inline-block py-1.5 font-semibold text-primary hover:underline">
                          {c.name}
                        </Link>
                        {c.deletedAt && <span className="ml-2 chip bg-slate-100 text-slate-600">Arxivda</span>}
                      </td>
                      <td className="px-5 py-3 text-ink-soft whitespace-nowrap">
                        {c.phone ? (
                          <a href={`tel:${c.phone}`} className="inline-flex items-center gap-1 py-1.5 hover:text-primary">
                            <Phone size={12} aria-hidden /> {formatPhone(c.phone)}
                          </a>
                        ) : (
                          "-"
                        )}
                      </td>
                      <td className="px-5 py-3">
                        {c.clientProfile ? (
                          <span
                            className={`chip ${c.clientProfile.customerKind === "RESELLER" ? "bg-blue-50 text-blue-700" : "bg-slate-100 text-slate-700"} whitespace-nowrap`}
                          >
                            {customerKindLabel[c.clientProfile.customerKind]}
                          </span>
                        ) : (
                          "-"
                        )}
                      </td>
                      <td className="px-5 py-3 text-center tabular-nums">{c._count.ordersAsClient}</td>
                      <td className="px-5 py-3 text-right font-semibold whitespace-nowrap tabular-nums">
                        {hasDebt(debt) ? (
                          <span className="text-danger">{formatDebt(debt)}</span>
                        ) : (
                          <span className="text-ink-soft font-normal">-</span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-ink-soft whitespace-nowrap">{formatDate(c.createdAt)}</td>
                    </ClickableRow>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <Pagination
          page={pageNum}
          totalPages={totalPages}
          totalCount={totalCount}
          pageSize={pageSize}
          buildHref={(p) => hrefWith({ page: String(p) })}
        />
      </div>
    </div>
  );
}
