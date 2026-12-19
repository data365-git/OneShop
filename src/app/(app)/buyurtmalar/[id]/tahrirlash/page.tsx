import { notFound, redirect } from "next/navigation";
import PageHeader from "@/components/page-header";
import { prisma } from "@/lib/prisma";
import { getSession, hasPermission } from "@/lib/auth";
import { hasOpenConsumption } from "@/lib/stock";
import { EFFECTIVE_PAYMENT_WHERE } from "@/lib/finance-core";
import { sellerScope } from "@/app/api/orders/helpers";
import NewOrderForm from "../../yangi/form";
import { loadOrderFormData } from "../../yangi/load-data";

export const dynamic = "force-dynamic";

export default async function EditOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getSession();
  if (!session || !hasPermission(session, "orders.write")) redirect(`/buyurtmalar/${id}`);

  const order = await prisma.order.findFirst({
    where: { id, ...sellerScope(session) },
    include: { items: true, additionalItems: true },
  });
  if (!order) notFound();
  if (order.status === "CANCELLED") redirect(`/buyurtmalar/${id}`);

  const [data, consumed, payCount] = await Promise.all([
    loadOrderFormData(session.id, [order.clientId], session),
    Promise.all([
      prisma.$transaction((tx) => hasOpenConsumption(tx, id, "SALE")),
      prisma.$transaction((tx) => hasOpenConsumption(tx, id, "BOM")),
    ]).then(([a, b]) => a || b),
    prisma.payment.count({ where: { orderId: id, ...EFFECTIVE_PAYMENT_WHERE } }),
  ]);

  const flatDiscount = order.discountPercent <= 0;
  return (
    <div>
      <PageHeader
        title={`Buyurtmani tahrirlash: ${order.orderNumber}`}
        subtitle="Mijoz, mahsulotlar, chegirma va izohni o'zgartiring"
        back={`/buyurtmalar/${id}`}
      />
      <NewOrderForm
        {...data}
        edit={{
          orderId: order.id,
          orderNumber: order.orderNumber,
          clientId: order.clientId ?? "",
          sellerId: order.sellerEmployeeId ?? "",
          type: order.type,
          priority: order.priority,
          currency: order.orderCurrency === "USD" ? "USD" : "UZS",
          exchangeRate: order.exchangeRateSnapshot ?? data.defaultExchangeRate,
          taxText: order.taxRate > 0 ? String(Number(order.taxRate.toFixed(4))) : "",
          discountMode: flatDiscount ? "AMOUNT" : "PERCENT",
          discountText: flatDiscount
            ? order.discountAmount > 0
              ? String(order.discountAmount)
              : ""
            : String(order.discountPercent),
          note: order.note ?? "",
          lines: order.items.map((it) => ({
            catalogProductId: it.catalogProductId,
            productName: it.productNameSnapshot,
            quantity: it.quantity,
            unitPrice: it.unitPrice,
            recipeId: it.recipeId ?? undefined,
          })),
          extras: order.additionalItems.map((a) => ({
            id: a.id,
            expenseType: a.name,
            amountText: String(a.totalPrice),
            paidBy: a.paidBy === "COMPANY" ? ("COMPANY" as const) : ("CLIENT" as const),
            paidToName: a.paidToName ?? "",
            booked: !!a.expensePaymentId,
          })),
          stockLocked: consumed,
          hasPayments: payCount > 0,
          paidAmount: order.paidAmount,
          overpaidAmount: order.overpaidAmount,
          canRefund: hasPermission(session, "finance.write"),
        }}
      />
    </div>
  );
}
