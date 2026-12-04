import Link from "next/link";
import { prisma } from "@/lib/prisma";
import PageHeader from "@/components/page-header";
import ProductManager, { NewProductButton } from "./product-manager";
import ListToolbar from "@/components/list-toolbar";
import Pagination from "@/components/pagination";
import SectionTabs from "@/components/section-tabs";

export const dynamic = "force-dynamic";

export default async function CatalogPage({
  searchParams,
}: {
  searchParams: Promise<{
    cat?: string;
    q?: string;
    turi?: string;
    page?: string;
    sort?: string;
    size?: string;
  }>;
}) {
  const sp = await searchParams;
  const categoryId = sp.cat;
  const pageSize = [20, 50, 100].includes(Number(sp.size)) ? Number(sp.size) : 20;
  const pageNum = Math.max(1, Number(sp.page) || 1);
  function hrefWith(patch: Record<string, string | undefined>) {
    const params = new URLSearchParams();
    const merged: Record<string, string | undefined> = { ...sp, ...patch };
    for (const [k, v] of Object.entries(merged)) if (v) params.set(k, v);
    const qs = params.toString();
    return qs ? `/katalog?${qs}` : "/katalog";
  }

  const productWhere = {
    status: "active" as const,
    ...(categoryId && categoryId !== "all" ? { categoryId } : {}),
    ...(sp.turi ? { isSellable: sp.turi === "sotiladi" } : {}),
    ...(sp.q
      ? {
          OR: [
            { name: { contains: sp.q, mode: "insensitive" as const } },
            { sku: { contains: sp.q, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };

  const [categories, products, matchingCount, productCounts] = await Promise.all([
    prisma.productCategory.findMany({ orderBy: { sortOrder: "asc" } }),
    prisma.catalogProduct.findMany({
      where: productWhere,
      orderBy: sp.sort === "name_desc" ? { name: "desc" } : sp.sort === "new" ? { createdAt: "desc" } : { name: "asc" },
      skip: (pageNum - 1) * pageSize,
      take: pageSize,
      include: { category: true },
    }),
    prisma.catalogProduct.count({ where: productWhere }),
    prisma.catalogProduct.groupBy({
      by: ["categoryId"],
      where: { status: "active" },
      _count: true,
    }),
  ]);

  const countMap = Object.fromEntries(
    productCounts.map((c) => [c.categoryId ?? "none", c._count])
  );
  const totalCount = productCounts.reduce((s, c) => s + c._count, 0);
  const activeCategory = categories.find((c) => c.id === categoryId);
  const totalPages = Math.max(1, Math.ceil(matchingCount / pageSize));

  return (
    <div>
      <PageHeader
        title="Katalog"
        subtitle={
          activeCategory
            ? `${activeCategory.name} - ${matchingCount} ta mahsulot`
            : `${totalCount} ta mahsulot · ${categories.length} ta kategoriya`
        }
        actions={<NewProductButton />}
      />

      <SectionTabs
        tabs={[
          { label: "Mahsulotlar", href: "/omborxona" },
          { label: "Katalog", href: "/katalog" },
        ]}
      />

      <div className="grid grid-cols-1 lg:grid-cols-[220px_minmax(0,1fr)] gap-4">
        {/* Kategoriyalar - chapda ixcham ro'yxat (telefonda gorizontal) */}
        <nav className="panel p-2 flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible self-start">
          {[{ id: "all", name: "Barchasi", count: totalCount }, ...categories.map((c) => ({ id: c.id, name: c.name, count: countMap[c.id] ?? 0 }))].map(
            (c) => {
              const active = c.id === "all" ? !categoryId || categoryId === "all" : categoryId === c.id;
              return (
                <Link
                  key={c.id}
                  href={c.id === "all" ? "/katalog" : `/katalog?cat=${c.id}`}
                  className={`shrink-0 flex items-center justify-between gap-3 px-3 py-2 rounded-xl text-[13px] font-semibold whitespace-nowrap transition-colors ${
                    active ? "bg-blue-50 text-blue-700" : "text-ink-soft hover:bg-panel-2 hover:text-ink"
                  }`}
                >
                  <span className="lg:truncate">{c.name}</span>
                  <span className="text-xs font-bold tabular-nums">{c.count}</span>
                </Link>
              );
            }
          )}
        </nav>

        {/* Mahsulotlar jadvali - o'ngda */}
        <div className="min-w-0">
          <ListToolbar
        settings={{ pageKey: "katalog", title: "Katalog", sizes: [20, 50, 100], defaultSize: 20, sorts: [{ key: "name", label: "Nomi (A-Z)" }, { key: "name_desc", label: "Nomi (Z-A)" }, { key: "new", label: "Avval yangilari" }], defaultSort: "name" }}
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
            ]}
          />
          <ProductManager
            products={products.map((p) => ({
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
              color: p.color,
              lowStockThreshold: p.lowStockThreshold,
              isSellable: p.isSellable,
            }))}
            categories={categories.map((c) => ({ id: c.id, name: c.name }))}
            defaultCategoryId={categoryId && categoryId !== "all" ? categoryId : undefined}
            activeCategoryName={activeCategory?.name}
          />
          <Pagination
            page={pageNum}
            totalPages={totalPages}
            totalCount={matchingCount}
            pageSize={pageSize}
            buildHref={(p) => hrefWith({ page: String(p) })}
          />
        </div>
      </div>
    </div>
  );
}
