import Link from "next/link";
import { prisma } from "@/lib/prisma";
import PageHeader from "@/components/page-header";
import EmptyState from "@/components/empty-state";
import { formatMoney, formatNumber } from "@/lib/utils";
import { unitTypeLabel, rollStatusLabel } from "@/lib/labels";
import { Package, AlertTriangle } from "lucide-react";
import ListToolbar from "@/components/list-toolbar";
import Pagination from "@/components/pagination";
import SectionTabs from "@/components/section-tabs";
import type { Prisma } from "@prisma/client";

export const dynamic = "force-dynamic";

export default async function WarehousePage({
  searchParams,
}: {
  searchParams: Promise<{
    filter?: string;
    q?: string;
    categoryId?: string;
    page?: string;
    sort?: string;
    size?: string;
  }>;
}) {
  const sp = await searchParams;
  const isLowStock = sp.filter === "low-stock";
  const pageSize = [20, 50, 100].includes(Number(sp.size)) ? Number(sp.size) : 20;
  const pageNum = Math.max(1, Number(sp.page) || 1);
  function hrefWith(patch: Record<string, string | undefined>) {
    const params = new URLSearchParams();
    const merged: Record<string, string | undefined> = { ...sp, ...patch };
    for (const [k, v] of Object.entries(merged)) if (v) params.set(k, v);
    const qs = params.toString();
    return qs ? `/omborxona?${qs}` : "/omborxona";
  }

  // "Faqat kam qoldiq" filtri jadvalga ham qo'llanadi: chegaradan tushgan
  // partiyasi bor mahsulotlar (ustunlarni solishtirish - SQL bilan)
  const lowIds = isLowStock
    ? (
        await prisma.$queryRaw<{ id: string }[]>`
          SELECT DISTINCT "catalogProductId" AS id FROM "InventoryLot"
          WHERE qty <= "lowStockThreshold" AND "lowStockThreshold" > 0
        `
      ).map((r) => r.id)
    : null;

  const productWhere: Prisma.CatalogProductWhereInput = {
    status: "active",
    ...(lowIds ? { id: { in: lowIds } } : {}),
    ...(sp.categoryId ? { categoryId: sp.categoryId } : {}),
    ...(sp.q
      ? {
          OR: [
            { name: { contains: sp.q, mode: "insensitive" } },
            { sku: { contains: sp.q, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [products, productCount, rolls, lots, categories] = await Promise.all([
    prisma.catalogProduct.findMany({
      where: productWhere,
      orderBy: sp.sort === "name_desc" ? { name: "desc" } : sp.sort === "new" ? { createdAt: "desc" } : { name: "asc" },
      skip: (pageNum - 1) * pageSize,
      take: pageSize,
      include: {
        _count: { select: { lots: true, rolls: true } },
        category: { select: { name: true } },
      },
    }),
    prisma.catalogProduct.count({ where: productWhere }),
    prisma.inventoryRoll.findMany({
      where: { status: { not: "DEPLETED" } },
      orderBy: { createdAt: "desc" },
      take: 30,
      include: { catalogProduct: { select: { name: true, sku: true } } },
    }),
    prisma.inventoryLot.findMany({
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { catalogProduct: { select: { name: true, sku: true } } },
    }),
    prisma.productCategory.findMany({
      orderBy: { sortOrder: "asc" },
      select: { id: true, name: true },
    }),
  ]);

  const lowStock = lots.filter((l) => l.qty <= l.lowStockThreshold && l.lowStockThreshold > 0);
  const visibleLots = isLowStock ? lowStock : lots;
  const visibleProducts = products;
  const totalPages = Math.max(1, Math.ceil(productCount / pageSize));

  return (
    <div>
      <PageHeader
        title="Omborxona"
        subtitle={
          isLowStock
            ? `Faqat kam qoldiqli - ${lowStock.length} ta partiya`
            : "Mahsulotlar, partiyalar va rulonlar"
        }
      />

      <SectionTabs
        tabs={[
          { label: "Mahsulotlar", href: "/omborxona" },
          { label: "Katalog", href: "/katalog" },
        ]}
      />

      <ListToolbar
        settings={{ pageKey: "omborxona", title: "Omborxona", sizes: [20, 50, 100], defaultSize: 20, sorts: [{ key: "name", label: "Nomi (A-Z)" }, { key: "name_desc", label: "Nomi (Z-A)" }, { key: "new", label: "Avval yangilari" }], defaultSort: "name" }}
        searchPlaceholder="Nomi yoki SKU bo'yicha qidirish..."
        selects={[
          {
            key: "categoryId",
            label: "Kategoriya",
            options: categories.map((c) => ({ value: c.id, label: c.name })),
          },
          {
            key: "filter",
            label: "Qoldiq",
            options: [{ value: "low-stock", label: "Faqat kam qoldiq" }],
          },
        ]}
      />

      {lowStock.length > 0 && !isLowStock && (
        <Link href="/omborxona?filter=low-stock" className="alert-strip mb-4 hover:brightness-[0.98]">
          <AlertTriangle size={16} className="shrink-0" />
          <b>Kam qoldiq: {lowStock.length} ta partiya</b>
          <span>- chegaraga yaqinlashgan partiyalarni tekshiring</span>
        </Link>
      )}

      <div className={`grid grid-cols-1 ${rolls.length > 0 ? "lg:grid-cols-2" : ""} gap-4 mb-4 items-start`}>
        {/* Rulonlar bo'lmasa - katta bo'sh karta o'rniga umuman ko'rsatilmaydi */}
        {rolls.length > 0 && (
          <div className="panel p-5">
            <h3 className="font-bold text-[15px] mb-3">Rulonlar ({rolls.length})</h3>
            <ul className="space-y-2">
              {rolls.slice(0, LIST_LIMIT).map((r) => (
                <RollRow key={r.id} r={r} />
              ))}
            </ul>
            {rolls.length > LIST_LIMIT && (
              <details className="mt-2 group">
                <summary className="text-xs font-semibold text-primary cursor-pointer list-none">
                  Yana {rolls.length - LIST_LIMIT} ta rulon
                </summary>
                <ul className="space-y-2 mt-2">
                  {rolls.slice(LIST_LIMIT).map((r) => (
                    <RollRow key={r.id} r={r} />
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}

        <div className="panel p-5">
          <h3 className="font-bold text-[15px] mb-3">
            {isLowStock ? "Kam qoldiqli partiyalar" : "Partiyalar"} ({visibleLots.length})
          </h3>
          {visibleLots.length === 0 ? (
            <p className="text-[13px] text-ink-soft py-2">
              {isLowStock ? "Kam qoldiqli partiyalar yo'q - hammasi yetarli" : "Partiyalar yo'q"}
            </p>
          ) : (
            <>
              <ul className={`grid grid-cols-1 ${rolls.length > 0 ? "" : "md:grid-cols-2"} gap-2`}>
                {visibleLots.slice(0, LIST_LIMIT).map((l) => (
                  <LotRow key={l.id} l={l} />
                ))}
              </ul>
              {visibleLots.length > LIST_LIMIT && (
                <details className="mt-2">
                  <summary className="text-xs font-semibold text-primary cursor-pointer list-none">
                    Yana {visibleLots.length - LIST_LIMIT} ta partiya
                  </summary>
                  <ul className={`grid grid-cols-1 ${rolls.length > 0 ? "" : "md:grid-cols-2"} gap-2 mt-2`}>
                    {visibleLots.slice(LIST_LIMIT).map((l) => (
                      <LotRow key={l.id} l={l} />
                    ))}
                  </ul>
                </details>
              )}
            </>
          )}
        </div>
      </div>

      <div className="panel overflow-hidden">
        <div className="px-5 py-3 border-b border-border">
          <h3 className="font-bold text-[15px]">Katalog mahsulotlari</h3>
        </div>
        {products.length === 0 ? (
          <EmptyState
            title="Katalog bo'sh"
            message="Katalog sahifasidan mahsulotlarni qo'shing"
            icon={<Package size={22} />}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]" data-page-table="omborxona">
              <thead>
                <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
                  <th className="text-left px-5 py-3">Nomi</th>
                  <th className="text-left px-5 py-3">SKU</th>
                  <th className="text-left px-5 py-3">Kategoriya</th>
                  <th className="text-left px-5 py-3">Birligi</th>
                  <th className="text-right px-5 py-3">Narx</th>
                  <th className="text-center px-5 py-3">Partiyalar</th>
                  <th className="text-center px-5 py-3">Rulonlar</th>
                </tr>
              </thead>
              <tbody>
                {visibleProducts.map((p) => (
                  <tr
                    key={p.id}
                    className="border-b border-border last:border-0 hover:bg-panel-2"
                  >
                    <td className="px-5 py-3 font-semibold">{p.name}</td>
                    <td className="px-5 py-3 text-ink-soft whitespace-nowrap">{p.sku}</td>
                    <td className="px-5 py-3 text-ink-soft">
                      {p.category?.name ?? "-"}
                    </td>
                    <td className="px-5 py-3">{unitTypeLabel[p.unitType]}</td>
                    <td className="px-5 py-3 text-right whitespace-nowrap tabular-nums">
                      {formatMoney(p.basePrice ?? 0, p.basePriceCurrency)}
                    </td>
                    <td className="px-5 py-3 text-center">{p._count.lots}</td>
                    <td className="px-5 py-3 text-center">{p._count.rolls}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination
          page={pageNum}
          totalPages={totalPages}
          totalCount={productCount}
          pageSize={pageSize}
          buildHref={(p) => hrefWith({ page: String(p) })}
        />
      </div>
    </div>
  );
}

const LIST_LIMIT = 6;

function RollRow({
  r,
}: {
  r: { totalWidthMm: number; totalLengthMm: number; remainingLengthMm: number; status: keyof typeof rollStatusLabel; catalogProduct: { name: string } };
}) {
  return (
    <li className="flex justify-between items-center gap-3 px-3 py-2.5 rounded-xl border border-border">
      <div className="min-w-0">
        <p className="font-semibold text-[13px] truncate">{r.catalogProduct.name}</p>
        <p className="text-xs text-ink-soft">
          {r.totalWidthMm}×{r.totalLengthMm}mm - qoldiq: {formatNumber(r.remainingLengthMm)}mm
        </p>
      </div>
      <span
        className={`chip shrink-0 ${
          r.status === "AVAILABLE"
            ? "bg-emerald-50 text-emerald-700"
            : r.status === "DEPLETED"
              ? "bg-rose-50 text-rose-700"
              : "bg-amber-50 text-amber-700"
        }`}
      >
        {rollStatusLabel[r.status]}
      </span>
    </li>
  );
}

function LotRow({
  l,
}: {
  l: { qty: number; lowStockThreshold: number; unitType: keyof typeof unitTypeLabel; catalogProduct: { name: string; sku: string } };
}) {
  const low = l.qty <= l.lowStockThreshold && l.lowStockThreshold > 0;
  return (
    <li className="flex justify-between items-center gap-3 px-3 py-2.5 rounded-xl border border-border">
      <div className="min-w-0">
        <p className="font-semibold text-[13px] truncate">{l.catalogProduct.name}</p>
        <p className="text-xs text-ink-soft truncate">SKU: {l.catalogProduct.sku}</p>
      </div>
      <div className="text-right shrink-0">
        <p className={`font-bold text-[13px] whitespace-nowrap tabular-nums ${low ? "text-danger" : ""}`}>
          {formatNumber(l.qty)} {unitTypeLabel[l.unitType]}
        </p>
        {low && <p className="text-[11px] font-semibold text-danger">Kam qoldi</p>}
      </div>
    </li>
  );
}
