import { parsePageSize } from "@/lib/page-size";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { getSession, hasPermission } from "@/lib/auth";
import PageHeader from "@/components/page-header";
import ClickableRow from "@/components/clickable-row";
import EmptyState from "@/components/empty-state";
import ListToolbar from "@/components/list-toolbar";
import Pagination from "@/components/pagination";
import SectionTabs from "@/components/section-tabs";
import { formatDate, formatQty } from "@/lib/utils";
import { Building2, ArrowRightLeft } from "lucide-react";
import type { Currency, Prisma } from "@prisma/client";
import TransferButton, { DeleteTransferButton, type StockRow } from "./transfer-button";
import { NewWarehouseButton } from "./warehouse-buttons";
import { WAREHOUSE_TABS, hrefWith, transferStatusChip, transferStatusLabel, valueText } from "../omborxona/helpers";

export const dynamic = "force-dynamic";

type SP = { q?: string; fromId?: string; toId?: string; status?: string; page?: string; sort?: string; size?: string };

export default async function BranchesPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const session = await getSession();
  const canWrite = hasPermission(session, "warehouse.write");
  const pageSize = parsePageSize(sp.size, [20, 50, 100], 20);
  const pageNum = Math.max(1, Number(sp.page) || 1);

  const where: Prisma.StockTransferWhereInput = {
    ...(sp.q ? { transferNumber: { contains: sp.q, mode: "insensitive" } } : {}),
    ...(sp.fromId ? { fromWarehouseId: sp.fromId } : {}),
    ...(sp.toId ? { toWarehouseId: sp.toId } : {}),
    ...(sp.status ? { status: sp.status as "PENDING" } : {}),
  };

  const [warehouses, lots, transfers, transferCount, transferTotal] = await Promise.all([
    prisma.warehouse.findMany({ orderBy: [{ isActive: "desc" }, { name: "asc" }] }),
    prisma.inventoryLot.findMany({
      where: { status: "active", qty: { gt: 0 } },
      select: {
        warehouseId: true,
        catalogProductId: true,
        qty: true,
        cost: true,
        costCurrency: true,
        catalogProduct: { select: { name: true, sku: true, unitType: true, status: true } },
      },
    }),
    prisma.stockTransfer.findMany({
      where,
      orderBy: { createdAt: sp.sort === "old" ? "asc" : "desc" },
      skip: (pageNum - 1) * pageSize,
      take: pageSize,
      include: {
        fromWarehouse: { select: { id: true, name: true } },
        toWarehouse: { select: { id: true, name: true } },
        createdBy: { select: { name: true } },
        items: { include: { catalogProduct: { select: { id: true, name: true } } } },
      },
    }),
    prisma.stockTransfer.count({ where }),
    prisma.stockTransfer.count(),
  ]);

  const perWh = new Map<string, { products: Set<string>; lots: number; value: Partial<Record<Currency, number>> }>();
  const stockMap = new Map<string, StockRow>();
  for (const l of lots) {
    const w = perWh.get(l.warehouseId) ?? { products: new Set<string>(), lots: 0, value: {} };
    w.products.add(l.catalogProductId);
    w.lots += 1;
    if (l.cost != null) w.value[l.costCurrency] = (w.value[l.costCurrency] ?? 0) + l.qty * l.cost;
    perWh.set(l.warehouseId, w);
    if (l.catalogProduct.status !== "active") continue;
    const k = `${l.warehouseId}:${l.catalogProductId}`;
    const cur = stockMap.get(k);
    if (cur) cur.qty += l.qty;
    else
      stockMap.set(k, {
        warehouseId: l.warehouseId,
        productId: l.catalogProductId,
        productName: l.catalogProduct.name,
        sku: l.catalogProduct.sku,
        unitType: l.catalogProduct.unitType,
        qty: l.qty,
      });
  }

  const active = warehouses.filter((w) => w.isActive);
  const hasFilters = !!(sp.q || sp.fromId || sp.toId || sp.status);
  const whOptions = warehouses.map((w) => ({ value: w.id, label: w.name }));

  return (
    <div>
      <PageHeader
        title="Filiallar / Omborlar"
        subtitle={`${active.length} ta faol filial - ${transferTotal} ta o'tkazma`}
        actions={
          canWrite ? (
            <>
              <TransferButton warehouses={active} stock={[...stockMap.values()]} />
              <NewWarehouseButton />
            </>
          ) : undefined
        }
      />

      <SectionTabs tabs={WAREHOUSE_TABS} />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 mb-6">
        {warehouses.map((w) => {
          const a = perWh.get(w.id);
          return (
            <Link key={w.id} href={`/filiallar/${w.id}`} className={`panel p-5 block hover:border-blue-300 ${w.isActive ? "" : "opacity-70"}`}>
              <div className="flex items-start justify-between mb-3 gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-8 h-8 shrink-0 rounded-xl bg-blue-50 text-blue-600 grid place-items-center">
                    <Building2 size={16} aria-hidden />
                  </div>
                  <div className="min-w-0">
                    <p className="font-bold text-[15px] truncate">{w.name}</p>
                    {w.address && <p className="text-xs text-ink-soft truncate">{w.address}</p>}
                  </div>
                </div>
                {!w.isActive && <span className="chip bg-slate-100 text-slate-700 border border-slate-200">Yopiq</span>}
              </div>
              <div className="grid grid-cols-2 gap-2 text-[13px]">
                <div className="px-3 py-2 rounded-xl border border-border">
                  <p className="text-xs text-ink-soft">Mahsulot turi</p>
                  <p className="font-bold text-[15px] tabular-nums">{a?.products.size ?? 0}</p>
                </div>
                <div className="px-3 py-2 rounded-xl border border-border">
                  <p className="text-xs text-ink-soft">Partiyalar</p>
                  <p className="font-bold text-[15px] tabular-nums">{a?.lots ?? 0}</p>
                </div>
              </div>
              <p className="text-xs text-ink-soft mt-2 truncate">Qiymati: {valueText(a?.value ?? {})}</p>
            </Link>
          );
        })}
        {warehouses.length === 0 && (
          <div className="panel col-span-full">
            <EmptyState title="Hali ombor yo'q" message="Birinchi omborni yarating" icon={<Building2 size={22} />} action={canWrite ? <NewWarehouseButton /> : undefined} />
          </div>
        )}
      </div>

      <ListToolbar
        settings={{
          pageKey: "filiallar",
          title: "O'tkazmalar",
          sizes: [20, 50, 100],
          defaultSize: 20,
          sorts: [
            { key: "new", label: "Avval yangilari" },
            { key: "old", label: "Avval eskilari" },
          ],
          defaultSort: "new",
        }}
        searchPlaceholder="O'tkazma raqami bo'yicha..."
        selects={[
          { key: "fromId", label: "Qayerdan", options: whOptions },
          { key: "toId", label: "Qayerga", options: whOptions },
          {
            key: "status",
            label: "Holat",
            options: Object.entries(transferStatusLabel).map(([value, label]) => ({ value, label })),
          },
        ]}
      />

      <div className="panel overflow-hidden">
        <div className="p-4 border-b border-border flex items-center gap-2">
          <ArrowRightLeft size={16} className="text-primary" />
          <h3 className="font-bold text-[15px]">Ichki o&apos;tkazmalar jurnali ({transferCount})</h3>
        </div>
        {transfers.length === 0 ? (
          hasFilters ? (
            <EmptyState
              title="Filtr bo'yicha hech narsa topilmadi"
              icon={<ArrowRightLeft size={22} />}
              action={
                <Link href="/filiallar" className="btn-soft">
                  Filtrlarni tozalash
                </Link>
              }
            />
          ) : (
            <p className="p-8 text-center text-ink-soft text-sm">
              {active.length < 2
                ? "O'tkazmalar yo'q - ombor/filiallar orasida o'tkazma uchun kamida 2 ta ombor kerak"
                : "O'tkazmalar yo'q - yuqoridagi \"Yangi o'tkazma\" tugmasi orqali yarating"}
            </p>
          )
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]" data-page-table="filiallar">
              <thead>
                <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
                  <th className="text-left px-5 py-3">№</th>
                  <th className="text-left px-5 py-3">Sana</th>
                  <th className="text-left px-5 py-3">Qayerdan</th>
                  <th className="text-left px-5 py-3">Qayerga</th>
                  <th className="text-left px-5 py-3">Mahsulotlar</th>
                  <th className="text-left px-5 py-3">Kim</th>
                  <th className="text-left px-5 py-3">Holat</th>
                  <th className="px-3 py-3" data-noexport />
                </tr>
              </thead>
              <tbody>
                {transfers.map((t) => (
                  <ClickableRow key={t.id} href={`/filiallar/${t.id}`} className="border-b border-border last:border-0 hover:bg-panel-2">
                    <td className="px-5 py-3 font-semibold text-primary whitespace-nowrap">{t.transferNumber}</td>
                    <td className="px-5 py-3 text-ink-soft whitespace-nowrap">{formatDate(t.createdAt)}</td>
                    <td className="px-5 py-3">
                      <Link href={`/filiallar/${t.fromWarehouse.id}`} className="hover:text-primary">
                        {t.fromWarehouse.name}
                      </Link>
                    </td>
                    <td className="px-5 py-3">
                      <Link href={`/filiallar/${t.toWarehouse.id}`} className="hover:text-primary">
                        {t.toWarehouse.name}
                      </Link>
                    </td>
                    <td className="px-5 py-3">
                      {t.items.length === 0 ? (
                        <span className="text-ink-soft">-</span>
                      ) : (
                        <>
                          {t.items.slice(0, 2).map((it, i) => (
                            <span key={it.id}>
                              {i > 0 && ", "}
                              <Link href={`/katalog/${it.catalogProduct.id}`} className="hover:text-primary">
                                {it.catalogProduct.name}
                              </Link>
                              <span className="text-ink-soft"> x{formatQty(it.quantity)}</span>
                            </span>
                          ))}
                          {t.items.length > 2 && <span className="text-ink-soft"> +{t.items.length - 2} ta</span>}
                        </>
                      )}
                    </td>
                    <td className="px-5 py-3 text-ink-soft whitespace-nowrap">{t.createdBy?.name ?? "-"}</td>
                    <td className="px-5 py-3">
                      <span className={`chip ${transferStatusChip[t.status]}`}>{transferStatusLabel[t.status]}</span>
                    </td>
                    <td className="px-3 py-3 text-right" data-noexport>
                      {canWrite && t.items.length === 0 && t.status !== "COMPLETED" && <DeleteTransferButton id={t.id} number={t.transferNumber} />}
                    </td>
                  </ClickableRow>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination
          page={pageNum}
          totalPages={Math.max(1, Math.ceil(transferCount / pageSize))}
          totalCount={transferCount}
          pageSize={pageSize}
          buildHref={(p) => hrefWith("/filiallar", sp as Record<string, string | undefined>, { page: String(p) })}
        />
      </div>
    </div>
  );
}
