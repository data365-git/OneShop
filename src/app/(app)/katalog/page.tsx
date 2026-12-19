import { parsePageSize } from "@/lib/page-size";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { getSession, hasPermission } from "@/lib/auth";
import PageHeader from "@/components/page-header";
import ProductManager, { NewProductButton } from "./product-manager";
import ListToolbar from "@/components/list-toolbar";
import Pagination from "@/components/pagination";
import SectionTabs from "@/components/section-tabs";
import { stockByProduct } from "@/lib/stock";
import { stockLevel } from "@/lib/forecast";
import { StockHost } from "../omborxona/stock-modals";
import { WAREHOUSE_TABS, hrefWith, rollRemaining } from "../omborxona/helpers";
import { categoryAndDescendantIds, flattenCategories } from "@/lib/category-tree";
import type { Prisma } from "@prisma/client";

export const dynamic = "force-dynamic";

type SP = {
  cat?: string;
  q?: string;
  turi?: string;
  holat?: string;
  qoldiq?: string;
  page?: string;
  sort?: string;
  size?: string;
};

const ORDER: Record<string, Prisma.CatalogProductOrderByWithRelationInput[]> = {
  name: [{ name: "asc" }],
  name_desc: [{ name: "desc" }],
  new: [{ createdAt: "desc" }],
  old: [{ createdAt: "asc" }],
  sku: [{ sku: "asc" }],
  price_desc: [{ basePrice: { sort: "desc", nulls: "last" } }, { name: "asc" }],
  price_asc: [{ basePrice: { sort: "asc", nulls: "last" } }, { name: "asc" }],
  cost_desc: [{ baseCost: { sort: "desc", nulls: "last" } }, { name: "asc" }],
  category: [{ category: { name: "asc" } }, { name: "asc" }],
};

export default async function CatalogPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const session = await getSession();
  const canWrite = hasPermission(session, "warehouse.write");
  const categoryId = sp.cat;
  const pageSize = parsePageSize(sp.size, [20, 50, 100], 20);
  const pageNum = Math.max(1, Number(sp.page) || 1);
  const archived = sp.holat === "arxiv";

  // Ota kategoriya tanlansa - uning bolalari (va nevaralari) mahsulotlari ham chiqadi
  const categories = await prisma.productCategory.findMany({ orderBy: { sortOrder: "asc" } });
  const catIds = categoryId && categoryId !== "all" ? categoryAndDescendantIds(categories, categoryId) : null;

  const productWhere: Prisma.CatalogProductWhereInput = {
    status: archived ? "inactive" : "active",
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

  // "Kam qoldiq" qoldiq yig'indisiga bog'liq - avval mos mahsulot id'lari topiladi
  if (sp.qoldiq === "kam") {
    const [cands, stock] = await Promise.all([
      prisma.catalogProduct.findMany({ where: productWhere, select: { id: true, lowStockThreshold: true } }),
      stockByProduct(prisma),
    ]);
    const ids = cands.filter((c) => stockLevel(stock.get(c.id) ?? 0, c.lowStockThreshold) !== "ok").map((c) => c.id);
    productWhere.id = { in: ids };
  }

  const [warehouses, suppliers, products, matchingCount, productCounts, archivedCount] = await Promise.all([
    prisma.warehouse.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.counterparty.findMany({
      where: { type: "SUPPLIER", deletedAt: null },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
      take: 500,
    }),
    prisma.catalogProduct.findMany({
      where: productWhere,
      orderBy: ORDER[sp.sort ?? "name"] ?? ORDER.name,
      skip: (pageNum - 1) * pageSize,
      take: pageSize,
      include: { category: true, prices: { include: { priceType: { select: { key: true, name: true } } } } },
    }),
    prisma.catalogProduct.count({ where: productWhere }),
    prisma.catalogProduct.groupBy({
      by: ["categoryId"],
      where: { status: archived ? "inactive" : "active" },
      _count: true,
    }),
    prisma.catalogProduct.count({ where: { status: "inactive" } }),
  ]);
  const stock = await stockByProduct(prisma, products.map((p) => p.id));
  // Rulonlar partiyalardan alohida: qoldiqqa ularning qolgan yuzasi ham qo'shiladi (Omborxona bilan bir xil)
  const pageRolls = products.length
    ? await prisma.inventoryRoll.findMany({
        where: { catalogProductId: { in: products.map((p) => p.id) }, status: { not: "DEPLETED" }, remainingLengthMm: { gt: 0 } },
        select: { catalogProductId: true, totalWidthMm: true, totalLengthMm: true, remainingLengthMm: true, cost: true },
      })
    : [];
  const unitOf = new Map(products.map((p) => [p.id, p.unitType]));
  for (const r of pageRolls) {
    const unit = unitOf.get(r.catalogProductId);
    if (unit) stock.set(r.catalogProductId, (stock.get(r.catalogProductId) ?? 0) + rollRemaining(unit, r));
  }
  const allProducts = canWrite
    ? await prisma.catalogProduct.findMany({
        where: { status: "active" },
        select: { id: true, name: true, sku: true, unitType: true, baseCost: true, baseCostCurrency: true },
        orderBy: { name: "asc" },
      })
    : [];

  const countMap = Object.fromEntries(productCounts.map((c) => [c.categoryId ?? "none", c._count]));
  const totalCount = productCounts.reduce((s, c) => s + c._count, 0);
  // Ota kategoriya soni - o'zi + barcha avlodlari mahsulotlari
  const navCats = flattenCategories(categories).map((c) => ({
    id: c.id,
    name: c.name,
    depth: c.depth,
    count: categoryAndDescendantIds(categories, c.id).reduce((s, id) => s + (countMap[id] ?? 0), 0),
  }));
  const activeCategory = categories.find((c) => c.id === categoryId);
  const totalPages = Math.max(1, Math.ceil(matchingCount / pageSize));
  const hasFilters = !!(sp.q || sp.turi || sp.qoldiq || (categoryId && categoryId !== "all"));
  const catHref = (id: string) => hrefWith("/katalog", { ...sp, page: undefined }, { cat: id === "all" ? undefined : id });

  return (
    <div>
      <PageHeader
        title={archived ? "Katalog - arxiv" : "Katalog"}
        subtitle={
          activeCategory
            ? `${activeCategory.name} - ${matchingCount} ta mahsulot`
            : `${totalCount} ta mahsulot - ${categories.length} ta kategoriya${archived ? " (arxivda)" : archivedCount ? ` - ${archivedCount} ta arxivda` : ""}`
        }
        actions={
          canWrite ? (
            <>
              <Link href="/katalog/import" className="btn-soft">
                Import (Excel/CSV)
              </Link>
              <NewProductButton />
            </>
          ) : undefined
        }
      />

      <SectionTabs tabs={WAREHOUSE_TABS} />

      <div className="grid grid-cols-1 lg:grid-cols-[220px_minmax(0,1fr)] gap-4">
        {/* Kategoriyalar - chapda ixcham ro'yxat (telefonda gorizontal) */}
        <nav className="panel p-2 flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible self-start">
          {[{ id: "all", name: "Barchasi", count: totalCount, depth: 0 }, ...navCats].map((c) => {
            const active = c.id === "all" ? !categoryId || categoryId === "all" : categoryId === c.id;
            return (
              <Link
                key={c.id}
                href={catHref(c.id)}
                className={`shrink-0 flex items-center justify-between gap-3 px-3 py-2 rounded-xl text-[13px] font-semibold whitespace-nowrap transition-colors ${
                  active ? "bg-blue-50 text-blue-700" : "text-ink-soft hover:bg-panel-2 hover:text-ink"
                }`}
              >
                <span className={`lg:truncate ${c.depth === 1 ? "lg:ml-3" : c.depth >= 2 ? "lg:ml-6" : ""}`}>
                  {c.depth > 0 && <span className="text-ink-soft font-normal">- </span>}
                  {c.name}
                </span>
                <span className="text-xs font-bold tabular-nums">{c.count}</span>
              </Link>
            );
          })}
        </nav>

        {/* Mahsulotlar jadvali - o'ngda */}
        <div className="min-w-0">
          <ListToolbar
            settings={{
              pageKey: "katalog",
              title: "Katalog",
              sizes: [20, 50, 100],
              defaultSize: 20,
              sorts: [
                { key: "name", label: "Nomi (A-Z)" },
                { key: "name_desc", label: "Nomi (Z-A)" },
                { key: "sku", label: "SKU bo'yicha" },
                { key: "category", label: "Kategoriya bo'yicha" },
                { key: "price_desc", label: "Narx: qimmatdan arzonga" },
                { key: "price_asc", label: "Narx: arzondan qimmatga" },
                { key: "cost_desc", label: "Tannarx: yuqoridan pastga" },
                { key: "new", label: "Avval yangilari" },
                { key: "old", label: "Avval eskilari" },
              ],
              defaultSort: "name",
            }}
            searchPlaceholder="Nomi yoki SKU bo'yicha qidirish..."
            selects={[
              {
                key: "turi",
                label: "Turi",
                options: [
                  { value: "sotiladi", label: "Sotiladi" },
                  { value: "xomashyo", label: "Xomashyo" },
                ],
              },
              {
                key: "holat",
                label: "Holati",
                options: [
                  { value: "", label: "Faol" },
                  { value: "arxiv", label: `Arxivlanganlar${archivedCount ? ` (${archivedCount})` : ""}` },
                ],
              },
              { key: "qoldiq", label: "Qoldiq", options: [{ value: "kam", label: "Kam qoldiq / tugagan" }] },
            ]}
          />
          <ProductManager
            products={products.map((p) => {
              const s = stock.get(p.id) ?? 0;
              return {
                id: p.id,
                sku: p.sku,
                name: p.name,
                categoryId: p.categoryId,
                categoryName: p.category?.name ?? null,
                unitType: p.unitType,
                baseCost: p.baseCost,
                baseCostCurrency: p.baseCostCurrency,
                basePrice: p.basePrice,
                basePriceCurrency: p.basePriceCurrency,
                priceLines: p.prices.map((r) => ({ key: r.priceType.key, name: r.priceType.name, price: r.price, currency: r.currency as string })),
                color: p.color,
                lowStockThreshold: p.lowStockThreshold,
                isSellable: p.isSellable,
                archived: p.status !== "active",
                stock: s,
                level: stockLevel(s, p.lowStockThreshold),
              };
            })}
            matchingCount={matchingCount}
            canWrite={canWrite}
            hasFilters={hasFilters || archived}
            activeCategoryName={activeCategory?.name}
          />
          <Pagination
            page={pageNum}
            totalPages={totalPages}
            totalCount={matchingCount}
            pageSize={pageSize}
            buildHref={(p) => hrefWith("/katalog", sp, { page: String(p) })}
          />
        </div>
      </div>

      {canWrite && (
        <StockHost
          products={allProducts}
          warehouses={warehouses}
          suppliers={suppliers}
          categories={categories.map((c) => ({ id: c.id, name: c.name }))}
        />
      )}
    </div>
  );
}
