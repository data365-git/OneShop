import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { canTransition, stockEffect } from "@/lib/state-machine";
import { orderStatusLabel } from "@/lib/labels";
import { sellerScope } from "../../helpers";
import { applyPaymentChange } from "@/lib/finance";
import { txTypeFor, EFFECTIVE_PAYMENT_WHERE, directionOf } from "@/lib/finance-core";
import { consumeForOrder, restoreForOrder, shortageText } from "@/lib/stock";
import {
  computeRecipeRequirements,
  consumeMaterialsForOrder,
  restoreMaterialsForOrder,
  type LowStockHit,
} from "@/lib/production";
import { notifyGroup, escape } from "@/lib/telegram";
import { orderStatusChanged } from "@/lib/bot/notify";

function itemsSummary(items: { productNameSnapshot: string; quantity: number }[]): string {
  if (items.length === 0) return "-";
  return items
    .map((it) => `${it.quantity}× ${it.productNameSnapshot}`)
    .join(", ");
}

const REFUND_PREFIX = "Bekor qilindi - qaytarildi";

const Body = z.object({
  to: z.enum([
    "YANGI_SOROV",
    "MASLAHAT_BERILDI",
    "NARX_KELISHILDI",
    "BUYURTMA_OLINDI",
    "YETKAZILMOQDA",
    "YAKUNLANDI",
    "PROPOSAL",
    "NEW",
    "PROCESSING",
    "READY",
    "DELIVERED",
    "CANCELLED",
  ]),
  reason: z.string().optional(),
});

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireApiPermission("orders.write");
    const { id } = await params;
    const { to, reason } = Body.parse(await req.json());

    const order = await prisma.order.findFirst({
      where: { id, ...sellerScope(session) },
      include: { items: true },
    });
    if (!order) return jsonErr("Buyurtma topilmadi", 404);

    if (!canTransition(order.type, order.status, to)) {
      return jsonErr(
        `"${orderStatusLabel[order.status]}" holatidan "${orderStatusLabel[to]}" holatiga o'tishga ruxsat yo'q`,
        422,
        "INVALID_TRANSITION"
      );
    }

    const cancelling = to === "CANCELLED";
    const cancelReason = reason?.trim() || "";
    if (cancelling && cancelReason.length < 3) {
      return jsonErr("Bekor qilish sababini yozing", 422, "REASON_REQUIRED");
    }

    const isManufacturing = order.type === "MANUFACTURING";
    const enteringReady = to === "READY" && order.status !== "READY";
    const enteringProcessing =
      to === "PROCESSING" && order.status !== "PROCESSING";

    let shortageWarning: string | null = null;
    let lowStockHits: LowStockHit[] = [];

    await prisma.$transaction(async (tx) => {
      await tx.order.update({
        where: { id },
        data: {
          status: to,
          // Yetkazilgan sana: oxirgi bosqichga kirganda yoziladi, orqaga
          // qaytarilsa tozalanadi
          ...(to === "YAKUNLANDI" || to === "DELIVERED"
            ? { deliveredAt: new Date() }
            : order.status === "YAKUNLANDI" || order.status === "DELIVERED"
              ? { deliveredAt: null }
              : {}),
        },
      });
      await tx.orderStatusHistory.create({
        data: {
          orderId: id,
          fromStatus: order.status,
          toStatus: to,
          changedById: session.id,
          reason: cancelling
            ? cancelReason
            : order.status === "CANCELLED"
              ? "Bekor qilingan buyurtma qayta tiklandi"
              : reason,
        },
      });
      await tx.log.create({
        data: {
          userId: session.id,
          screen: `/buyurtmalar/${id}`,
          action: "TRANSITION",
          description: `${order.orderNumber}: ${orderStatusLabel[order.status]} -> ${orderStatusLabel[to]}${cancelling ? ` (sabab: ${cancelReason})` : ""}`,
        },
      });

      // Bekor qilish: olingan pul hisoblarga qaytariladi (har bir kirim
      // operatsiyasi uchun teskari chiqim), to'langan summa 0 bo'ladi.
      // Hisob bo'yicha "kirim - oldingi qaytarishlar" olinadi, shuning uchun
      // tiklab qayta bekor qilinsa pul ikki marta qaytmaydi.
      if (cancelling) {
        const pays = await tx.payment.findMany({
          where: { orderId: id, ...EFFECTIVE_PAYMENT_WHERE, accountId: { not: null } },
          include: { account: true },
        });
        const net = new Map<string, number>();
        for (const p of pays) {
          const k = p.accountId!;
          const isRefund = directionOf(p.type) === "OUT" && (p.description ?? "").startsWith(REFUND_PREFIX);
          if (directionOf(p.type) === "IN") net.set(k, (net.get(k) ?? 0) + p.amount);
          else if (isRefund) net.set(k, (net.get(k) ?? 0) - p.amount);
        }
        for (const [accountId, amount] of net) {
          if (amount <= 0.009) continue;
          const acc = pays.find((p) => p.accountId === accountId)!.account!;
          const refund = await tx.payment.create({
            data: {
              type: txTypeFor(acc.type, "OUT"),
              accountId,
              amount,
              currency: acc.currency,
              sourceType: "ORDER",
              sourceId: id,
              sourceLabel: order.orderNumber,
              orderId: id,
              counterpartyId: order.clientId,
              counterpartyNameSnapshot: order.clientNameSnapshot,
              description: `${REFUND_PREFIX} - ${order.orderNumber}`,
              createdById: session.id,
            },
          });
          // Hisob yetmasa ham qaytarish to'xtamasin: balans manfiyga tushishi mumkin
          await applyPaymentChange(tx, null, refund, { allowNegative: true });
        }
        await tx.order.update({ where: { id }, data: { paidAmount: 0 } });
      }

      // Ombor: qachon ayirish/qaytarish - lib/state-machine.ts stockEffect.
      // Net hisob (lib/stock.ts) tufayli oldinga-orqaga o'tish qoldiqni
      // ikki marta o'zgartirmaydi.
      const effect = stockEffect(order.type, order.status, to);
      if (effect?.kind === "SALE") {
        if (effect.action === "consume") {
          const res = await consumeForOrder(
            tx,
            id,
            "SALE",
            order.items.map((it) => ({
              catalogProductId: it.catalogProductId,
              qty: it.quantity,
              name: it.productNameSnapshot,
            })),
            session.id
          );
          shortageWarning = shortageText(res.shortages);
          lowStockHits = res.lowStock.map((a) => ({ materialName: a.name, remainingQty: a.remaining, unit: "" }));
        } else {
          await restoreForOrder(tx, id, "SALE", session.id);
        }
      }

      if (!isManufacturing) return;

      // PROCESSING'ga kirganda - retseptga qarab yetarli xomashyo bormi,
      // tekshiradi va yetmasa ogohlantiradi (bloklamaydi).
      if (enteringProcessing) {
        const reqs = await computeRecipeRequirements(tx, id);
        const short = reqs.filter((r) => r.shortage > 0);
        if (short.length > 0) {
          shortageWarning = short
            .map((r) => `${r.materialName}: yetmaydi ${r.shortage.toFixed(1)} ${r.unit.toLowerCase()}`)
            .join("; ");
          await tx.notification.create({
            data: {
              type: "WARNING",
              title: `Xomashyo yetmaydi - ${order.orderNumber}`,
              body: shortageWarning,
              link: `/buyurtmalar/${id}`,
            },
          });
        }
      }

      // READY/DELIVERED'ga kirganda - xomashyoni ayiradi. READY -> DELIVERED
      // ayirilgan holda qoladi (avval bu o'tish xato bilan xomashyoni
      // omborga qaytarib yuborardi). Oldingi bosqichga yoki bekorga - qaytadi.
      if (effect?.kind === "BOM" && effect.action === "consume") {
        lowStockHits = await consumeMaterialsForOrder(tx, id, session.id);
      }
      if (effect?.kind === "BOM" && effect.action === "restore") {
        await restoreMaterialsForOrder(tx, id, session.id);
      }
    });

    // Mijoz (jonli karta, "yo'lda", "oldingizmi?") va haydovchiga xabar - fonda
    orderStatusChanged(id, order.status, to);

    // Guruhga xabar - bazaga yozilgandan keyin, tashqi so'rov sifatida
    // (muvaffaqiyatsiz bo'lsa ham asosiy jarayonga ta'sir qilmasin).
    // "Buyurtma tayyor/jo'natishga tayyor" bosqichi - ishlab chiqarishda
    // READY, savdoda esa YETKAZILMOQDA (ikkalasi ham "haydovchiga topshirish
    // uchun tayyor" degani, shuning uchun bitta xabar shakli ishlatiladi).
    const enteringYetkazilmoqda =
      !isManufacturing && to === "YETKAZILMOQDA" && order.status !== "YETKAZILMOQDA";
    if ((isManufacturing && enteringReady) || enteringYetkazilmoqda) {
      notifyGroup(
        `🎉 <b>Buyurtma tayyor!</b>\n` +
          `📦 ${escape(order.orderNumber)}\n` +
          `👤 ${escape(order.clientNameSnapshot ?? "-")} - ${escape(order.clientPhoneSnapshot ?? "-")}\n` +
          `🧾 ${escape(itemsSummary(order.items))}\n` +
          `💰 ${(order.agreedAmount ?? 0).toLocaleString("ru-RU")} ${order.orderCurrency}`
      );
    }
    if (shortageWarning) {
      notifyGroup(
        `⚠️ <b>Xomashyo yetmaydi</b> - ${escape(order.orderNumber)}\n${escape(shortageWarning)}`
      );
    }
    if (lowStockHits.length > 0) {
      const lines = lowStockHits
        .map(
          (h) =>
            `${escape(h.materialName)} - qoldi ${h.remainingQty.toFixed(1)} ${h.unit.toLowerCase()}`
        )
        .join("\n");
      notifyGroup(
        `📉 <b>Kam qoldiq!</b>\n${lines}`
      );
    }

    return jsonOk({ ok: true, shortageWarning });
  } catch (e) {
    return handleError(e);
  }
}
