import Link from "next/link";
import { prisma } from "@/lib/prisma";
import PageHeader from "@/components/page-header";
import EmptyState from "@/components/empty-state";
import { formatMoney, formatDate, formatPhone } from "@/lib/utils";
import { customerKindLabel } from "@/lib/labels";
import { Users, Plus, Phone } from "lucide-react";
import AddClientButton from "./add-client-button";
import ListToolbar from "@/components/list-toolbar";
import Pagination from "@/components/pagination";
import ClickableRow from "@/components/clickable-row";
import SectionTabs from "@/components/section-tabs";
import type { Prisma } from "@prisma/client";

export const dynamic = "force-dynamic";

export default async function ClientsPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    kind?: string;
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
    return qs ? `/mijozlar?${qs}` : "/mijozlar";
  }

  const where: Prisma.CounterpartyWhereInput = {
    type: "CLIENT",
    deletedAt: null,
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
          ],
        }
      : {}),
  };

  const [visible, totalCount] = await Promise.all([
    prisma.counterparty.findMany({
      where,
      orderBy: sp.sort === "old" ? { createdAt: "asc" } : sp.sort === "name" ? { name: "asc" } : { createdAt: "desc" },
      include: {
        clientProfile: true,
        _count: { select: { ordersAsClient: true } },
      },
      skip: (pageNum - 1) * pageSize,
      take: pageSize,
    }),
    prisma.counterparty.count({ where }),
  ]);
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  // Qarz buyurtmalardan hisoblanadi (kelishilgan - to'langan), bosh sahifa
  // va Qarzdorliklar bilan bir xil. counterparty.balanceValue yangilanmaydi.
  const debtOrders = await prisma.order.findMany({
    where: { clientId: { in: visible.map((c) => c.id) }, status: { not: "CANCELLED" } },
    select: { clientId: true, agreedAmount: true, paidAmount: true, orderCurrency: true },
  });
  const debtOf = new Map<string, { amount: number; currency: string }>();
  for (const o of debtOrders) {
    const d = (o.agreedAmount ?? 0) - o.paidAmount;
    if (!o.clientId || d <= 0) continue;
    const cur = debtOf.get(o.clientId) ?? { amount: 0, currency: o.orderCurrency };
    cur.amount += d;
    debtOf.set(o.clientId, cur);
  }

  return (
    <div>
      <PageHeader
        title="Mijozlar"
        subtitle={`${totalCount} ta mijoz`}
        actions={<AddClientButton />}
      />

      <SectionTabs
        tabs={[
          { label: "Oddiy mijozlar", href: "/mijozlar" },
          { label: "Kontragentlar", href: "/kontragentlar" },
        ]}
      />

      <ListToolbar
        settings={{ pageKey: "mijozlar", title: "Mijozlar", sizes: [20, 50, 100], defaultSize: 20, sorts: [{ key: "new", label: "Avval yangilari" }, { key: "old", label: "Avval eskilari" }, { key: "name", label: "Nomi (A-Z)" }], defaultSort: "new" }}
        popover
        searchPlaceholder="Ism yoki telefon bo'yicha qidirish..."
        selects={[
          {
            key: "kind",
            label: "Turi",
            options: [
              { value: "RETAIL", label: "Chakana" },
              { value: "RESELLER", label: "Qayta sotuvchi" },
            ],
          },
        ]}
        dateRange={{ label: "Qo'shilgan sana" }}
      />

      <div className="panel overflow-hidden">
        {visible.length === 0 ? (
          <EmptyState
            title="Mijozlar yo'q"
            message="Yangi mijoz qo'shish uchun yuqoridagi tugmani bosing"
            icon={<Users size={22} />}
            action={<AddClientButton />}
          />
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
                  <th className="text-left px-5 py-3">Qo'shildi</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((c) => (
                  <ClickableRow
                    key={c.id}
                    href={`/mijozlar/${encodeURIComponent(c.id)}`}
                    className="border-b border-border last:border-0 hover:bg-panel-2"
                  >
                    <td className="px-5 py-3">
                      <Link
                        href={`/mijozlar/${encodeURIComponent(c.id)}`}
                        className="font-semibold text-primary hover:underline"
                      >
                        {c.name}
                      </Link>
                    </td>
                    <td className="px-5 py-3 text-ink-soft whitespace-nowrap">
                      {c.phone ? (
                        <a
                          href={`tel:${c.phone}`}
                          className="inline-flex items-center gap-1 hover:text-primary"
                        >
                          <Phone size={12} /> {formatPhone(c.phone)}
                        </a>
                      ) : (
                        "-"
                      )}
                    </td>
                    <td className="px-5 py-3">
                      {c.clientProfile ? (
                        <span
                          className={`chip ${
                            c.clientProfile.customerKind === "RESELLER"
                              ? "bg-blue-50 text-blue-700"
                              : "bg-slate-100 text-slate-700"
                          } whitespace-nowrap`}
                        >
                          {customerKindLabel[c.clientProfile.customerKind]}
                        </span>
                      ) : (
                        "-"
                      )}
                    </td>
                    <td className="px-5 py-3 text-center">
                      {c._count.ordersAsClient}
                    </td>
                    <td className="px-5 py-3 text-right font-semibold whitespace-nowrap">
{debtOf.get(c.id) ? (
                        <span className="text-danger">{formatMoney(debtOf.get(c.id)!.amount, debtOf.get(c.id)!.currency)}</span>
                      ) : (
                        <span className="text-ink-soft font-normal">-</span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-ink-soft whitespace-nowrap">
                      {formatDate(c.createdAt)}
                    </td>
                  </ClickableRow>
                ))}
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
