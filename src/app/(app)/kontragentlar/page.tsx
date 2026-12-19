import { counterpartyIdsByPhone } from "@/lib/phone-search";
import { parsePageSize } from "@/lib/page-size";
import { prisma } from "@/lib/prisma";
import { getSession, hasPermission } from "@/lib/auth";
import { clientScope, isClientScoped } from "@/lib/client-scope";
import PageHeader from "@/components/page-header";
import EmptyState from "@/components/empty-state";
import { formatMoney, formatDate, formatPhone } from "@/lib/utils";
import { counterpartyTypeLabel } from "@/lib/labels";
import AddCounterpartyButton from "./add-counterparty-button";
import ListToolbar from "@/components/list-toolbar";
import Pagination from "@/components/pagination";
import ClickableRow from "@/components/clickable-row";
import Link from "next/link";
import { Users } from "lucide-react";
import { clientDebts, formatDebt, hasDebt } from "@/lib/debts";
import { partyHref } from "./[id]/party-sections";
import type { CounterpartyType, Prisma } from "@prisma/client";

export const dynamic = "force-dynamic";

export default async function CounterpartiesPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    type?: string;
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
  const canWrite = hasPermission(session, "counterparties.write");
  const pageSize = parsePageSize(sp.size, [20, 50, 100], 20);
  const pageNum = Math.max(1, Number(sp.page) || 1);
  function hrefWith(patch: Record<string, string | undefined>) {
    const params = new URLSearchParams();
    const merged: Record<string, string | undefined> = { ...sp, ...patch };
    for (const [k, v] of Object.entries(merged)) if (v) params.set(k, v);
    const qs = params.toString();
    return qs ? `/kontragentlar?${qs}` : "/kontragentlar";
  }

  const archivedView = sp.holat === "arxiv";
  const phoneIds = sp.q ? await counterpartyIdsByPhone(sp.q) : [];
  const where: Prisma.CounterpartyWhereInput = {
    // Sotuvchi/menejer: mijozlar faqat o'zinikilari (boshqa turlar o'zgarmaydi)
    ...(isClientScoped(session) ? { AND: [{ OR: [{ type: { not: "CLIENT" } }, clientScope(session)] }] } : {}),
    deletedAt: archivedView ? { not: null } : null,
    ...(sp.type ? { type: sp.type as CounterpartyType } : {}),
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
            { id: { in: phoneIds } },
            { inn: { contains: sp.q, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const orderBy: Prisma.CounterpartyOrderByWithRelationInput =
    sp.sort === "old" ? { createdAt: "asc" }
    : sp.sort === "name" ? { name: "asc" }
    : sp.sort === "name_desc" ? { name: "desc" }
    : sp.sort === "balance" ? { balanceValue: "desc" }
    : sp.sort === "type" ? { type: "asc" }
    : { createdAt: "desc" };

  const [visible, totalCount] = await Promise.all([
    prisma.counterparty.findMany({ where, orderBy, skip: (pageNum - 1) * pageSize, take: pageSize }),
    prisma.counterparty.count({ where }),
  ]);
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  // Mijoz qarzi buyurtmalardan (yagona hisob); ta'minotchi/kreditor - "biz qarzdormiz" qoldig'i
  const debtOf = await clientDebts(prisma, visible.filter((p) => p.type === "CLIENT").map((p) => p.id));
  const filtered = !!(sp.q || sp.type || sp.from || sp.to || sp.holat);

  return (
    <div>
      <PageHeader
        title="Kontragentlar"
        subtitle={`${totalCount} ta - mijozlar, ta'minotchilar, xodimlar, ta'sischilar${archivedView ? " (arxivda)" : ""}`}
        actions={canWrite && visible.length > 0 ? <AddCounterpartyButton /> : undefined}
      />

      <ListToolbar
        settings={{
          pageKey: "kontragentlar",
          title: "Kontragentlar",
          sizes: [20, 50, 100],
          defaultSize: 20,
          sorts: [
            { key: "new", label: "Avval yangilari" },
            { key: "old", label: "Avval eskilari" },
            { key: "name", label: "Nomi (A-Z)" },
            { key: "name_desc", label: "Nomi (Z-A)" },
            { key: "type", label: "Turi bo'yicha" },
            { key: "balance", label: "Bizning qarzimiz ko'pi avval" },
          ],
          defaultSort: "new",
        }}
        popover
        searchPlaceholder="Nomi, telefon yoki INN bo'yicha qidirish…"
        selects={[
          {
            key: "type",
            label: "Turi",
            options: Object.entries(counterpartyTypeLabel).map(([value, label]) => ({ value, label })),
          },
          { key: "holat", label: "Holati", options: [{ value: "arxiv", label: "Arxivdagilar" }] },
        ]}
        dateRange={{ label: "Sana" }}
      />

      <div className="panel overflow-hidden">
        {visible.length === 0 ? (
          filtered ? (
            <EmptyState
              title="Filtr bo'yicha hech narsa topilmadi"
              message="Qidiruv yoki filtrlarni o'zgartirib ko'ring"
              icon={<Users size={22} />}
              action={
                <Link href="/kontragentlar" className="btn-soft">
                  Filtrni tozalash
                </Link>
              }
            />
          ) : (
            <EmptyState
              title="Kontragentlar yo'q"
              message={canWrite ? "Birinchi kontragentni qo'shing" : "Hozircha kontragent qo'shilmagan"}
              icon={<Users size={22} />}
              action={canWrite ? <AddCounterpartyButton /> : undefined}
            />
          )
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]" data-page-table="kontragentlar">
              <thead>
                <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
                  <th className="text-left px-5 py-3">Nomi</th>
                  <th className="text-left px-5 py-3">Turi</th>
                  <th className="text-left px-5 py-3">Telefon</th>
                  <th className="text-right px-5 py-3">Hisob-kitob</th>
                  <th className="text-left px-5 py-3">Sana</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((p) => {
                  const href = partyHref(p.type, p.id);
                  const clientDebt = debtOf.get(p.id)?.byCurrency;
                  return (
                    <ClickableRow key={p.id} href={href} className="border-b border-border last:border-0 hover:bg-panel-2">
                      <td className="px-5 py-3 font-semibold">
                        <Link href={href} className="text-ink hover:text-primary hover:underline">
                          {p.name}
                        </Link>
                        {p.deletedAt && <span className="ml-2 chip bg-slate-100 text-slate-700">Arxivda</span>}
                        {!p.deletedAt && p.status === "inactive" && <span className="ml-2 chip bg-slate-100 text-slate-700">Nofaol</span>}
                      </td>
                      <td className="px-5 py-3">
                        <span className="chip bg-slate-100 text-slate-700 whitespace-nowrap">{counterpartyTypeLabel[p.type]}</span>
                      </td>
                      <td className="px-5 py-3 text-ink-soft whitespace-nowrap">{p.phone ? formatPhone(p.phone) : "-"}</td>
                      <td className="px-5 py-3 text-right font-semibold whitespace-nowrap tabular-nums">
                        {p.type === "CLIENT" ? (
                          hasDebt(clientDebt) ? (
                            <span className="text-danger" title="Mijoz qarzi">
                              Qarzi: {formatDebt(clientDebt)}
                            </span>
                          ) : (
                            <span className="text-ink-soft font-normal">-</span>
                          )
                        ) : ["SUPPLIER", "LENDER", "OTHER"].includes(p.type) && Math.abs(p.balanceValue) > 0.009 ? (
                          <span className="text-warning" title="Bizning qarzimiz">
                            Bizning qarzimiz: {formatMoney(p.balanceValue, p.balanceCurrency)}
                          </span>
                        ) : (
                          <span className="text-ink-soft font-normal">-</span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-ink-soft whitespace-nowrap">{formatDate(p.createdAt)}</td>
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
