import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getSession, hasPermission } from "@/lib/auth";
import PageHeader from "@/components/page-header";
import ImportClient from "./client";

export const dynamic = "force-dynamic";

export default async function CatalogImportPage() {
  const session = await getSession();
  if (!hasPermission(session, "warehouse.write")) redirect("/katalog");
  const warehouses = await prisma.warehouse.findMany({
    where: { isActive: true },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
  return (
    <div>
      <PageHeader
        title="Katalog va qoldiq importi"
        subtitle="Excel yoki CSV fayldan mahsulot, narx va boshlang'ich qoldiqlarni bir martada yuklash"
        back="/katalog"
      />
      <ImportClient warehouses={warehouses} canEditPrices={hasPermission(session, "catalog.price_edit")} />
    </div>
  );
}
