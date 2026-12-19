import { getSession, hasPermission } from "@/lib/auth";
import AccountCards, { signedMoney, totalsByCurrency } from "@/components/finance/account-cards";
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
    <AccountsManager
      accounts={accounts}
      canManage={hasPermission(session, "finance.manage")}
      canAdjust={hasPermission(session, "finance.adjust")}
      canWrite={hasPermission(session, "finance.write")}
      header={{
        title: "Hisoblar",
        subtitle: totals.length ? `Jami: ${totals.map(([c, s]) => signedMoney(s, c)).join(" · ")}` : "Kassa va bank hisoblari",
      }}
    >
      <AccountCards accounts={active} monthDelta={activity.monthDelta} lastActivity={activity.lastActivity} />
    </AccountsManager>
  );
}
