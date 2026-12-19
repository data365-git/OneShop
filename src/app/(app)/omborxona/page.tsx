import { parsePageSize } from "@/lib/page-size";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { STOCK_REASON } from "@/lib/stock";
import { getSession, hasPermission } from "@/lib/auth";
import PageHeader from "@/components/page-header";
import EmptyState from "@/components/empty-state";
import ClickableRow from "@/components/clickable-row";
import ListToolbar from "@/components/list-toolbar";
import Pagination from "@/components/pagination";
import SectionTabs from "@/components/section-tabs";
import { AlertTriangle, Package } from "lucide-react";
import { formatDate, formatQty } from "@/lib/utils";
import type { Currency, Prisma, UnitType } from "@prisma/client";
import type { ProductFormProduct } from "../katalog/product-form-modal";
import { loadForecast, daysLeftText, runoutChip, stockLevel, type ForecastRow } from "@/lib/forecast";
import { NewProductButton } from "../katalog/product-manager";
import { ReceiveButton, StockHost, type WriteOffLot } from "./stock-modals";
import ProductRowActions from "./row-actions";
import TopSlow from "./top-slow";
import DraftsBlock from "./drafts-block";
import { categoryAndDescendantIds, flattenCategories } from "@/lib/category-tree";
import { STOCK_CHIP, WAREHOUSE_TABS, hrefWith, qtyText, rollRemaining, rollValueOf, valueText } from "./helpers";

export const dynamic = "force-dynamic";

type SP = {
  q?: string;
  categoryId?: string;
  warehouseId?: string;
  status?: string;
  /** Eski havolalar (bosh sahifa, bildirishnoma): ?stock=low yoki ?filter=low-stock */
  stock?: string;
  filter?: string;
  turi?: string;
  page?: string;
  sort?: string;
  size?: string;
};

function productForm(p: {
  id: string;
  sku: string;
  name: string;
  categoryId: string | null;
  unitType: UnitType;
  baseCost: number | null;
  basePrice: number | null;
  basePriceCurrency: Currency;
  color: string | null;
  lowStockThreshold: number;
  isSellable: boolean;
}): ProductFormProduct {
  return {
    id: p.id,
    sku: p.sku,
    name: p.name,
    categoryId: p.categoryId,
    unitType: p.unitType,
    baseCost: p.baseCost,
    basePrice: p.basePrice,
    basePriceCurrency: p.basePriceCurrency,
    color: p.color,
    lowStockThreshold: p.lowStockThreshold,
    isSellable: p.isSellable,
  };
}

export default async function WarehousePage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const session = await getSession();
  const canWrite = hasPermission(session, "warehouse.write");
  const pageSize = parsePageSize(sp.size, [20, 50, 100], 20);
  const pageNum = Math.max(1, Number(sp.page) || 1);
  const sort = sp.sort ?? "name";
  const legacyLow = sp.stock === "low" || sp.filter === "low-stock";
  const statusRaw = sp.status ?? (legacyLow ? "kam" : "");
  const status = ["kam", "tugagan", "bor"].includes(statusRaw) ? statusRaw : "";

  // Ota kategoriya tanlansa - bolalari mahsulotlari ham kiradi
  const categories = await prisma.productCategory.findMany({ orderBy: { sortOrder: "asc" }, select: { id: true, name: true, parentId: true } });
  const catIds = sp.categoryId ? categoryAndDescendantIds(categories, sp.categoryId) : null;

  const productWhere: Prisma.CatalogProductWhereInput = {
    status: "active",
    ...(catIds ? { categoryId: { in: catIds } } : {}),
    ...(sp.turi ? { isSellable: sp.turi === "sotiladi" } : {}),
    ...(sp.q
      ? {
          OR: [
            { name: { contains: sp.q, mode: "insensitive" } },
            { sku: { contains: sp.q, mode: "insensitive" } },
          ],
        }
      : {}),
  };
  const whId = sp.warehouseId || undefined;

  const [products, warehouses, suppliers, lots, rolls, allProducts, forecast] = await Promise.all([
    prisma.catalogProduct.findMany({
      where: productWhere,
      include: { category: { select: { name: true } } },
    }),
    prisma.warehouse.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, isActive: true } }),
    prisma.counterparty.findMany({
      where: { type: "SUPPLIER", deletedAt: null },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
      take: 500,
    }),
    prisma.inventoryLot.findMany({
      where: { status: "active", ...(whId ? { warehouseId: whId } : {}) },
      select: { id: true, catalogProductId: true, warehouseId: true, qty: true, cost: true, costCurrency: true, invoiceNo: true, createdAt: true },
    }),
    // Rulonlar partiyalardan alohida saqlanadi - qoldiq, daraja va qiymatga ular ham kiradi
    prisma.inventoryRoll.findMany({
      where: { status: { not: "DEPLETED" }, remainingLengthMm: { gt: 0 }, ...(whId ? { warehouseId: whId } : {}) },
      select: {
        catalogProductId: true,
        warehouseId: true,
        totalWidthMm: true,
        totalLengthMm: true,
        remainingLengthMm: true,
        cost: true,
        costCurrency: true,
      },
    }),
    prisma.catalogProduct.findMany({
      where: { status: "active" },
      select: { id: true, name: true, sku: true, unitType: true, baseCost: true, baseCostCurrency: true, lowStockThreshold: true },
      orderBy: { name: "asc" },
    }),
    loadForecast(prisma, { windowDays: 30, warehouseId: whId ?? null }),
  ]);
  const since30 = new Date(new Date().getTime() - 30 * 86400000);
  // Qoralamalar va oxirgi 30 kundagi kirimlar (ko'p kirim bo'layotganlar)
  const [draftRows, inflowGroups] = await Promise.all([
    canWrite ? prisma.stockReceipt.findMany({ where: { status: "DRAFT" }, orderBy: { updatedAt: "desc" }, take: 20 }) : Promise.resolve([]),
    prisma.stockMovement.groupBy({
      by: ["catalogProductId"],
      where: { type: "IN", reason: STOCK_REASON.RECEIPT, createdAt: { gte: since30 }, ...(whId ? { warehouseId: whId } : {}) },
      _sum: { qty: true },
      _count: { _all: true },
      orderBy: { _sum: { qty: "desc" } },
      take: 5,
    }),
  ]);
  const inflowProducts = await prisma.catalogProduct.findMany({
    where: { id: { in: inflowGroups.map((g) => g.catalogProductId) } },
    select: { id: true, name: true, unitType: true },
  });
  const inflow = inflowGroups.flatMap((g) => {
    const p = inflowProducts.find((x) => x.id === g.catalogProductId);
    return p ? [{ id: p.id, name: p.name, unitType: p.unitType, qty: g._sum.qty ?? 0, count: g._count._all }] : [];
  });

  const whName = new Map(warehouses.map((w) => [w.id, w.name]));
  const unitOf = new Map(products.map((p) => [p.id, p.unitType]));

  // Mahsulot bo'yicha qoldiq, ombor(lar), qiymat
  const agg = new Map<
    string,
    {
      lotQty: number;
      rollQty: number;
      rolls: number;
      whs: Set<string>;
      value: Partial<Record<Currency, number>>;
      writeOff: WriteOffLot[];
    }
  >();
  const aggOf = (id: string) => {
    let a = agg.get(id);
    if (!a) {
      a = { lotQty: 0, rollQty: 0, rolls: 0, whs: new Set(), value: {}, writeOff: [] };
      agg.set(id, a);
    }
    return a;
  };
  for (const l of lots) {
    const a = aggOf(l.catalogProductId);
    a.lotQty += l.qty;
    if (l.qty > 0) {
      a.whs.add(l.warehouseId);
      if (l.cost != null) a.value[l.costCurrency] = (a.value[l.costCurrency] ?? 0) + l.qty * l.cost;
      a.writeOff.push({
        id: l.id,
        qty: l.qty,
        label: `${whName.get(l.warehouseId) ?? "?"} - ${formatDate(l.createdAt)}${l.invoiceNo ? ` - ${l.invoiceNo}` : ""}`,
      });
    }
  }
  for (const r of rolls) {
    const unit = unitOf.get(r.catalogProductId);
    if (!unit) continue;
    const a = aggOf(r.catalogProductId);
    a.rolls += 1;
    a.rollQty += rollRemaining(unit, r);
    if (r.warehouseId) a.whs.add(r.warehouseId);
    const v = rollValueOf(r);
    if (v != null && v > 0) a.value[r.costCurrency] = (a.value[r.costCurrency] ?? 0) + v;
  }
  const fcRow = new Map<string, ForecastRow>(forecast.result.rows.map((r) => [r.id, r]));

  const rows = products.map((p) => {
    const a = agg.get(p.id);
    const lotStock = a?.lotQty ?? 0;
    const stock = lotStock + (a?.rollQty ?? 0);
    return {
      p,
      stock,
      lotStock,
      level: stockLevel(stock, p.lowStockThreshold),
      whs: [...(a?.whs ?? [])].map((id) => whName.get(id) ?? "?"),
      value: a?.value ?? {},
      fc: fcRow.get(p.id),
      rolls: a?.rolls ?? 0,
      writeOff: a?.writeOff ?? [],
    };
  });

  // Umumiy ko'rsatkichlar (filtrlardan oldin, faqat q/kategoriya/turi bo'yicha)
  const lowCount = rows.filter((r) => r.level === "low").length;
  const outCount = rows.filter((r) => r.level === "out").length;
  const totalValue: Partial<Record<Currency, number>> = {};
  for (const r of rows) for (const [c, n] of Object.entries(r.value) as [Currency, number][]) totalValue[c] = (totalValue[c] ?? 0) + n;

  let filtered = rows;
  if (status === "kam") filtered = rows.filter((r) => r.level === "low");
  else if (status === "tugagan") filtered = rows.filter((r) => r.level === "out");
  else if (status === "bor") filtered = rows.filter((r) => r.stock > 0);

  const valueNum = (r: (typeof rows)[number]) => Object.values(r.value).reduce((s, n) => s + n, 0);
  const runoutRank = (r: (typeof rows)[number]) => {
    const f = r.fc;
    if (!f || f.status === "skip" || f.status === "idle" || f.status === "no_data" || f.daysLeft === null) return Infinity;
    return f.daysLeft;
  };
  const sorters: Record<string, (a: (typeof rows)[number], b: (typeof rows)[number]) => number> = {
    name: (a, b) => a.p.name.localeCompare(b.p.name, "uz"),
    name_desc: (a, b) => b.p.name.localeCompare(a.p.name, "uz"),
    new: (a, b) => b.p.createdAt.getTime() - a.p.createdAt.getTime(),
    stock_asc: (a, b) => a.stock - b.stock,
    stock_desc: (a, b) => b.stock - a.stock,
    runout: (a, b) => runoutRank(a) - runoutRank(b) || a.stock - b.stock,
    value_desc: (a, b) => valueNum(b) - valueNum(a),
  };
  filtered = [...filtered].sort(sorters[sort] ?? sorters.name);

  const totalCount = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const page = filtered.slice((pageNum - 1) * pageSize, pageNum * pageSize);
  const hasFilters = !!(sp.q || sp.categoryId || sp.warehouseId || status || sp.turi);
  const base = (patch: Record<string, string | undefined>) => hrefWith("/omborxona", sp, { page: undefined, ...patch });

  return (
    <div>
      <PageHeader
        title="Omborxona"
        subtitle={`${rows.length} ta mahsulot${whId ? ` - ${whName.get(whId) ?? ""}` : ""}`}
        actions={
          canWrite ? (
            <>
              <Link href="/katalog/import" className="btn-soft">
                Import (Excel/CSV)
              </Link>
              <NewProductButton variant="soft" />
              <ReceiveButton warehouseId={whId} />
            </>
          ) : undefined
        }
      />

      <SectionTabs tabs={WAREHOUSE_TABS} />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <div className="panel px-4 py-3">
          <p className="text-xs text-ink-soft">Mahsulotlar</p>
          <p className="font-extrabold text-xl tabular-nums">{rows.length}</p>
        </div>
        <Link href={base({ status: "kam" })} className="panel px-4 py-3 hover:border-amber-300">
          <p className="text-xs text-ink-soft">Kam qoldiq</p>
          <p className={`font-extrabold text-xl tabular-nums ${lowCount ? "text-warning" : ""}`}>{lowCount}</p>
        </Link>
        <Link href={base({ status: "tugagan" })} className="panel px-4 py-3 hover:border-rose-300">
          <p className="text-xs text-ink-soft">Tugagan</p>
          <p className={`font-extrabold text-xl tabular-nums ${outCount ? "text-danger" : ""}`}>{outCount}</p>
        </Link>
        <div className="panel px-4 py-3 min-w-0">
          <p className="text-xs text-ink-soft">Ombor qiymati (tannarx)</p>
          <p className="font-extrabold text-lg tabular-nums truncate" title={valueText(totalValue)}>
            {valueText(totalValue)}
          </p>
        </div>
      </div>

      <ListToolbar
        settings={{
          pageKey: "omborxona",
          title: "Omborxona",
          sizes: [20, 50, 100],
          defaultSize: 20,
          sorts: [
            { key: "name", label: "Nomi (A-Z)" },
            { key: "name_desc", label: "Nomi (Z-A)" },
            { key: "stock_asc", label: "Qoldiq: kamdan ko'pga" },
            { key: "stock_desc", label: "Qoldiq: ko'pdan kamga" },
            { key: "runout", label: "Tez tugaydiganlar avval" },
            { key: "value_desc", label: "Qiymati bo'yicha" },
            { key: "new", label: "Avval yangilari" },
          ],
          defaultSort: "name",
        }}
        searchPlaceholder="Nomi yoki SKU bo'yicha qidirish..."
        selects={[
          { key: "categoryId", label: "Kategoriya", options: flattenCategories(categories).map((c) => ({ value: c.id, label: `${"\u00A0\u00A0".repeat(c.depth)}${c.depth ? "- " : ""}${c.name}` })) },
          { key: "warehouseId", label: "Ombor", options: warehouses.map((w) => ({ value: w.id, label: w.isActive ? w.name : `${w.name} (yopiq)` })) },
          {
            key: "status",
            label: "Qoldiq holati",
            options: [
              { value: "kam", label: "Kam qoldiq" },
              { value: "tugagan", label: "Tugagan" },
              { value: "bor", label: "Omborda bor" },
            ],
          },
          {
            key: "turi",
            label: "Turi",
            options: [
              { value: "sotiladi", label: "Sotiladi" },
              { value: "xomashyo", label: "Xomashyo" },
            ],
          },
        ]}
      />

      {lowCount + outCount > 0 && !status && (
        <Link href={base({ status: "kam" })} className="alert-strip mb-4 hover:brightness-[0.98]">
          <AlertTriangle size={16} className="shrink-0" />
          <b>
            {lowCount > 0 ? `${lowCount} ta mahsulotda qoldiq kam` : ""}
            {lowCount > 0 && outCount > 0 ? ", " : ""}
            {outCount > 0 ? `${outCount} tasi tugagan` : ""}
          </b>
          <span>- ro&apos;yxatni ko&apos;rish</span>
        </Link>
      )}

      <DraftsBlock
        drafts={draftRows.map((d) => ({
          id: d.id,
          number: d.number,
          updatedAt: d.updatedAt,
          lines: ((d.payload as { lines?: unknown[] } | null)?.lines ?? []).length,
          supplier: suppliers.find((s) => s.id === d.supplierId)?.name ?? null,
        }))}
      />
      <TopSlow result={forecast.result} inflow={inflow} />

      <div className="panel overflow-hidden">
        <div className="px-5 py-3 border-b border-border flex items-center justify-between gap-2">
          <h3 className="font-bold text-[15px]">Qoldiqlar ({totalCount})</h3>
        </div>
        {page.length === 0 ? (
          hasFilters ? (
            <EmptyState
              title="Filtr bo'yicha hech narsa topilmadi"
              message="Qidiruv yoki filtrlarni o'zgartirib ko'ring"
              icon={<Package size={22} />}
              action={
                <Link href="/omborxona" className="btn-soft">
                  Filtrlarni tozalash
                </Link>
              }
            />
          ) : (
            <EmptyState
              title="Katalog bo'sh"
              message="Birinchi mahsulotni qo'shing, so'ng kirim qiling"
              icon={<Package size={22} />}
              action={canWrite ? <NewProductButton /> : undefined}
            />
          )
        ) : (
          <>
            {/* Telefon: kartochkalar - qoldiq va Kirim bir ekranda */}
            <ul className="md:hidden divide-y divide-border">
              {page.map(({ p, stock, level, rolls, writeOff }) => {
                const product = productForm(p);
                return (
                  <li key={p.id} className="px-4 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <Link href={`/katalog/${p.id}`} className="font-semibold text-[14px] hover:text-primary break-words">
                          {p.name}
                        </Link>
                        <p className="text-xs text-ink-soft mt-0.5 truncate">
                          {p.sku}
                          {p.category?.name ? ` - ${p.category.name}` : ""}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-bold tabular-nums text-[14px]">{qtyText(stock, p.unitType)}</p>
                        {rolls > 0 && <p className="text-[11px] text-ink-soft">shu jumladan {rolls} ta rulon</p>}
                        <span className={`chip mt-1 whitespace-nowrap ${STOCK_CHIP[level].cls}`}>{STOCK_CHIP[level].label}</span>
                      </div>
                    </div>
                    {canWrite && (
                      <div className="mt-2 flex justify-end">
                        <ProductRowActions stock={stock} product={product} writeOff={{ productId: p.id, productName: p.name, unitType: p.unitType, lots: writeOff }} />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-[13px]" data-page-table="omborxona">
                <thead>
                  <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
                    <th className="text-left px-3 py-3">Nomi</th>
                    <th className="text-left px-3 py-3">SKU</th>
                    <th className="text-left px-3 py-3">Kategoriya</th>
                    <th className="text-left px-3 py-3">Ombor</th>
                    <th className="text-right px-3 py-3">Qoldiq</th>
                    <th className="text-right px-3 py-3">Chegara</th>
                    <th className="text-left px-3 py-3">Holat</th>
                    <th className="text-right px-3 py-3">Qiymati</th>
                    <th className="text-left px-3 py-3">Tugash</th>
                    <th className="text-right px-3 py-3 sticky right-0 bg-panel-2" data-noexport>
                      Amal
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {page.map(({ p, stock, lotStock, level, whs, value, fc, rolls, writeOff }) => (
                    <ClickableRow key={p.id} href={`/katalog/${p.id}`} className="group border-b border-border last:border-0 hover:bg-panel-2">
                      <td className="px-3 py-2.5 font-semibold min-w-[160px]">
                        <Link href={`/katalog/${p.id}`} className="inline-block py-1 hover:text-primary">
                          {p.name}
                        </Link>
                      </td>
                      <td className="px-3 py-2.5 text-ink-soft text-xs whitespace-nowrap">{p.sku}</td>
                      <td className="px-3 py-2.5 text-ink-soft whitespace-nowrap">{p.category?.name ?? "-"}</td>
                      <td className="px-3 py-2.5 text-ink-soft whitespace-nowrap">
                        {whs.length === 0 ? "-" : whs.length <= 2 ? whs.join(", ") : `${whs[0]} +${whs.length - 1}`}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap tabular-nums font-semibold">
                        {qtyText(stock, p.unitType)}
                        {rolls > 0 && <span className="block text-[11px] font-normal text-ink-soft">shu jumladan {rolls} ta rulon</span>}
                      </td>
                      <td className="px-3 py-2.5 text-right text-ink-soft tabular-nums">{p.lowStockThreshold > 0 ? p.lowStockThreshold : "-"}</td>
                      <td className="px-3 py-2.5">
                        <span className={`chip whitespace-nowrap ${STOCK_CHIP[level].cls}`}>{STOCK_CHIP[level].label}</span>
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap tabular-nums text-ink-soft">{valueText(value)}</td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        {/* Prognoz faqat partiyalar bo'yicha hisoblanadi: rulonli mahsulotda "tugagan" noto'g'ri bo'lardi */}
                        {fc && fc.status !== "skip" && fc.status !== "idle" && !(rolls > 0 && lotStock <= 0) ? (
                          <span
                            className={`chip ${runoutChip[fc.status]}`}
                            title={
                              fc.runOutDate
                                ? `Taxminiy tugash sanasi: ${formatDate(fc.runOutDate)}. Kuniga ~${formatQty(fc.dailyRate, 2)} ${p.unitType.toLowerCase()}${fc.lowConfidence ? " (ma'lumot kam - taxminiy)" : ""}`
                                : "Oxirgi 30 kunda iste'mol yozilmagan"
                            }
                          >
                            {daysLeftText(fc)}
                            {fc.lowConfidence ? " (taxminiy)" : ""}
                          </span>
                        ) : (
                          <span className="text-ink-soft">-</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap sticky right-0 bg-panel group-hover:bg-panel-2" data-noexport>
                        {canWrite && (
                          <ProductRowActions
                            stock={stock}
                            product={productForm(p)}
                            writeOff={{ productId: p.id, productName: p.name, unitType: p.unitType, lots: writeOff }}
                          />
                        )}
                      </td>
                    </ClickableRow>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        <Pagination
          page={pageNum}
          totalPages={totalPages}
          totalCount={totalCount}
          pageSize={pageSize}
          buildHref={(p) => hrefWith("/omborxona", sp, { page: String(p) })}
        />
      </div>

      {canWrite && (
        <StockHost
          products={allProducts.map((p) => ({ id: p.id, name: p.name, sku: p.sku, unitType: p.unitType, baseCost: p.baseCost, baseCostCurrency: p.baseCostCurrency }))}
          warehouses={warehouses.filter((w) => w.isActive).map((w) => ({ id: w.id, name: w.name }))}
          suppliers={suppliers}
          categories={categories.map((c) => ({ id: c.id, name: c.name }))}
        />
      )}
    </div>
  );
}
