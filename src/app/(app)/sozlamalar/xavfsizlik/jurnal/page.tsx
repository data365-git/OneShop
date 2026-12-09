import { redirect } from "next/navigation";
import PageHeader from "@/components/page-header";
import { getSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { canManageSecurity } from "@/lib/security/route-helpers";
import SecurityJournal from "@/components/security/security-journal";
import SecurityTabs from "../tabs";

export const dynamic = "force-dynamic";

export default async function SecurityJournalPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!canManageSecurity(session)) redirect("/sozlamalar");
  const staff = await prisma.user.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } });
  return (
    <div className="max-w-[1100px]">
      <PageHeader back="/sozlamalar" title="Xavfsizlik" subtitle="Kirishlar va xavfsizlik jurnali" />
      <SecurityTabs />
      <SecurityJournal staff={staff} />
    </div>
  );
}
