import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getSession, hasPermission } from "@/lib/auth";
import PageHeader from "@/components/page-header";
import { BreadcrumbLabel } from "@/components/breadcrumbs";
import ClickableRow from "@/components/clickable-row";
import EmptyState from "@/components/empty-state";
import ListToolbar from "@/components/list-toolbar";
import { formatDate, formatDateTime, formatNumber } from "@/lib/utils";
import { unitTypeLabel } from "@/lib/labels";
import { Package } from "lucide-react";
import type { Currency } from "@prisma/client";
import TransferButton, { type StockRow } from "../transfer-button";
import { EditWarehouseButton } from "../warehouse-buttons";
import { ReceiveButton, StockHost } from "../../omborxona/stock-modals";
import { moveLabel, moveSign, qtyText, transferStatusChip, transferStatusLabel, valueText } from "../../omborxona/helpers";

export const dynamic = "force-dynamic";

const MOVE_CHIP: Record<string, string> = {
  IN: "bg-emerald-50 text-emerald-700 border border-emerald-200",
  OUT: "bg-rose-50 text-rose-700 border border-rose-200",
  WASTE: "bg-rose-50 text-rose-700 border border-rose-200",
  ADJUST: "bg-slate-100 text-slate-700 border border-slate-200",
};

export default async function WarehouseDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ q?: string; sort?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const wh = await prisma.warehouse.findUnique({ where: { id } });
  if (!wh) {
    // Ro'yxatdagi o'tkazma qatori ham shu manzilga olib keladi
    const transfer = await prisma.stockTransfer.findUnique({ where: { id }, select: { id: true } });
    if (!transfer) notFound();
    return <TransferDetail id={id} />;
  }

  const session = await getSession();
  const canWrite = hasPermission(session, "warehouse.write");

  const [lots, movements, transfers, warehouses, suppliers, categories, products] = await Promise.all([
    prisma.inventoryLot.findMany({
      where: { warehouseId: id, status: "active", qty: { gt: 0 } },
      select: {
        catalogProductId: true,
        qty: true,
        cost: true,
        costCurrency: true,
        catalogProduct: { select: { name: true, sku: true, unitType: true, status: true, lowStockThreshold: true } },
      },
    }),
    prisma.stockMovement.findMany({
      where: { warehouseId: id },
      orderBy: { createdAt: "desc" },
      take: 30,
      include: {
        catalogProduct: { select: { id: true, name: true } },
        createdBy: { select: { name: true } },
        order: { select: { id: true, orderNumber: true } },
      },
    }),
    prisma.stockTransfer.findMany({
      where: { OR: [{ fromWarehouseId: id }, { toWarehouseId: id }] },
      orderBy: { createdAt: "desc" },
      take: 15,
      include: {
        fromWarehouse: { select: { id: true, name: true } },
        toWarehouse: { select: { id: true, name: true } },
        _count: { select: { items: true } },
      },
    }),
    prisma.warehouse.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, isActive: true } }),
    prisma.counterparty.findMany({ where: { type: "SUPPLIER", deletedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true }, take: 500 }),
    prisma.productCategory.findMany({ orderBy: { sortOrder: "asc" }, select: { id: true, name: true } }),
    canWrite
      ? prisma.catalogProduct.findMany({
          where: { status: "active" },
          select: { id: true, name: true, sku: true, unitType: true, baseCost: true, baseCostCurrency: true },
          orderBy: { name: "asc" },
        })
      : Promise.resolve([]),
  ]);

  const byProduct = new Map<
    string,
    { id: string; name: string; sku: string; unit: keyof typeof unitTypeLabel; qty: number; lots: number; value: Partial<Record<Currency, number>>; archived: boolean }
  >();
  const total: Partial<Record<Currency, number>> = {};
  for (const l of lots) {
    const r = byProduct.get(l.catalogProductId) ?? {
      id: l.catalogProductId,
      name: l.catalogProduct.name,
      sku: l.catalogProduct.sku,
      unit: l.catalogProduct.unitType,
      qty: 0,
      lots: 0,
      value: {},
      archived: l.catalogProduct.status !== "active",
    };
    r.qty += l.qty;
    r.lots += 1;
    if (l.cost != null) {
      r.value[l.costCurrency] = (r.value[l.costCurrency] ?? 0) + l.qty * l.cost;
      total[l.costCurrency] = (total[l.costCurrency] ?? 0) + l.qty * l.cost;
    }
    byProduct.set(l.catalogProductId, r);
  }
  const q = (sp.q ?? "").trim().toLowerCase();
  const sorters: Record<string, (a: { name: string; qty: number }, b: { name: string; qty: number }) => number> = {
    name: (a, b) => a.name.localeCompare(b.name, "uz"),
    name_desc: (a, b) => b.name.localeCompare(a.name, "uz"),
    qty_desc: (a, b) => b.qty - a.qty,
    qty_asc: (a, b) => a.qty - b.qty,
  };
  const rows = [...byProduct.values()]
    .filter((r) => !q || r.name.toLowerCase().includes(q) || r.sku.toLowerCase().includes(q))
    .sort(sorters[sp.sort ?? "name"] ?? sorters.name);

  const stockRows: StockRow[] = [...byProduct.values()]
    .filter((r) => !r.archived)
    .map((r) => ({ warehouseId: id, productId: r.id, productName: r.name, sku: r.sku, unitType: r.unit, qty: r.qty }));
  const active = warehouses.filter((w) => w.isActive);

  return (
    <div>
      <BreadcrumbLabel label={wh.name} />
      <PageHeader
        back="/filiallar"
        title={wh.name}
        subtitle={`${wh.address ? `${wh.address} - ` : ""}${wh.isActive ? "Faol" : "Yopiq"}`}
        actions={
          canWrite ? (
            <>
              {wh.isActive && <ReceiveButton warehouseId={id} />}
              <TransferButton warehouses={active} stock={stockRows} defaultFromId={wh.isActive ? id : undefined} label="Bu ombordan ko'chirish" className="btn-soft" />
              <EditWarehouseButton warehouse={{ id: wh.id, name: wh.name, address: wh.address, isActive: wh.isActive }} />
            </>
          ) : undefined
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
        <div className="panel px-4 py-3">
          <p className="text-xs text-ink-soft">Mahsulot turi</p>
          <p className="font-extrabold text-2xl tabular-nums">{byProduct.size}</p>
        </div>
        <div className="panel px-4 py-3">
          <p className="text-xs text-ink-soft">Partiyalar</p>
          <p className="font-extrabold text-2xl tabular-nums">{lots.length}</p>
        </div>
        <div className="panel px-4 py-3 min-w-0">
          <p className="text-xs text-ink-soft">Qoldiq qiymati (tannarx)</p>
          <p className="font-extrabold text-xl tabular-nums truncate">{valueText(total)}</p>
        </div>
      </div>

      <ListToolbar
        settings={{
          pageKey: "filial-qoldiq",
          title: `${wh.name} qoldig'i`,
          sorts: [
            { key: "name", label: "Nomi (A-Z)" },
            { key: "name_desc", label: "Nomi (Z-A)" },
            { key: "qty_desc", label: "Qoldiq: ko'pdan kamga" },
            { key: "qty_asc", label: "Qoldiq: kamdan ko'pga" },
          ],
          defaultSort: "name",
        }}
        searchPlaceholder="Mahsulot nomi yoki SKU..."
      />

      <div className="panel overflow-hidden mb-4">
        <div className="px-5 py-3 border-b border-border">
          <h3 className="font-bold text-[15px]">Qoldiq mahsulotlar bo&apos;yicha ({rows.length})</h3>
        </div>
        {rows.length === 0 ? (
          <EmptyState
            title={q ? "Filtr bo'yicha hech narsa topilmadi" : "Bu omborda qoldiq yo'q"}
            message={q ? undefined : "Kirim qiling yoki boshqa ombordan o'tkazing"}
            icon={<Package size={22} />}
            action={
              q ? (
                <Link href={`/filiallar/${id}`} className="btn-soft">
                  Filtrlarni tozalash
                </Link>
              ) : undefined
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]" data-page-table="filial-qoldiq">
              <thead>
                <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
                  <th className="text-left px-5 py-3">Mahsulot</th>
                  <th className="text-left px-5 py-3">SKU</th>
                  <th className="text-right px-5 py-3">Qoldiq</th>
                  <th className="text-right px-5 py-3">Partiyalar</th>
                  <th className="text-right px-5 py-3">Qiymati</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <ClickableRow key={r.id} href={`/katalog/${r.id}`} className="border-b border-border last:border-0 hover:bg-panel-2">
                    <td className="px-5 py-2.5 font-semibold">
                      <Link href={`/katalog/${r.id}`} className="inline-block py-1 hover:text-primary">
                        {r.name}
                      </Link>
                      {r.archived && <span className="chip bg-slate-100 text-slate-700 border border-slate-200 ml-2">Arxiv</span>}
                    </td>
                    <td className="px-5 py-2.5 text-ink-soft text-xs">{r.sku}</td>
                    <td className="px-5 py-2.5 text-right tabular-nums font-semibold whitespace-nowrap">{qtyText(r.qty, r.unit)}</td>
                    <td className="px-5 py-2.5 text-right tabular-nums">{r.lots}</td>
                    <td className="px-5 py-2.5 text-right tabular-nums text-ink-soft whitespace-nowrap">{valueText(r.value)}</td>
                  </ClickableRow>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
        <div className="panel overflow-hidden">
          <div className="px-5 py-3 border-b border-border">
            <h3 className="font-bold text-[15px]">So&apos;nggi harakatlar</h3>
          </div>
          {movements.length === 0 ? (
            <p className="p-6 text-center text-sm text-ink-soft">Hali harakat yo&apos;q</p>
          ) : (
            <ul className="divide-y divide-border">
              {movements.map((m) => (
                <li key={m.id} className="px-5 py-2.5 flex items-center justify-between gap-3 text-[13px]">
                  <div className="min-w-0">
                    <Link href={`/katalog/${m.catalogProduct.id}`} className="font-semibold hover:text-primary truncate block">
                      {m.catalogProduct.name}
                    </Link>
                    <p className="text-xs text-ink-soft truncate">
                      {formatDateTime(m.createdAt)} - {m.reason ?? "-"}
                      {m.order && (
                        <>
                          {" "}
                          <Link href={`/buyurtmalar/${m.order.id}`} className="text-primary font-semibold">
                            {m.order.orderNumber}
                          </Link>
                        </>
                      )}
                      {m.createdBy ? ` - ${m.createdBy.name}` : ""}
                    </p>
                  </div>
                  <span className="shrink-0 flex items-center gap-2">
                    <span className={`chip ${MOVE_CHIP[m.type]}`}>{moveLabel[m.type] ?? m.type}</span>
                    <span className={`tabular-nums font-semibold ${m.type === "IN" ? "text-success" : m.type === "ADJUST" ? "" : "text-danger"}`}>
                      {moveSign(m.type)}
                      {formatNumber(m.qty)}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="panel overflow-hidden">
          <div className="px-5 py-3 border-b border-border">
            <h3 className="font-bold text-[15px]">O&apos;tkazmalar (kirish / chiqish)</h3>
          </div>
          {transfers.length === 0 ? (
            <p className="p-6 text-center text-sm text-ink-soft">Bu ombor bilan o&apos;tkazma bo&apos;lmagan</p>
          ) : (
            <ul className="divide-y divide-border">
              {transfers.map((t) => (
                <li key={t.id} className="px-5 py-2.5 text-[13px]">
                  <Link href={`/filiallar/${t.id}`} className="flex items-center justify-between gap-3 hover:text-primary">
                    <span className="min-w-0">
                      <span className="font-semibold">{t.transferNumber}</span>
                      <span className="block text-xs text-ink-soft truncate">
                        {formatDate(t.createdAt)} - {t.fromWarehouse.name} → {t.toWarehouse.name} - {t._count.items} ta mahsulot
                      </span>
                    </span>
                    <span className="flex items-center gap-2 shrink-0">
                      <span className={`chip ${t.toWarehouseId === id ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-rose-50 text-rose-700 border border-rose-200"}`}>
                        {t.toWarehouseId === id ? "Kirdi" : "Chiqdi"}
                      </span>
                      <span className={`chip ${transferStatusChip[t.status]}`}>{transferStatusLabel[t.status]}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {canWrite && (
        <StockHost
          products={products}
          warehouses={active.map((w) => ({ id: w.id, name: w.name }))}
          suppliers={suppliers}
          categories={categories}
        />
      )}
    </div>
  );
}

async function TransferDetail({ id }: { id: string }) {
  const t = await prisma.stockTransfer.findUnique({
    where: { id },
    include: {
      fromWarehouse: { select: { id: true, name: true } },
      toWarehouse: { select: { id: true, name: true } },
      createdBy: { select: { name: true } },
      items: { include: { catalogProduct: { select: { id: true, name: true, sku: true } } } },
    },
  });
  if (!t) notFound();
  return (
    <div>
      <BreadcrumbLabel label={t.transferNumber} />
      <PageHeader
        back="/filiallar"
        title={`O'tkazma ${t.transferNumber}`}
        subtitle={`${formatDate(t.createdAt)} - ${t.createdBy?.name ?? "-"}`}
        actions={<span className={`chip ${transferStatusChip[t.status]}`}>{transferStatusLabel[t.status]}</span>}
      />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
        <Link href={`/filiallar/${t.fromWarehouse.id}`} className="panel px-4 py-3 hover:border-blue-300">
          <p className="text-xs text-ink-soft">Qayerdan</p>
          <p className="font-bold text-[15px]">{t.fromWarehouse.name}</p>
        </Link>
        <Link href={`/filiallar/${t.toWarehouse.id}`} className="panel px-4 py-3 hover:border-blue-300">
          <p className="text-xs text-ink-soft">Qayerga</p>
          <p className="font-bold text-[15px]">{t.toWarehouse.name}</p>
        </Link>
      </div>
      {t.note && <p className="panel px-4 py-3 mb-4 text-[13px]">{t.note}</p>}
      <div className="panel overflow-hidden">
        <div className="px-5 py-3 border-b border-border">
          <h3 className="font-bold text-[15px]">Mahsulotlar ({t.items.length})</h3>
        </div>
        {t.items.length === 0 ? (
          <p className="p-6 text-center text-sm text-ink-soft">Bu o&apos;tkazma mahsulotsiz yozilgan va hech narsa ko&apos;chirmagan</p>
        ) : (
          <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
                <th className="text-left px-5 py-3">Mahsulot</th>
                <th className="text-left px-5 py-3">SKU</th>
                <th className="text-right px-5 py-3">Miqdor</th>
              </tr>
            </thead>
            <tbody>
              {t.items.map((it) => (
                <ClickableRow key={it.id} href={`/katalog/${it.catalogProduct.id}`} className="border-b border-border last:border-0 hover:bg-panel-2">
                  <td className="px-5 py-2.5 font-semibold">
                    <Link href={`/katalog/${it.catalogProduct.id}`} className="hover:text-primary">
                      {it.catalogProduct.name}
                    </Link>
                  </td>
                  <td className="px-5 py-2.5 text-ink-soft text-xs">{it.catalogProduct.sku}</td>
                  <td className="px-5 py-2.5 text-right tabular-nums font-semibold">{qtyText(it.quantity, it.unitType)}</td>
                </ClickableRow>
              ))}
            </tbody>
          </table>
          </div>
        )}
      </div>
    </div>
  );
}
