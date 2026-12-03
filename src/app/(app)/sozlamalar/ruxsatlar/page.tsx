import { redirect } from "next/navigation";
import PageHeader from "@/components/page-header";
import AccessPage from "@/components/access/access-page";
import { getSession, hasPermission } from "@/lib/auth";
import { loadAccessPage } from "@/lib/permissions";
import { isFullAccess } from "@/lib/permissions-core";

export const dynamic = "force-dynamic";

export default async function PermissionsPage() {
  const session = await getSession();
  if (!session || !hasPermission(session, "settings.read")) redirect("/");
  const data = await loadAccessPage();
  return (
    <div>
      <PageHeader title="Ruxsatlar" subtitle="Kim qaysi bo'limni ko'radi va o'zgartiradi" back="/sozlamalar" />
      <AccessPage data={data} canEdit={isFullAccess(session.permissions)} meId={session.id} />
    </div>
  );
}
