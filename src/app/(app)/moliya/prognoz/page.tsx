import { getSession, hasPermission } from "@/lib/auth";
import Tip from "@/components/tip";
import PageHeader from "@/components/page-header";
import ForecastView from "@/components/finance/forecast-view";
import { forecast } from "@/lib/budget";
import { loadFinanceOptions } from "@/lib/finance-options";
import { tashkentToday } from "@/lib/finance-core";

export const dynamic = "force-dynamic";

// Moliyaviy prognoz: kassa qoldig'idan yil oxirigacha pul oqimi
export default async function ForecastPage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string; budget?: string; currency?: string }>;
}) {
  const sp = await searchParams;
  const session = await getSession();
  const thisYear = Number(tashkentToday().slice(0, 4));
  const year = Number(sp.year) >= 2000 && Number(sp.year) <= 2100 ? Number(sp.year) : thisYear;
  const [data, options] = await Promise.all([forecast(year, { budgetId: sp.budget, currency: sp.currency }), loadFinanceOptions()]);
  return (
    <div>
      <PageHeader title="Moliyaviy prognoz" titleTip={<Tip k="prognoz" />} subtitle="O'tgan oylar - haqiqat, keyingilari - kutilayotgani" />
      <ForecastView
        key={`${data.year}-${data.budget?.id ?? "none"}-${data.currency}`}
        data={data}
        categories={options.categories}
        options={options}
        canWrite={!!session && hasPermission(session, "finance.write")}
      />
    </div>
  );
}
