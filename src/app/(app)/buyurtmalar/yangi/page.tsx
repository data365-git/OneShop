import { canSeeClient } from "@/lib/client-scope";
import PageHeader from "@/components/page-header";
import { getSession } from "@/lib/auth";
import NewOrderForm from "./form";
import { loadOrderFormData } from "./load-data";

export const dynamic = "force-dynamic";

export default async function NewOrderPage({
  searchParams,
}: {
  searchParams: Promise<{ clientId?: string; client?: string }>;
}) {
  const raw = await searchParams;
  // Eski havolalar `?client=` bilan kelishi mumkin - ikkalasi ham ishlaydi
  const sp = { clientId: raw.clientId ?? raw.client };
  const session = await getSession();
  // Sotuvchi/menejer faqat o'z mijozini oldindan tanlay oladi (?clientId=...)
  const preClient = sp.clientId && (await canSeeClient(session, sp.clientId)) ? sp.clientId : undefined;
  const data = await loadOrderFormData(session?.id, [preClient], session);

  return (
    <div>
      <PageHeader title="Yangi buyurtma" subtitle="Buyurtmani yaratish" back="/buyurtmalar" />
      <NewOrderForm
        {...data}
        initialClientId={sp.clientId && data.clients.some((c) => c.id === sp.clientId) ? sp.clientId : ""}
      />
    </div>
  );
}
