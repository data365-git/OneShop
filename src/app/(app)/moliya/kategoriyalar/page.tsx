import { prisma } from "@/lib/prisma";
import PageHeader from "@/components/page-header";
import FinanceTabs from "@/components/finance/finance-tabs";
import CategoriesManager from "@/components/finance/categories-manager";

export const dynamic = "force-dynamic";

export default async function CategoriesPage() {
  const [categories, usage, subUsage] = await Promise.all([
    prisma.transactionCategory.findMany({
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: { subcategories: { orderBy: [{ sortOrder: "asc" }, { name: "asc" }] } },
    }),
    prisma.payment.groupBy({ by: ["categoryId"], where: { purgedAt: null }, _count: true }),
    prisma.payment.groupBy({ by: ["subcategoryId"], where: { purgedAt: null }, _count: true }),
  ]);
  const count = new Map(usage.map((u) => [u.categoryId, u._count]));
  const subCount = new Map(subUsage.map((u) => [u.subcategoryId, u._count]));
  return (
    <div>
      <PageHeader title="Kategoriyalar" subtitle="Kirim va chiqim moddalari: asosiy va subkategoriyalar" />
      <FinanceTabs />
      <section className="panel p-5">
        <CategoriesManager
          categories={categories.map((c) => ({
            id: c.id,
            name: c.name,
            type: c.type === "income" ? "income" : "expense",
            color: c.color,
            icon: c.icon,
            isSystem: c.isSystem,
            archived: !!c.archivedAt,
            usage: count.get(c.id) ?? 0,
            subcategories: c.subcategories.map((s) => ({
              id: s.id,
              name: s.name,
              archived: !!s.archivedAt,
              usage: subCount.get(s.id) ?? 0,
            })),
          }))}
        />
      </section>
    </div>
  );
}
