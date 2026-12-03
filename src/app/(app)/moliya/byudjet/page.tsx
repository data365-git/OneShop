import { getSession, hasPermission } from "@/lib/auth";
import PageHeader from "@/components/page-header";
import FinanceTabs from "@/components/finance/finance-tabs";
import BudgetEditor from "@/components/finance/budget-editor";
import { budgetForYear, budgetView, listBudgets } from "@/lib/budget";
import { loadFinanceOptions } from "@/lib/finance-options";
import { tashkentToday } from "@/lib/finance-core";

export const dynamic = "force-dynamic";

// Byudjet (smeta): yil bo'yicha versiyalar, moddalar reja va haqiqat bilan
export default async function BudgetPage({ searchParams }: { searchParams: Promise<{ year?: string; id?: string }> }) {
  const sp = await searchParams;
  const session = await getSession();
  const thisYear = Number(tashkentToday().slice(0, 4));
  const year = Number(sp.year) >= 2000 && Number(sp.year) <= 2100 ? Number(sp.year) : thisYear;
  const [budgets, id, options] = await Promise.all([listBudgets(year), budgetForYear(year, sp.id), loadFinanceOptions()]);
  const budget = id ? await budgetView(id) : null;
  return (
    <div>
      <PageHeader title="Byudjet" subtitle="Yillik smeta: moddalar bo'yicha reja va haqiqat" />
      <FinanceTabs />
      <BudgetEditor
        key={budget?.id ?? `none-${year}`}
        year={year}
        budgets={budgets}
        budget={budget}
        categories={options.categories}
        canWrite={!!session && hasPermission(session, "finance.write")}
        canManage={!!session && hasPermission(session, "finance.manage")}
      />
    </div>
  );
}
