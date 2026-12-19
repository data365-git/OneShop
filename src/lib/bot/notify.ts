// ERPdagi voqea -> Telegram xabari. Hammasi FONDA ketadi: Telegram sekin yoki o'chiq bo'lsa ham
// ERPdagi xodim kutib qolmaydi, xato esa logga yoziladi.
import type { Order, OrderStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { orderDebt } from "@/lib/debts";
import { stagesFor } from "@/lib/state-machine";
import { formatDate, formatMoney, formatPhone } from "@/lib/utils";
import {
  TelegramError,
  editWidget,
  escape,
  isTelegramConfigured,
  sendMessage,
  sendWidget,
  type InlineMarkup,
} from "@/lib/telegram";
import { chatOf, findByPhone, metaOf, patchMeta, phoneKey, roleOf, type Party } from "./identity";
import { ORDER_CARD_HTML, WIDGETS_ENABLED, packCard } from "./widgets";

/** Haydovchiga topshirilgan, hali yetkazilmagan bosqichlar */
export const ACTIVE_DELIVERY: OrderStatus[] = ["YETKAZILMOQDA", "READY"];
export const DELIVERED: OrderStatus[] = ["YAKUNLANDI", "DELIVERED"];

/** Mijoz tilidagi bosqich nomlari (ERPdagi ichki nomlar emas) */
const STAGE: Partial<Record<OrderStatus, string>> = {
  BUYURTMA_OLINDI: "Qabul qilindi",
  YETKAZILMOQDA: "Yo'lda",
  YAKUNLANDI: "Yetkazildi",
  PROPOSAL: "Taklif",
  NEW: "Qabul qilindi",
  PROCESSING: "Tayyorlanmoqda",
  READY: "Tayyor",
  DELIVERED: "Yetkazildi",
  CANCELLED: "Bekor qilindi",
};
const ICON: Partial<Record<OrderStatus, string>> = { YETKAZILMOQDA: "🚚", READY: "🎉", PROCESSING: "🏭", YAKUNLANDI: "✅", DELIVERED: "✅", CANCELLED: "❌" };

export const clientStage = (s: OrderStatus) => STAGE[s] ?? "Ko'rib chiqilmoqda";
export const stageIcon = (s: OrderStatus) => ICON[s] ?? "📋";

/** Aniq joylashuv havolasi qo'yilgan bo'lsa o'shani, bo'lmasa matn bo'yicha xaritani ochadi */
export function mapsUrl(address: string): string {
  const t = address.trim();
  return /^https?:\/\/\S+$/i.test(t) ? t : `https://maps.google.com/?q=${encodeURIComponent(t)}`;
}

/** Uzun matn HTMLga qo'yishdan OLDIN qisqartiriladi (teg yoki belgi o'rtasidan kesilmasin) */
const short = (s: string, n = 250) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

function bg(what: string, job: () => Promise<unknown>): void {
  if (!isTelegramConfigured()) return;
  void job().catch((e) => {
    // Mijoz botni bloklagan bo'lsa - bu xato emas
    if (e instanceof TelegramError && e.unreachable) return;
    console.error(`[bot] ${what}:`, e instanceof Error ? e.message : e);
  });
}

// ── Jonli buyurtma kartasi ──────────────────────────────────────

type CardOrder = Order & { client: Party | null };

function cardData(o: CardOrder): string {
  const flow: OrderStatus[] = stagesFor(o.type).filter((s) => s !== "PROPOSAL");
  const left = orderDebt(o);
  const moving = !DELIVERED.includes(o.status) && o.status !== "CANCELLED";
  return packCard({
    o: o.orderNumber,
    t: flow.map(clientStage),
    i: flow.indexOf(o.status),
    ...(o.status === "CANCELLED" ? { x: 1 as const } : {}),
    s: formatMoney(o.agreedAmount ?? 0, o.orderCurrency),
    ...(left > 0 ? { r: formatMoney(left, o.orderCurrency) } : {}),
    ...(moving && o.driverName ? { w: [o.driverName, o.driverCarNumber].filter(Boolean).join(", ") } : {}),
    ...(moving && o.driverPhone ? { p: formatPhone(o.driverPhone) } : {}),
    ...(moving && o.expectedDeliveryDate ? { e: formatDate(o.expectedDeliveryDate) } : {}),
  });
}

/** Karta izohi: vidjetni ko'rsatmaydigan ilovada ham hamma ma'lumot shu yerda bor */
export function orderSummary(o: Order): string {
  const left = orderDebt(o);
  return (
    `${stageIcon(o.status)} <b>${escape(o.orderNumber)}</b> - ${clientStage(o.status)}\n` +
    `Jami: ${formatMoney(o.agreedAmount ?? 0, o.orderCurrency)}` +
    (o.status === "CANCELLED" ? "" : left > 0 ? `, qolgan: <b>${formatMoney(left, o.orderCurrency)}</b>` : ", to'langan")
  );
}

const PROBE_AGAIN_MS = 30 * 24 * 3600_000;
/**
 * Vidjet hamma ilovada ham ko'rinmaydi. Shuning uchun har mijozga avval BITTA sinov kartasi ketadi:
 * ilova uni chiza olsa karta o'zi "hi" so'rovini yuboradi (webhook) va mijoz "yes" bo'ladi.
 * Javob kelmasa oddiy matnli xabarlarda qolamiz (30 kundan keyin yana bir marta sinaladi).
 */
export function widgetMode(party: { metadata: unknown }): "yes" | "probe" | "no" {
  if (!WIDGETS_ENABLED) return "no";
  const w = metaOf(party).widgets;
  if (w === "yes") return "yes";
  return !w || Date.now() - Date.parse(w) > PROBE_AGAIN_MS ? "probe" : "no";
}

/** Yangi karta (vidjet yoki oddiy matn). Vidjet rad etilsa - matn. */
export async function sendOrderCard(chatId: number, orderId: string, intro: string, markup?: InlineMarkup): Promise<void> {
  const o = await prisma.order.findUnique({ where: { id: orderId }, include: { client: true } });
  if (!o) return;
  const mode = o.client ? widgetMode(o.client) : "no";
  const caption = `${intro}\n\n${orderSummary(o)}`;
  if (mode !== "no") {
    try {
      const m = await sendWidget(chatId, { html: ORDER_CARD_HTML, chatData: cardData(o), caption, allowQueries: true, markup });
      await prisma.telegramOrderCard.upsert({
        where: { orderId },
        create: { orderId, chatId: String(chatId), messageId: m.message_id },
        update: { chatId: String(chatId), messageId: m.message_id },
      });
      if (mode === "probe") await patchMeta(o.client!.id, { widgets: new Date().toISOString() });
      return;
    } catch (e) {
      if (e instanceof TelegramError && e.unreachable) throw e;
      console.warn("[bot] vidjet yuborilmadi, matn bilan davom etamiz:", e instanceof Error ? e.message : e);
      // Faqat vidjetning o'zi rad etilsa (400) oddiy rejimga o'tamiz; vaqtinchalik nosozlik rejimni o'zgartirmaydi
      if (e instanceof TelegramError && e.code === 400) await patchMeta(o.client!.id, { widgets: new Date().toISOString() });
    }
  }
  await sendMessage(chatId, caption, markup ? { reply_markup: markup } : undefined);
}

/** Kartani jimgina yangilaydi (ovozsiz). Karta bo'lsa uning xabar id'sini qaytaradi. */
async function refreshCard(o: CardOrder): Promise<number | null> {
  const card = await prisma.telegramOrderCard.findUnique({ where: { orderId: o.id } });
  if (!card) return null;
  // Buyurtma boshqa mijozga o'tkazilgan yoki mijoz boshqa Telegram ulagan: eski chatga hech narsa ketmaydi
  if (String(chatOf(o.client)) !== card.chatId) {
    await prisma.telegramOrderCard.deleteMany({ where: { orderId: o.id } });
    return null;
  }
  try {
    await editWidget(card.chatId, card.messageId, cardData(o), orderSummary(o));
    return card.messageId;
  } catch (e) {
    if (e instanceof TelegramError && /not found|can't be edited/i.test(e.description)) {
      await prisma.telegramOrderCard.delete({ where: { orderId: o.id } }).catch(() => {});
    } else console.warn("[bot] karta yangilanmadi:", e instanceof Error ? e.message : e);
    return null;
  }
}

/** To'lov kabi bosqichga aloqasi yo'q o'zgarish: faqat karta yangilanadi */
export function orderTouched(orderId: string): void {
  bg("karta", async () => {
    const o = await prisma.order.findUnique({ where: { id: orderId }, include: { client: true } });
    if (o) await refreshCard(o);
  });
}

// ── Bosqich o'zgardi ────────────────────────────────────────────

/** Buyurtma bosqichi o'zgargach (bazaga yozilgandan KEYIN) chaqiriladi - ERPdan ham, botdan ham. */
export function orderStatusChanged(orderId: string, from: OrderStatus, to: OrderStatus): void {
  bg("bosqich xabari", async () => {
    const o = await prisma.order.findUnique({ where: { id: orderId }, include: { client: true } });
    if (!o || o.status !== to || o.type === "POS") return;
    const cardMsg = await refreshCard(o);

    const flow = stagesFor(o.type);
    const forward = to !== "CANCELLED" && flow.indexOf(to) > flow.indexOf(from) && from !== "CANCELLED";
    const jobs: Promise<unknown>[] = [];
    if (forward && DELIVERED.includes(to)) jobs.push(askReceipt(o));
    else if (forward || to === "CANCELLED") jobs.push(tellClient(o, cardMsg));
    if (forward && ACTIVE_DELIVERY.includes(to)) jobs.push(tellDriver(o, "new"));
    if (ACTIVE_DELIVERY.includes(from) && (to === "CANCELLED" || (!forward && !ACTIVE_DELIVERY.includes(to)))) {
      jobs.push(tellDriver(o, "recalled"));
    }
    const failed = (await Promise.allSettled(jobs)).filter((r): r is PromiseRejectedResult => r.status === "rejected");
    for (const f of failed) if (!(f.reason instanceof TelegramError && f.reason.unreachable)) throw f.reason;
  });
}

async function tellClient(o: CardOrder, cardMsg: number | null): Promise<void> {
  const chat = chatOf(o.client);
  if (!chat) return;
  let text: string;
  if (o.status === "YETKAZILMOQDA" || (o.status === "READY" && o.driverPhone)) {
    text =
      `🚚 <b>${o.status === "READY" ? "Buyurtmangiz tayyor va yo'lga chiqmoqda" : "Buyurtmangiz yo'lda"}!</b>` +
      (o.driverName ? `\n🧑‍✈️ ${escape(short(o.driverName, 80))}${o.driverCarNumber ? `, ${escape(short(o.driverCarNumber, 30))}` : ""}` : "") +
      (o.driverPhone ? `\n📱 ${escape(formatPhone(o.driverPhone))}` : "") +
      (o.deliveryAddress ? `\n📍 ${escape(short(o.deliveryAddress))}` : "");
  } else if (o.status === "READY") text = "🎉 <b>Buyurtmangiz tayyor!</b>\nMenejerimiz yetkazib berish bo'yicha bog'lanadi.";
  else if (o.status === "CANCELLED") text = "❌ <b>Buyurtmangiz bekor qilindi.</b>\nSavolingiz bo'lsa menejerga yozing.";
  else return; // qolgan bosqichlar kartada jim ko'rinadi

  if (cardMsg) {
    await sendMessage(chat, `${text}\n\n📦 ${escape(o.orderNumber)}`, {
      reply_parameters: { message_id: cardMsg, allow_sending_without_reply: true },
    });
  } else await sendOrderCard(chat, o.id, text);
}

/** Yetkazildi: qabul qiluvchidan (u botda bo'lmasa - mijozdan) tasdiq so'raladi */
async function askReceipt(o: CardOrder): Promise<void> {
  const receiver = o.receiverPhone ? (await findByPhone(o.receiverPhone)).find((p) => chatOf(p)) : null;
  const chat = chatOf(receiver) ?? chatOf(o.client);
  if (!chat || o.receiverConfirmedAt) return;
  await sendMessage(chat, `📦 <b>${escape(o.orderNumber)}</b> yetkazildi.\n\nOldingizmi?`, {
    reply_markup: {
      inline_keyboard: [
        [
          { text: "✅ Ha, oldim", callback_data: `confirm_receipt:${o.id}`, style: "success" },
          { text: "❌ Yo'q", callback_data: `deny_receipt:${o.id}`, style: "danger" },
        ],
      ],
    },
  });
}

// ── Haydovchi ───────────────────────────────────────────────────

export async function findDriverByPhone(phone: string | null): Promise<Party | null> {
  if (!phone) return null;
  return (await findByPhone(phone)).find((p) => roleOf(p) === "DRIVER" && chatOf(p)) ?? null;
}

export function deliveryCard(o: CardOrder): { text: string; markup: InlineMarkup } {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const late = !!o.expectedDeliveryDate && o.expectedDeliveryDate < today;
  const name = o.receiverName || o.client?.name || o.clientNameSnapshot || "-";
  const phone = o.receiverPhone || o.client?.phone || o.clientPhoneSnapshot;
  const left = orderDebt(o);
  return {
    text:
      `${late ? "⚠️ <b>KECHIKMOQDA</b>\n" : ""}🚚 <b>${escape(o.orderNumber)}</b>` +
      (o.expectedDeliveryDate ? ` - ${formatDate(o.expectedDeliveryDate)}` : "") +
      `\n👤 ${escape(name)}` +
      `\n📱 ${phone ? escape(formatPhone(phone)) : "-"}` +
      `\n📍 ${o.deliveryAddress ? escape(o.deliveryAddress) : "manzil ko'rsatilmagan - mijozga qo'ng'iroq qiling"}` +
      (left > 0 ? `\n💰 Mijoz to'lovi qolgan: <b>${formatMoney(left, o.orderCurrency)}</b>` : "\n💰 To'langan"),
    markup: {
      inline_keyboard: [
        ...(o.deliveryAddress ? [[{ text: "🗺 Xaritada ochish", url: mapsUrl(o.deliveryAddress) }]] : []),
        [{ text: "✅ Yetkazdim", callback_data: `deliver:${o.id}`, style: "success" as const }],
      ],
    },
  };
}

async function tellDriver(o: CardOrder, what: "new" | "recalled", phone = o.driverPhone): Promise<void> {
  const chat = chatOf(await findDriverByPhone(phone));
  if (!chat) return;
  if (what === "recalled") {
    await sendMessage(chat, `ℹ️ <b>${escape(o.orderNumber)}</b> - bu yetkazish endi sizda emas (bekor qilindi yoki qaytarildi).`);
    return;
  }
  const c = deliveryCard(o);
  await sendMessage(chat, `🆕 <b>Sizga yetkazish biriktirildi</b>\n\n${c.text}`, { reply_markup: c.markup });
}

/** ERPda haydovchi almashtirilganda: yangisiga topshiriq, eskisiga "sizda emas" */
export function driverChanged(orderId: string, oldPhone: string | null, newPhone: string | null): void {
  if (phoneKey(oldPhone) === phoneKey(newPhone)) return;
  bg("haydovchi xabari", async () => {
    const o = await prisma.order.findUnique({ where: { id: orderId }, include: { client: true } });
    if (!o || !ACTIVE_DELIVERY.includes(o.status)) return;
    await Promise.all([tellDriver(o, "recalled", oldPhone), tellDriver(o, "new", newPhone), refreshCard(o)]);
  });
}

// ── Ta'minotchidan qabul ────────────────────────────────────────

// Bitta qabulda bir nechta qator alohida so'rov bo'lib keladi: 20 soniya yig'ib, BITTA xabar yuboramiz.
const RECEIVE_WAIT_MS = Number(process.env.TELEGRAM_RECEIVE_WAIT_MS) || 20_000;
const received = new Map<string, { lines: string[]; invoices: Set<string> }>();

export function goodsReceived(supplierId: string | null | undefined, line: string, invoiceNo?: string | null): void {
  if (!supplierId || !isTelegramConfigured()) return;
  const cur = received.get(supplierId);
  const batch = cur ?? { lines: [], invoices: new Set<string>() };
  batch.lines.push(line);
  if (invoiceNo) batch.invoices.add(invoiceNo);
  if (cur) return;
  received.set(supplierId, batch);
  setTimeout(() => {
    received.delete(supplierId);
    bg("qabul xabari", async () => {
      const s = await prisma.counterparty.findUnique({ where: { id: supplierId } });
      const chat = chatOf(s);
      if (!chat) return;
      // Qabul ERPda ta'minotchi balansini o'zgartirmaydi, shuning uchun bu yerda qarz yozilmaydi (chalg'itmasin)
      await sendMessage(
        chat,
        `📥 <b>Sizdan mahsulot qabul qilindi</b> - ${formatDate(new Date())}\n` +
          (batch.invoices.size ? `🧾 Hisob-faktura: ${escape([...batch.invoices].join(", "))}\n` : "") +
          `\n${batch.lines.slice(0, 40).map((l) => `• ${escape(l)}`).join("\n")}` +
          (batch.lines.length > 40 ? `\n… yana ${batch.lines.length - 40} ta` : "") +
          "\n\nFarq bo'lsa, shu yerga yozing."
      );
    });
  }, RECEIVE_WAIT_MS);
}

/** Vidjet kartasi "hi" dedi: bu mijozning ilovasi vidjetni ko'rsatadi */
export async function widgetSeen(party: Party): Promise<void> {
  if (metaOf(party).widgets !== "yes") await patchMeta(party.id, { widgets: "yes" });
}

