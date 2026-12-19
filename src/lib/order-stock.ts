// Buyurtma holati o'zgarganda omborga ta'sir - YAGONA joy (veb holat
// o'zgartirish ham, Telegram haydovchi "Yetkazdim" tugmasi ham shu yerdan).
//
// Chakana/ulgurji/POS: tovar YETKAZILMOQDA/YAKUNLANDI'da chiqadi, orqaga
// qaytsa yoki bekor qilinsa qaytadi (lib/state-machine.ts stockEffect).
//
// Ishlab chiqarish:
//  - READY'ga kirganda: xomashyo (retsept) ayiriladi VA tayyor mahsulot
//    yangi partiya sifatida omborga kiradi (tannarxi - sarflangan
//    xomashyo partiyalaridan).
//  - DELIVERED'ga kirganda: tayyor mahsulot ombordan mijozga chiqadi (SALE).
//  - DELIVERED'dan chiqsa: mahsulot omborga qaytadi.
//  - READY'dan oldingi bosqichga yoki bekorga: tayyor mahsulot chiqariladi,
//    xomashyo qaytariladi.
// Hammasi net-hisobli va idempotent (lib/stock.ts) - oldinga-orqaga o'tish
// qoldiqni ikki marta o'zgartirmaydi.
//
// Chakana/ulgurji/POS sotuvida yetishmovchilik BLOKLAYDI (2026-12-18 qarori:
// omborda boridan ko'p sotib bo'lmaydi). Ishlab chiqarishda xomashyo
// yetmasa - ogohlantirish va bildirishnoma.

import type { OrderStatus, OrderType, Prisma } from "@prisma/client";
import { ApiError } from "./api";
import { stockEffect } from "./state-machine";
import {
  consumeForOrder,
  produceForOrder,
  restoreForOrder,
  shortageText,
  unproduceForOrder,
} from "./stock";
import {
  consumeMaterialsForOrder,
  planProduction,
  restoreMaterialsForOrder,
  type LowStockHit,
} from "./production";

type Tx = Prisma.TransactionClient;

const BOM_CONSUMED: OrderStatus[] = ["READY", "DELIVERED"];

export interface OrderStockInput {
  id: string;
  orderNumber: string;
  type: OrderType;
  orderCurrency?: string | null;
  exchangeRateSnapshot?: number | null;
  items: { catalogProductId: string | null; quantity: number; productNameSnapshot: string }[];
}

async function usdRateFor(tx: Tx, order: OrderStockInput): Promise<number | null> {
  if (order.orderCurrency === "USD" && order.exchangeRateSnapshot && order.exchangeRateSnapshot > 0) {
    return order.exchangeRateSnapshot;
  }
  const s = await tx.setting.findUnique({ where: { key: "exchange_rate_usd" } });
  const rate = (s?.value as { rate?: number } | null)?.rate;
  return rate && rate > 0 ? rate : (order.exchangeRateSnapshot ?? null);
}

export async function applyOrderStockEffects(
  tx: Tx,
  order: OrderStockInput,
  from: OrderStatus,
  to: OrderStatus,
  userId?: string
): Promise<{ shortageWarning: string | null; lowStockHits: LowStockHit[] }> {
  const warnings: string[] = [];
  let lowStockHits: LowStockHit[] = [];
  const saleLines = order.items.map((it) => ({
    catalogProductId: it.catalogProductId ?? "",
    qty: it.quantity,
    name: it.productNameSnapshot,
  }));

  if (order.type !== "MANUFACTURING") {
    const effect = stockEffect(order.type, from, to);
    if (effect?.kind === "SALE" && effect.action === "consume") {
      const res = await consumeForOrder(tx, order.id, "SALE", saleLines, userId);
      // Sotuv omborda bor miqdordan ko'p bo'lolmaydi - o'tish bekor, tranzaksiya qaytadi
      if (res.shortages.length > 0) {
        throw new ApiError(shortageText(res.shortages) ?? "Omborda yetarli emas", 409, "INSUFFICIENT_STOCK");
      }
      lowStockHits = res.lowStock.map((a) => ({ materialName: a.name, remainingQty: a.remaining, unit: "" }));
    } else if (effect?.kind === "SALE" && effect.action === "restore") {
      await restoreForOrder(tx, order.id, "SALE", userId);
    }
  } else {
    const wasBom = BOM_CONSUMED.includes(from);
    const nowBom = BOM_CONSUMED.includes(to);
    const wasShipped = from === "DELIVERED";
    const nowShipped = to === "DELIVERED";

    // 1) Yetkazilgandan chiqdi - mahsulot omborga qaytadi
    if (wasShipped && !nowShipped) await restoreForOrder(tx, order.id, "SALE", userId);

    // 2) Ishlab chiqarishdan orqaga - tayyor mahsulot chiqadi, xomashyo qaytadi
    if (wasBom && !nowBom) {
      const missing = await unproduceForOrder(tx, order.id, userId);
      if (missing > 1e-9) {
        warnings.push(
          `Tayyor mahsulotning ${+missing.toFixed(2)} birligi allaqachon sotilgan - ombordan to'liq chiqarib bo'lmadi`
        );
      }
      await restoreMaterialsForOrder(tx, order.id, userId);
    }

    // 3) READY'ga kirdi - xomashyo ayiriladi
    if (!wasBom && nowBom) {
      const res = await consumeMaterialsForOrder(tx, order.id, userId);
      lowStockHits = res.lowStock;
      const w = shortageText(res.shortages);
      if (w) warnings.push(`Xomashyo: ${w}`);
    }

    // 4) Tayyor mahsulot omborga kiradi (idempotent). Eski buyurtmalar
    //    (bu o'zgarishdan oldin READY bo'lganlar) DELIVERED'ga o'tganda.
    if ((!wasBom && nowBom) || (!wasShipped && nowShipped)) {
      const lines = await planProduction(tx, order.id, await usdRateFor(tx, order));
      await produceForOrder(tx, order.id, lines, userId);
    }

    // 5) DELIVERED'ga kirdi - mahsulot mijozga chiqadi
    if (!wasShipped && nowShipped) {
      const res = await consumeForOrder(tx, order.id, "SALE", saleLines, userId);
      const w = shortageText(res.shortages);
      if (w) warnings.push(w);
    }
  }

  const shortageWarning = warnings.length ? warnings.join("; ") : null;
  if (shortageWarning) {
    // Kamomad yozib qo'yiladi - keyin ko'rish mumkin bo'lsin
    await tx.notification.create({
      data: {
        type: "WARNING",
        title: `Omborda yetmadi - ${order.orderNumber}`,
        body: shortageWarning,
        link: `/buyurtmalar/${order.id}`,
      },
    });
  }
  return { shortageWarning, lowStockHits };
}
