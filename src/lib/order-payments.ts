import type { Prisma } from "@prisma/client";
import { EFFECTIVE_PAYMENT_WHERE, directionOf } from "@/lib/finance-core";
import { isRefundDescription } from "@/lib/order-cancel";
import type { AccountNet } from "@/lib/order-overpay";

/** Buyurtma uchun har hisobga kirgan sof summa (kirim - oldingi qaytarishlar), eng oxirgi kirimdan boshlab */
export async function orderAccountNets(tx: Prisma.TransactionClient, orderId: string): Promise<AccountNet[]> {
  const pays = await tx.payment.findMany({
    where: { orderId, ...EFFECTIVE_PAYMENT_WHERE, accountId: { not: null } },
    include: { account: true },
    orderBy: { date: "desc" },
  });
  const nets = new Map<string, AccountNet>();
  for (const p of pays) {
    const dir = directionOf(p.type);
    const refund = dir === "OUT" && isRefundDescription(p.description);
    if (dir !== "IN" && !refund) continue;
    const cur = nets.get(p.accountId!) ?? { accountId: p.accountId!, net: 0, currency: p.account!.currency };
    cur.net += dir === "IN" ? p.amount : -p.amount;
    nets.set(p.accountId!, cur);
  }
  return [...nets.values()];
}
