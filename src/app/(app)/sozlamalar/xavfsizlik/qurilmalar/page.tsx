import { redirect } from "next/navigation";
import PageHeader from "@/components/page-header";
import { getSession } from "@/lib/auth";
import { canManageSecurity } from "@/lib/security/route-helpers";
import DevicesCard from "@/components/security/devices-card";
import SecurityTabs from "../tabs";

export const dynamic = "force-dynamic";

export default async function SecurityDevicesPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!canManageSecurity(session)) redirect("/sozlamalar");
  return (
    <div className="max-w-[1000px]">
      <PageHeader back="/sozlamalar" title="Xavfsizlik" subtitle="Xodimlar qurilmalari" />
      <SecurityTabs />
      <DevicesCard />
    </div>
  );
}
