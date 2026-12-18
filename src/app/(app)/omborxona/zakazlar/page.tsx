import { prisma } from "@/lib/prisma";
import { getSession, hasPermission } from "@/lib/auth";
import PageHeader from "@/components/page-header";
import SectionTabs from "@/components/section-tabs";
import { WAREHOUSE_TABS } from "../helpers";
import OrdersClient from "./orders-client";

export const dynamic = "force-dynamic";

// Ta'minotchiga zakaz: avval zakaz beriladi, tovar kelganda zakaz bo'yicha kirim qilinadi
export default async function PurchaseOrdersPage() {
  const session = await getSession();
  const canWrite = hasPermission(session, "warehouse.write");
  const [products, warehouses, suppliers] = await Promise.all([
    prisma.catalogProduct.findMany({
      where: { status: "active" },
      select: { id: true, name: true, sku: true, unitType: true, baseCost: true, baseCostCurrency: true },
      orderBy: { name: "asc" },
    }),
    prisma.warehouse.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.counterparty.findMany({
      where: { type: "SUPPLIER", deletedAt: null },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
      take: 500,
    }),
  ]);

  return (
    <div>
      <PageHeader title="Ta'minotchiga zakaz" subtitle="Avval zakaz beriladi, tovar kelganda kirim qilinadi" />
      <SectionTabs tabs={WAREHOUSE_TABS} />
      <OrdersClient canWrite={canWrite} products={products} warehouses={warehouses} suppliers={suppliers} />
    </div>
  );
}
