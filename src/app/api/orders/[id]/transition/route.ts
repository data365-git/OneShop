import { z } from "zod";
import { formatQty } from "@/lib/utils";
import { prisma } from "@/lib/prisma";
import { ApiError, handleError, jsonErr, jsonOk, requireApiPermission } from "@/lib/api";
import { canTransition, debtHistoryNote, debtNotAcknowledgedText, debtToAcknowledge } from "@/lib/state-machine";
import { orderStatusLabel } from "@/lib/labels";
import { sellerScope } from "../../helpers";
import { applyPaymentChange } from "@/lib/finance";
import { txTypeFor, EFFECTIVE_PAYMENT_WHERE, directionOf } from "@/lib/finance-core";
import { computeRecipeRequirements, type LowStockHit } from "@/lib/production";
import { applyOrderStockEffects } from "@/lib/order-stock";
import { notifyGroup, escape } from "@/lib/telegram";
import { orderStatusChanged } from "@/lib/bot/notify";
import { REFUND_PREFIX, isRefundDescription, resolveCancelReason } from "@/lib/order-cancel";

function itemsSummary(items: { productNameSnapshot: string; quantity: number }[]): string {
  if (items.length === 0) return "-";
  return items
    .map((it) => `${formatQty(it.quantity)}× ${it.productNameSnapshot}`)
    .join(", ");
}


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
  /** Eski mijozlar uchun erkin matn; yangi oynada reasonCode + reasonNote ishlatiladi */
  reason: z.string().optional(),
  /** Bekor qilish sababi kodi (CancelReason.code) - ro'yxatdan tanlanadi */
  reasonCode: z.string().min(1).optional(),
  /** Bekor qilish izohi (ixtiyoriy, "Boshqa" tanlansa majburiy) */
  reasonNote: z.string().max(500).optional(),
  /** Kanban ustuni (OrderStage.id) - berilmasa holatning tizim ustuni */
  stageId: z.string().min(1).nullish(),
  /** OS-182: to'lanmagan qoldiq bilan "Yakunlandi"ga o'tishni foydalanuvchi tasdiqlagan */
  acknowledgeDebt: z.boolean().optional(),
});

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await requireApiPermission("orders.write");
    const { id } = await params;
    const { to, reason, reasonCode, reasonNote, stageId, acknowledgeDebt } = Body.parse(await req.json());

    const order = await prisma.order.findFirst({
      where: { id, ...sellerScope(session) },
      include: { items: true },
    });
    if (!order) return jsonErr("Buyurtma topilmadi", 404);

    if (order.status === to) {
      return jsonErr("Buyurtma allaqachon shu holatda", 409, "SAME_STATUS");
    }

    if (!canTransition(order.type, order.status, to)) {
      return jsonErr(
        `"${orderStatusLabel[order.status]}" holatidan "${orderStatusLabel[to]}" holatiga o'tishga ruxsat yo'q`,
        422,
        "INVALID_TRANSITION"
      );
    }

    // Ustun berilsa: u shu holatning (to) faol ustuni bo'lishi kerak. Tizim ustuni = null.
    let targetStageId: string | null = null;
    if (stageId) {
      const st = await prisma.orderStage.findUnique({ where: { id: stageId } });
      if (!st || st.archivedAt || st.status !== to) {
        return jsonErr("Bosqich tanlangan holatga mos emas", 422, "STAGE_STATUS_MISMATCH");
      }
      targetStageId = st.isSystem ? null : st.id;
    }

    const cancelling = to === "CANCELLED";
    let cancelReason = "";
    let cancelCode: string | null = null;
    let cancelNote: string | null = null;
    if (cancelling) {
      const catalog = await prisma.cancelReason.findMany({ select: { code: true, label: true, isActive: true } });
      const r = resolveCancelReason({ reasonCode, reasonNote, legacyReason: reason }, catalog);
      if (!r.ok) return jsonErr(r.message, 422, r.code);
      cancelReason = r.text;
      cancelCode = r.code;
      cancelNote = r.note;
    }

    const isManufacturing = order.type === "MANUFACTURING";
    const enteringReady = to === "READY" && order.status !== "READY";
    const enteringProcessing =
      to === "PROCESSING" && order.status !== "PROCESSING";

    let shortageWarning: string | null = null;
    let lowStockHits: LowStockHit[] = [];

    await prisma.$transaction(async (tx) => {
      // OS-182: "Yakunlandi"da to'lanmagan qoldiq bo'lsa - rad emas, tasdiq talab qilinadi
      // (qoldiq mijoz qarzida qoladi). Eng yangi summa tranzaksiya ichida o'qiladi.
      const fresh = await tx.order.findUnique({
        where: { id },
        select: { agreedAmount: true, paidAmount: true },
      });
      const debt = debtToAcknowledge(order.type, to, {
        total: fresh?.agreedAmount ?? 0,
        paid: fresh?.paidAmount ?? 0,
      });
      const unit = order.orderCurrency === "UZS" ? "so'm" : order.orderCurrency;
      if (debt > 0 && !acknowledgeDebt) {
        throw new ApiError(debtNotAcknowledgedText(debt, unit), 409, "DEBT_NOT_ACKNOWLEDGED");
      }
      const debtNote = debt > 0 ? debtHistoryNote(debt, unit) : null;

      // Holat shu orada o'zgarmagan bo'lsagina yoziladi (ikki marta bosish,
      // bir vaqtda ikki foydalanuvchi) - aks holda hech narsa o'zgarmaydi.
      const upd = await tx.order.updateMany({
        where: { id, status: order.status },
        data: {
          status: to,
          // Holat o'zgarganda ustun ham yangilanadi (berilmasa tizim ustuni)
          stageId: targetStageId,
          // Yetkazilgan sana: oxirgi bosqichga kirganda yoziladi, orqaga
          // qaytarilsa tozalanadi
          ...(to === "YAKUNLANDI" || to === "DELIVERED"
            ? { deliveredAt: new Date() }
            : order.status === "YAKUNLANDI" || order.status === "DELIVERED"
              ? { deliveredAt: null }
              : {}),
        },
      });
      if (upd.count !== 1) {
        throw new ApiError("Buyurtma holati boshqa joyda o'zgartirildi - sahifani yangilang", 409, "STATUS_CHANGED");
      }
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
              : [reason, debtNote].filter(Boolean).join(". ") || reason,
          ...(cancelling ? { reasonCode: cancelCode, reasonNote: cancelNote } : {}),
        },
      });
      await tx.log.create({
        data: {
          userId: session.id,
          screen: `/buyurtmalar/${id}`,
          action: "TRANSITION",
          description: `${order.orderNumber}: ${orderStatusLabel[order.status]} -> ${orderStatusLabel[to]}${cancelling ? ` (sabab: ${cancelReason})` : ""}${debtNote ? ` (${debtNote})` : ""}`,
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
          const isRefund = directionOf(p.type) === "OUT" && isRefundDescription(p.description);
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
        await tx.order.update({ where: { id }, data: { paidAmount: 0, overpaidAmount: 0 } });
      }

      // Ombor (xomashyo, tayyor mahsulot, sotuv) - lib/order-stock.ts
      const stock = await applyOrderStockEffects(tx, order, order.status, to, session.id);
      shortageWarning = stock.shortageWarning;
      lowStockHits = stock.lowStockHits;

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
