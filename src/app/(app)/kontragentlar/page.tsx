import { prisma } from "@/lib/prisma";
import PageHeader from "@/components/page-header";
import { formatMoney, formatDate, formatPhone } from "@/lib/utils";
import { counterpartyTypeLabel } from "@/lib/labels";
import AddCounterpartyButton from "./add-counterparty-button";
import ListToolbar from "@/components/list-toolbar";
import Pagination from "@/components/pagination";
import ClickableRow from "@/components/clickable-row";
import Link from "next/link";
import SectionTabs from "@/components/section-tabs";
import type { CounterpartyType, Prisma } from "@prisma/client";

export default async function CounterpartiesPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    type?: string;
    from?: string;
    to?: string;
    page?: string;
    sort?: string;
    size?: string;
  }>;
}) {
  const sp = await searchParams;
  const pageSize = [20, 50, 100].includes(Number(sp.size)) ? Number(sp.size) : 20;
  const pageNum = Math.max(1, Number(sp.page) || 1);
  function hrefWith(patch: Record<string, string | undefined>) {
    const params = new URLSearchParams();
    const merged: Record<string, string | undefined> = { ...sp, ...patch };
    for (const [k, v] of Object.entries(merged)) if (v) params.set(k, v);
    const qs = params.toString();
    return qs ? `/kontragentlar?${qs}` : "/kontragentlar";
  }

  const where: Prisma.CounterpartyWhereInput = {
    deletedAt: null,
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
          ],
        }
      : {}),
  };

  const [visible, totalCount] = await Promise.all([
    prisma.counterparty.findMany({
      where,
      orderBy: sp.sort === "old" ? { createdAt: "asc" } : sp.sort === "name" ? { name: "asc" } : { createdAt: "desc" },
      skip: (pageNum - 1) * pageSize,
      take: pageSize,
    }),
    prisma.counterparty.count({ where }),
  ]);
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  return (
    <div>
      <PageHeader
        title="Kontragentlar"
        subtitle="Mijozlar, ta'minotchilar, xodimlar va ta'sischilar"
        actions={<AddCounterpartyButton />}
      />

      <SectionTabs
        tabs={[
          { label: "Oddiy mijozlar", href: "/mijozlar" },
          { label: "Kontragentlar", href: "/kontragentlar" },
        ]}
      />

      <ListToolbar
        settings={{ pageKey: "kontragentlar", title: "Kontragentlar", sizes: [20, 50, 100], defaultSize: 20, sorts: [{ key: "new", label: "Avval yangilari" }, { key: "old", label: "Avval eskilari" }, { key: "name", label: "Nomi (A-Z)" }], defaultSort: "new" }}
        popover
        searchPlaceholder="Ism yoki telefon bo'yicha qidirish..."
        selects={[
          {
            key: "type",
            label: "Turi",
            options: Object.entries(counterpartyTypeLabel).map(
              ([value, label]) => ({ value, label })
            ),
          },
        ]}
        dateRange={{ label: "Sana" }}
      />

      <div className="panel overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]" data-page-table="kontragentlar">
            <thead>
              <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
                <th className="text-left px-5 py-3">Nomi</th>
                <th className="text-left px-5 py-3">Turi</th>
                <th className="text-left px-5 py-3">Telefon</th>
                <th className="text-right px-5 py-3">Balans</th>
                <th className="text-left px-5 py-3">Sana</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((p) => (
                <ClickableRow
                  key={p.id}
                  href={`/kontragentlar/${encodeURIComponent(p.id)}`}
                  className="border-b border-border last:border-0 hover:bg-panel-2"
                >
                  <td className="px-5 py-3 font-semibold">
                    <Link
                      href={`/kontragentlar/${encodeURIComponent(p.id)}`}
                      className="text-primary hover:underline"
                    >
                      {p.name}
                    </Link>
                  </td>
                  <td className="px-5 py-3">
                    <span className="chip bg-slate-100 text-slate-700 whitespace-nowrap">
                      {counterpartyTypeLabel[p.type]}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-ink-soft whitespace-nowrap">{formatPhone(p.phone)}</td>
                  <td className="px-5 py-3 text-right font-semibold whitespace-nowrap">
                    {formatMoney(p.balanceValue, p.balanceCurrency)}
                  </td>
                  <td className="px-5 py-3 text-ink-soft whitespace-nowrap">
                    {formatDate(p.createdAt)}
                  </td>
                </ClickableRow>
              ))}
              {visible.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-ink-soft">
                    Kontragentlar yo'q
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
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
