import { redirect } from "next/navigation";
import PageHeader from "@/components/page-header";
import { getSession } from "@/lib/auth";
import { canManageSecurity } from "@/lib/security/route-helpers";
import { settingsView } from "@/lib/security/service";
import SecuritySettings from "@/components/security/security-settings";
import SecurityTabs from "./tabs";

export const dynamic = "force-dynamic";

// Sozlamalar > Xavfsizlik: kimdan Telegram kodi so'ralishini FAQAT shu sahifa hal qiladi
export default async function SecurityPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!canManageSecurity(session)) redirect("/sozlamalar");
  // settingsView() GeoIP bazasini ham yuklashni boshlaydi
  const view = await settingsView();
  return (
    <div className="max-w-[1000px]">
      <PageHeader back="/sozlamalar" title="Xavfsizlik" subtitle="Ikki bosqichli kirish, qurilmalar va kirishlar jurnali" />
      <SecurityTabs />
      <SecuritySettings initial={JSON.parse(JSON.stringify(view))} />
    </div>
  );
}
