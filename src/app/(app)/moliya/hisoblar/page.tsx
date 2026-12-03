import PageHeader from "@/components/page-header";
import { getSession, hasPermission } from "@/lib/auth";
import { formatMoney } from "@/lib/utils";
import FinanceTabs from "@/components/finance/finance-tabs";
import AccountCards, { totalsByCurrency } from "@/components/finance/account-cards";
import AccountsManager from "@/components/finance/accounts-manager";
import { accountActivity, loadManagedAccounts } from "@/lib/finance-stats";

export const dynamic = "force-dynamic";

// Hisoblar (kassalar): guruhlar, valyuta bo'yicha jami, kartada "bu oy"
// o'zgarishi va harakatsizlik belgisi, boshqaruv jadvali
export default async function AccountsPage() {
  const session = await getSession();
  const [accounts, activity] = await Promise.all([loadManagedAccounts(), accountActivity()]);
  const active = accounts.filter((a) => a.isActive);
  const totals = totalsByCurrency(active);
  return (
    <div>
      <PageHeader
        title="Hisoblar"
        subtitle={totals.length ? `Jami: ${totals.map(([c, s]) => formatMoney(s, c)).join(" · ")}` : "Kassa va bank hisoblari"}
      />
      <FinanceTabs />
      <AccountCards accounts={active} monthDelta={activity.monthDelta} lastActivity={activity.lastActivity} />
      <section className="panel p-5">
        <AccountsManager accounts={accounts} canManage={hasPermission(session, "finance.manage")} />
      </section>
    </div>
  );
}
