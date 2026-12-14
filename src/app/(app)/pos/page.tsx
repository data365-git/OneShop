import { prisma } from "@/lib/prisma";
import PageHeader from "@/components/page-header";
import PosClient from "./client";
import { getSession, hasPermission } from "@/lib/auth";
import { stockByProduct as loadStock } from "@/lib/stock";
import { latestUsdRate } from "@/lib/finance";

export const dynamic = "force-dynamic";

export default async function PosPage() {
  const session = await getSession();
  const canWrite = !!session && hasPermission(session, "pos.write");
  const usdRate = await latestUsdRate("UZS");
  const [products, stockMap, walkIn, clients, accounts, categories, recentOrders] = await Promise.all([
    prisma.catalogProduct.findMany({
      // Faqat sotiladigan mahsulotlar — xomashyo kassada ko'rinmaydi
      where: { status: "active", isSellable: true },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        sku: true,
        basePrice: true,
        basePriceCurrency: true,
        unitType: true,
        categoryId: true,
      },
      take: 5000,
    }),
    // Faqat faol partiyalar (arxivlangan/tugagan partiya qoldiqqa kirmaydi)
    loadStock(prisma).then((m) => Object.fromEntries(m)),
    prisma.counterparty.findFirst({
      where: { name: "Walk-in mijoz", type: "CLIENT" },
    }),
    prisma.counterparty.findMany({
      where: { type: "CLIENT", deletedAt: null },
      orderBy: { createdAt: "desc" },
      select: { id: true, name: true, phone: true },
      take: 200,
    }),
    // Kassa narxlari so'mda: faqat so'mlik hisoblar (naqd va bank/karta).
    // Dollar mahsulot narxi kurs bilan so'mga o'giriladi.
    prisma.account.findMany({
      where: { isActive: true, currency: "UZS" },
      orderBy: [{ type: "asc" }, { name: "asc" }],
    }),
    prisma.productCategory.findMany({
      orderBy: { sortOrder: "asc" },
      select: { id: true, name: true },
    }),
    prisma.order.findMany({
      where: { type: "POS", status: "YAKUNLANDI" },
      orderBy: { createdAt: "desc" },
      take: 5,
      include: {
        client: { select: { name: true } },
        items: {
          select: {
            catalogProductId: true,
            productNameSnapshot: true,
            quantity: true,
            unitPrice: true,
          },
        },
      },
    }),
  ]);

  return (
    <div>
      <PageHeader title="Kassa (POS)" subtitle="Do'kondan tez sotuv" />
      <PosClient
        canWrite={canWrite}
        usdRate={usdRate}
        products={products.map((p) => ({ ...p, stockQty: (stockMap as Record<string, number>)[p.id] ?? 0 }))}
        categories={categories}
        walkInId={walkIn?.id ?? null}
        clients={clients}
        accounts={accounts.map((a) => ({ id: a.id, name: a.name, currency: a.currency, type: a.type }))}
        recentOrders={recentOrders.map((o) => ({
          id: o.id,
          orderNumber: o.orderNumber,
          clientName: o.client?.name ?? o.clientNameSnapshot ?? "Walk-in",
          amount: o.agreedAmount ?? 0,
          currency: o.orderCurrency,
          createdAt: o.createdAt.toISOString(),
          items: o.items.map((it) => ({
            catalogProductId: it.catalogProductId,
            productName: it.productNameSnapshot,
            quantity: it.quantity,
            unitPrice: it.unitPrice,
          })),
        }))}
      />
    </div>
  );
}
