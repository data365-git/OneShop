import { withClientScope } from "@/lib/client-scope";
import { prisma } from "@/lib/prisma";
import PageHeader from "@/components/page-header";
import PosClient from "./client";
import { getSession, hasPermission } from "@/lib/auth";
import { stockByProduct as loadStock } from "@/lib/stock";
import { latestUsdRate } from "@/lib/finance";
import { clientDebts, hasDebt } from "@/lib/debts";

export const dynamic = "force-dynamic";

export default async function PosPage() {
  const session = await getSession();
  const canWrite = !!session && hasPermission(session, "pos.write");
  const usdRate = await latestUsdRate("UZS");
  const [products, stockMap, walkIn, clients, accounts, categories, recentOrders, debtMap, openOrders] = await Promise.all([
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
        minPrice: true,
        minPriceCurrency: true,
        prices: { select: { price: true, currency: true, priceType: { select: { key: true, name: true } } } },
      },
      take: 5000,
    }),
    // Faqat faol partiyalar (arxivlangan/tugagan partiya qoldiqqa kirmaydi)
    loadStock(prisma).then((m) => Object.fromEntries(m)),
    prisma.counterparty.findFirst({
      where: { name: "Walk-in mijoz", type: "CLIENT" },
    }),
    prisma.counterparty.findMany({
      where: withClientScope({ type: "CLIENT", deletedAt: null }, session, { withWalkIn: true }),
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
    // Qarzdorlar paneli (bo'sh kassada): qarz buyurtmalardan - yagona hisob
    clientDebts(prisma),
    // Ochiq (yakunlanmagan, bekor qilinmagan) buyurtmalar
    prisma.order.findMany({
      where: { type: { not: "POS" }, status: { notIn: ["YAKUNLANDI", "CANCELLED", "DELIVERED"] } },
      orderBy: { createdAt: "desc" },
      take: 6,
      select: {
        id: true,
        orderNumber: true,
        status: true,
        agreedAmount: true,
        paidAmount: true,
        orderCurrency: true,
        clientNameSnapshot: true,
        client: { select: { name: true } },
      },
    }),
  ]);
  const debtorIds = [...debtMap.values()].filter((d) => hasDebt(d.byCurrency)).map((d) => d.clientId);
  const debtorNames = debtorIds.length
    ? await prisma.counterparty.findMany({ where: { id: { in: debtorIds }, deletedAt: null }, select: { id: true, name: true } })
    : [];
  const nameOf = new Map(debtorNames.map((c) => [c.id, c.name]));
  const debtors = debtorIds
    .filter((id) => nameOf.has(id))
    .map((id) => ({ id, name: nameOf.get(id)!, debt: debtMap.get(id)!.byCurrency as Record<string, number>, orders: debtMap.get(id)!.orders }))
    .sort((a, b) => (b.debt.UZS ?? 0) - (a.debt.UZS ?? 0) || (b.debt.USD ?? 0) - (a.debt.USD ?? 0))
    .slice(0, 6);

  return (
    <div>
      <PageHeader title="Kassa (POS)" subtitle="Do'kondan tez sotuv" />
      <PosClient
        canWrite={canWrite}
        usdRate={usdRate}
        products={products.map(({ prices, ...p }) => ({
          ...p,
          priceLines: prices.map((r) => ({ key: r.priceType.key, name: r.priceType.name, price: r.price, currency: r.currency as string })),
          stockQty: (stockMap as Record<string, number>)[p.id] ?? 0,
        }))}
        categories={categories}
        walkInId={walkIn?.id ?? null}
        clients={clients}
        accounts={accounts.map((a) => ({ id: a.id, name: a.name, currency: a.currency, type: a.type }))}
        debtors={debtors}
        debtorCount={debtorIds.length}
        openOrders={openOrders.map((o) => ({
          id: o.id,
          orderNumber: o.orderNumber,
          clientName: o.client?.name ?? o.clientNameSnapshot ?? "-",
          remaining: Math.max(0, (o.agreedAmount ?? 0) - o.paidAmount),
          currency: o.orderCurrency,
          status: o.status,
        }))}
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
