import { ApiError } from "@/lib/api";
// Mijoz, ta'minotchi va haydovchi bo'limlari: menyu tugmalari va xabar ostidagi tugmalar.
import type { OrderStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { clientDebt, formatDebt, hasDebt, orderDebt } from "@/lib/debts";
import { EFFECTIVE_PAYMENT_WHERE, directionOf } from "@/lib/finance-core";
import { orderStatusLabel } from "@/lib/labels";
import { canTransition, debtHistoryNote, debtToAcknowledge, stagesFor } from "@/lib/state-machine";
import { applyOrderStockEffects } from "@/lib/order-stock";
import { formatDate, formatMoney, formatPhone } from "@/lib/utils";
import { answerCallbackQuery, editOrSend, escape, notifyGroup, sendMessage, type InlineMarkup } from "@/lib/telegram";
import { metaOf, officePhone, patchMeta, phoneKey, type Party, type Person } from "./identity";
import { keyboardOf, type Intent } from "./menus";
import { ACTIVE_DELIVERY, DELIVERED, clientStage, deliveryCard, orderStatusChanged, orderTouched, stageIcon } from "./notify";

export interface Tap {
  id: string;
  from: { id: number };
  data?: string;
  message?: { message_id: number; chat: { id: number } };
}

const ROLE_NAME = { CLIENT: "mijoz", SUPPLIER: "ta'minotchi", DRIVER: "haydovchi" } as const;
const ROLE_ICON = { CLIENT: "👤 Mijoz", SUPPLIER: "🏭 Ta'minotchi", DRIVER: "🚚 Haydovchi" } as const;

export function greet(chatId: number, p: Person) {
  const what = {
    CLIENT: "Bu yerda:\n📦 buyurtma berasiz\n🛒 buyurtmangiz qayerdaligini ko'rasiz\n💳 qarzingizni bilib turasiz\n\nSavolingiz bo'lsa - shunchaki yozing yoki ovozli xabar yuboring.",
    SUPPLIER: "Bu yerda:\n📊 hisob-kitobimizni ko'rasiz\n💰 to'lovlar tarixini ko'rasiz\n\nTo'lov qilsak yoki mahsulot qabul qilsak, shu yerga xabar keladi.",
    DRIVER: "Bu yerda:\n📋 sizga biriktirilgan yetkazishlar\n💰 yo'l kira hisobi\n\nYangi yetkazish biriktirilsa, darhol xabar keladi.",
  }[p.role];
  return sendMessage(chatId, `Assalomu alaykum, <b>${escape(p.party.name)}</b>!\n${ROLE_ICON[p.role]}\n\n${what}`, {
    reply_markup: keyboardOf(p.role),
  });
}

export async function sendOffice(chatId: number, p: Person) {
  const phone = await officePhone();
  await sendMessage(
    chatId,
    phone
      ? `☎️ Bosh ofis: <b>${escape(formatPhone(phone))}</b>\n\nYoki savolingizni shu yerga yozing - menejerga yetkazamiz.`
      : "✍️ Savolingizni shu yerga yozing - menejerga yetkazamiz va siz bilan bog'lanamiz.",
    { reply_markup: keyboardOf(p.role) }
  );
}

// ── Menejerga xabar ─────────────────────────────────────────────

/** Menyuda yo'q matn: yo'qolib ketmasin - menejerga yuborishni taklif qilamiz */
export async function offerForward(chatId: number, party: Party, text: string) {
  const asked = await sendMessage(chatId, `Buni menejerga yuboraymi?\n\n<i>${escape(text.slice(0, 1500))}</i>`, {
    reply_markup: {
      inline_keyboard: [
        [
          { text: "✅ Ha, yuborish", callback_data: "rq:yes", style: "success" },
          { text: "Yo'q", callback_data: "rq:no" },
        ],
      ],
    },
  });
  // Har savol o'z matnini eslab qoladi: ketma-ket ikki gap yozilsa ham ikkalasi yuboriladi (oxirgi 5 tasi)
  const all = Object.entries<string>({ ...metaOf(party).pending_requests, [asked.message_id]: text.slice(0, 1500) });
  await patchMeta(party.id, { pending_requests: Object.fromEntries(all.slice(-5)) });
}

export async function forwardToManagers(p: Person, text: string) {
  const isClient = p.role === "CLIENT";
  const title = isClient ? `🆕 Telegramdan so'rov - ${p.party.name}` : `💬 Telegramdan xabar - ${p.party.name} (${ROLE_NAME[p.role]})`;
  const link = isClient ? `/mijozlar/${p.party.id}` : p.party.type === "EMPLOYEE" ? `/xodimlar/${p.party.id}` : `/kontragentlar/${p.party.id}`;
  await prisma.$transaction([
    prisma.notification.create({ data: { type: "INFO", title, body: text, link } }),
    prisma.counterpartyNote.create({ data: { counterpartyId: p.party.id, text: `[Telegram bot]\n${text}` } }),
  ]);
  notifyGroup(`${isClient ? "🆕 <b>Yangi so'rov</b>" : "💬 <b>Xabar</b>"} - ${escape(p.party.name)}\n📱 ${escape(formatPhone(p.party.phone))}\n\n${escape(text)}`);
}

export async function handleForwardTap(tap: Tap, p: Person) {
  const key = String(tap.message?.message_id ?? "");
  const { [key]: text, ...rest } = metaOf(p.party).pending_requests ?? {};
  const chat = tap.message?.chat.id ?? tap.from.id;
  if (tap.data === "rq:yes" && text) {
    await forwardToManagers(p, text);
    await patchMeta(p.party.id, { pending_requests: rest }); // faqat yuborilgandan keyin unutamiz
    await answerCallbackQuery(tap.id, "Yuborildi");
    await editOrSend(chat, tap.message?.message_id, `✅ Menejerga yuborildi:\n\n<i>${escape(text)}</i>\n\nTez orada javob beramiz.`);
    return;
  }
  if (text) await patchMeta(p.party.id, { pending_requests: rest });
  await answerCallbackQuery(tap.id, tap.data === "rq:yes" ? "Bu xabar allaqachon yuborilgan yoki eskirgan" : undefined);
  if (tap.data !== "rq:yes") await editOrSend(chat, tap.message?.message_id, "Yaxshi, yuborilmadi.");
}

// ── Menyu ───────────────────────────────────────────────────────

/** true - shu rolga tegishli menyu tugmasi edi */
export async function handleRoleIntent(chatId: number, p: Person, intent: Intent): Promise<boolean> {
  const { party, role } = p;
  const kb = { reply_markup: keyboardOf(role) };
  if (intent === "menu" || intent === "help") return greet(chatId, p).then(() => true);
  if (intent === "office") return sendOffice(chatId, p).then(() => true);

  if (role === "CLIENT") {
    if (intent === "orders") {
      const [orders, total] = await Promise.all([
        prisma.order.findMany({ where: { clientId: party.id }, take: 8, orderBy: { createdAt: "desc" } }),
        prisma.order.count({ where: { clientId: party.id } }),
      ]);
      if (!orders.length) {
        await sendMessage(chatId, "Hali buyurtmangiz yo'q. «📦 Yangi buyurtma» tugmasini bosing.", kb);
        return true;
      }
      const lines = orders.map((o) => {
        const left = o.status === "CANCELLED" ? 0 : orderDebt(o);
        return (
          `${stageIcon(o.status)} <b>${escape(o.orderNumber)}</b> - ${clientStage(o.status)}\n` +
          `    ${formatDate(o.createdAt)}, ${formatMoney(o.agreedAmount ?? 0, o.orderCurrency)}` +
          (o.status === "CANCELLED" ? "" : left > 0 ? `, qolgan ${formatMoney(left, o.orderCurrency)}` : ", to'langan")
        );
      });
      await sendMessage(chatId, `<b>Buyurtmalaringiz</b>${total > orders.length ? ` (oxirgi ${orders.length} tasi, jami ${total})` : ""}\n\n${lines.join("\n")}`, kb);
      return true;
    }
    if (intent === "debt" || intent === "balance") {
      const debt = await clientDebt(prisma, party.id);
      if (!hasDebt(debt.byCurrency)) {
        await sendMessage(chatId, "✅ Qarzingiz yo'q. Rahmat!", kb);
        return true;
      }
      const open = (
        await prisma.order.findMany({ where: { clientId: party.id, status: { not: "CANCELLED" } }, orderBy: { createdAt: "asc" } })
      ).filter((o) => orderDebt(o) > 0);
      const lines = open.slice(0, 10).map((o) => `• ${escape(o.orderNumber)} (${formatDate(o.createdAt)}): ${formatMoney(orderDebt(o), o.orderCurrency)}`);
      await sendMessage(
        chatId,
        `💳 Qarzingiz: <b>${formatDebt(debt.byCurrency)}</b>\n\n${lines.join("\n")}${open.length > 10 ? `\n… yana ${open.length - 10} ta` : ""}`,
        kb
      );
      return true;
    }
    return false;
  }

  if (role === "SUPPLIER") {
    if (intent === "balance" || intent === "debt") {
      const b = party.balanceValue;
      await sendMessage(
        chatId,
        Math.abs(b) < 0.01
          ? "✅ Hisob-kitobimiz yopiq: hech kim qarzdor emas."
          : b > 0
            ? `📊 Sizga qarzimiz: <b>${formatMoney(b, party.balanceCurrency)}</b>\n\nFarq bo'lsa, shu yerga yozing.`
            : // Manfiy balans ko'pincha qabul hali hisobga yozilmaganini bildiradi - "oldindan to'langan" deb da'vo qilmaymiz
              "📊 Hozir ochiq qarzimiz ko'rinmayapti. Farq bo'lsa, shu yerga yozing - tekshiramiz.",
        kb
      );
      return true;
    }
    if (intent === "payments") {
      const pays = await prisma.payment.findMany({
        where: { counterpartyId: party.id, ...EFFECTIVE_PAYMENT_WHERE },
        orderBy: { date: "desc" },
        take: 10,
      });
      // Ichki izohlar ta'minotchiga ko'rsatilmaydi - faqat sana, yo'nalish va summa
      const lines = pays.map((x) => `${directionOf(x.type) === "OUT" ? "💸 Sizga to'landi" : "↩️ Sizdan qaytdi"} - ${formatDate(x.date)}: <b>${formatMoney(x.amount, x.currency)}</b>`);
      await sendMessage(chatId, lines.length ? `<b>Oxirgi to'lovlar</b>\n\n${lines.join("\n")}` : "Hozircha to'lovlar yo'q.", kb);
      return true;
    }
    return false;
  }

  if (intent === "deliveries") return sendDeliveries(chatId, p).then(() => true);
  if (intent === "delivered_hint") {
    await sendMessage(chatId, "Qaysi buyurtma yetkazilganini belgilash uchun uning tagidagi «✅ Yetkazdim» tugmasini bosing:", kb);
    return sendDeliveries(chatId, p).then(() => true);
  }
  if (intent === "fees" || intent === "debt") return sendFees(chatId, p).then(() => true);
  return false;
}

// ── Haydovchi ───────────────────────────────────────────────────

const phonesOf = (p: Party) => new Set([phoneKey(p.phone), phoneKey(p.phone2)].filter(Boolean));

async function ordersOfDriver(party: Party, statuses: OrderStatus[]): Promise<string[]> {
  const keys = [...phonesOf(party)];
  if (!keys.length) return [];
  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Order"
    WHERE status::text = ANY(${statuses as string[]})
      AND right(regexp_replace(coalesce("driverPhone", ''), '[^0-9]', '', 'g'), 9) = ANY(${keys})`;
  return rows.map((r) => r.id);
}

async function sendDeliveries(chatId: number, p: Person) {
  const ids = await ordersOfDriver(p.party, ACTIVE_DELIVERY);
  // Sana bo'yicha filtr yo'q: kechikkan yetkazish ham ko'rinib turishi kerak
  const orders = await prisma.order.findMany({
    where: { id: { in: ids } },
    orderBy: [{ expectedDeliveryDate: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
    include: { client: true },
    take: 15,
  });
  if (!orders.length) {
    await sendMessage(chatId, "Hozir sizga biriktirilgan yetkazish yo'q. Yangisi chiqsa xabar beramiz.", { reply_markup: keyboardOf("DRIVER") });
    return;
  }
  await sendMessage(chatId, `📋 <b>Yetkazishlaringiz: ${ids.length} ta</b>${ids.length > orders.length ? ` (birinchi ${orders.length} tasi)` : ""}`, {
    reply_markup: keyboardOf("DRIVER"),
  });
  // Har biri alohida xabar: o'z tugmasi bilan. Ketma-ket yuboriladi - tartib buzilmasin
  for (const o of orders) {
    const c = deliveryCard(o);
    await sendMessage(chatId, c.text, { reply_markup: c.markup });
  }
}

async function sendFees(chatId: number, p: Person) {
  const ids = await ordersOfDriver(p.party, [...ACTIVE_DELIVERY, ...DELIVERED]);
  const orders = await prisma.order.findMany({
    where: { id: { in: ids }, deliveryCost: { gt: 0 } },
    orderBy: { updatedAt: "desc" },
  });
  const kb = { reply_markup: keyboardOf("DRIVER") };
  if (!orders.length) return sendMessage(chatId, "Sizga belgilangan yo'l kira hali yo'q.", kb);
  // Valyutalar aralashtirilmaydi
  const sum = (paid: boolean) => {
    const by: Record<string, number> = {};
    for (const o of orders) if (!!o.deliveryPaidAt === paid) by[o.deliveryCostCurrency ?? "UZS"] = (by[o.deliveryCostCurrency ?? "UZS"] ?? 0) + (o.deliveryCost ?? 0);
    return formatDebt(by, "0 so'm");
  };
  const lines = orders
    .sort((a, b) => Number(!!a.deliveryPaidAt) - Number(!!b.deliveryPaidAt))
    .slice(0, 10)
    .map((o) => `${o.deliveryPaidAt ? "✅" : "⏳"} ${escape(o.orderNumber)} - ${formatMoney(o.deliveryCost, o.deliveryCostCurrency ?? "UZS")}`);
  return sendMessage(
    chatId,
    `💰 <b>Yo'l kira</b>\n\nSizga to'lanishi kerak: <b>${sum(false)}</b>\nTo'langan: ${sum(true)}\n\n${lines.join("\n")}` +
      (orders.length > 10 ? `\n… yana ${orders.length - 10} ta` : ""),
    kb
  );
}

/** deliver:<id> -> "rostdan ham?" -> deliver!:<id> -> bazaga yoziladi. deliver?:<id> - orqaga. */
export async function handleDeliverTap(tap: Tap, p: Person | null, op: string, orderId: string) {
  const chat = tap.message?.chat.id ?? tap.from.id;
  if (p?.role !== "DRIVER") return answerCallbackQuery(tap.id, "Siz haydovchi sifatida topilmadingiz. /start bosing", true);
  const o = await prisma.order.findUnique({ where: { id: orderId }, include: { client: true, items: true } });
  if (!o || !phonesOf(p.party).has(phoneKey(o.driverPhone))) return answerCallbackQuery(tap.id, "Bu yetkazish sizga biriktirilmagan", true);
  if (!ACTIVE_DELIVERY.includes(o.status)) {
    await answerCallbackQuery(tap.id, "Bu buyurtma allaqachon yopilgan");
    return void (await editOrSend(chat, tap.message?.message_id, `${stageIcon(o.status)} <b>${escape(o.orderNumber)}</b> - ${clientStage(o.status)}`));
  }

  if (op !== "deliver!") {
    await answerCallbackQuery(tap.id);
    const c = deliveryCard(o);
    const ask: InlineMarkup = {
      inline_keyboard: [
        [
          { text: "✅ Ha, topshirdim", callback_data: `deliver!:${o.id}`, style: "success" },
          { text: "⬅️ Yo'q", callback_data: `deliver?:${o.id}` },
        ],
      ],
    };
    await editOrSend(chat, tap.message?.message_id, op === "deliver" ? `${c.text}\n\n❓ <b>Mijozga topshirdingizmi?</b>` : c.text, op === "deliver" ? ask : c.markup);
    return;
  }

  // Keyingi bosqich shu oqimning "topshirildi" bosqichi (savdoda Yakunlandi, ishlab chiqarishda Yetkazildi)
  const flow = stagesFor(o.type);
  const to = flow[flow.indexOf(o.status) + 1];
  if (!to || !canTransition(o.type, o.status, to)) return answerCallbackQuery(tap.id, "Bu buyurtmani hozir yopib bo'lmaydi", true);
  // Holat shu orada o'zgargan bo'lsa (ikki marta bosish, ofisdagi o'zgarish) - hech narsa yozilmaydi
  // OS-182: haydovchi tugmasi to'lovni tekshirmaydi (yetkazish to'lovga bog'liq emas); qoldiq mijoz qarzida qoladi va tarixga yoziladi
  const botDebt = debtToAcknowledge(o.type, to, { total: o.agreedAmount ?? 0, paid: o.paidAmount });
  let stockErr: string | null = null;
  const done = await prisma.$transaction(async (tx) => {
    const upd = await tx.order.updateMany({ where: { id: o.id, status: o.status }, data: { status: to, deliveredAt: new Date() } });
    if (upd.count !== 1) return false;
    // Ombor: vebdagi holat o'zgarishi bilan bir xil (tayyor mahsulot/tovar chiqadi)
    await applyOrderStockEffects(tx, o, o.status, to);
    await tx.orderStatusHistory.create({
      data: { orderId: o.id, fromStatus: o.status, toStatus: to, changedById: `telegram:${p.party.id}`, reason: botDebt > 0 ? `Haydovchi botda «Yetkazdim» tugmasini bosdi. ${debtHistoryNote(botDebt, o.orderCurrency === "UZS" ? "so'm" : o.orderCurrency)}` : "Haydovchi botda «Yetkazdim» tugmasini bosdi" },
    });
    await tx.log.create({
      data: {
        screen: `/buyurtmalar/${o.id}`,
        action: "TRANSITION",
        description: `${o.orderNumber}: ${orderStatusLabel[o.status]} -> ${orderStatusLabel[to]} (haydovchi ${p.party.name}, Telegram)`,
      },
    });
    return true;
  }).catch((e: unknown) => {
    // Omborda tovar yetmasa (INSUFFICIENT_STOCK) - holat o'zgarmaydi, haydovchiga aytiladi
    if (e instanceof ApiError) { stockErr = e.message; return false; }
    throw e;
  });
  if (stockErr) return answerCallbackQuery(tap.id, `${stockErr}. Ofisga xabar bering`, true);
  if (!done) return answerCallbackQuery(tap.id, "Allaqachon belgilangan");
  // Avval guruh va mijoz (fonda), keyin haydovchining ekrani: Telegram xatosi ularni to'xtatib qolmasin
  orderStatusChanged(o.id, o.status, to);
  notifyGroup(
    `🚚✅ <b>Yetkazib berildi!</b>\n📦 ${escape(o.orderNumber)}\n👤 ${escape(o.clientNameSnapshot ?? o.client?.name ?? "-")} - ${escape(formatPhone(o.clientPhoneSnapshot ?? o.client?.phone))}\n🧑‍✈️ ${escape(p.party.name)}`
  );
  await answerCallbackQuery(tap.id, "Yetkazildi deb belgilandi");
  await editOrSend(chat, tap.message?.message_id, `✅ <b>${escape(o.orderNumber)}</b> - yetkazildi. Rahmat!`);
}

// ── Qabul tasdig'i ──────────────────────────────────────────────

export async function handleReceiptTap(tap: Tap, p: Person | null, orderId: string, confirmed: boolean) {
  const chat = tap.message?.chat.id ?? tap.from.id;
  const o = orderId ? await prisma.order.findUnique({ where: { id: orderId } }) : null;
  // Faqat mijozning o'zi yoki ko'rsatilgan qabul qiluvchi tasdiqlay oladi
  const mine = !!o && !!p && (o.clientId === p.party.id || (!!phoneKey(o.receiverPhone) && phonesOf(p.party).has(phoneKey(o.receiverPhone))));
  if (!o || !mine) return answerCallbackQuery(tap.id, "Bu buyurtma sizga tegishli emas", true);
  const num = escape(o.orderNumber);
  if (o.receiverConfirmedAt) {
    await answerCallbackQuery(tap.id, "Allaqachon tasdiqlangan");
    return void (await editOrSend(chat, tap.message?.message_id, `✅ <b>${num}</b> - qabul qilingani tasdiqlangan. Rahmat!`));
  }

  if (!confirmed) {
    const who = `${o.clientNameSnapshot ?? p.party.name} - ${formatPhone(o.receiverPhone ?? o.clientPhoneSnapshot)}`;
    await prisma.notification.create({
      data: { type: "DANGER", title: `Mijoz olmadi - ${o.orderNumber}`, body: `Yetkazildi deb belgilangan, lekin mijoz «olmadim» dedi. ${who}`, link: `/buyurtmalar/${o.id}` },
    });
    notifyGroup(`🚨 <b>Diqqat! Mijoz olmadi</b>\n📦 ${num}\n👤 ${escape(who)}\n👉 Tezroq bog'laning!`);
    await answerCallbackQuery(tap.id, "Xabaringiz uchun rahmat");
    await editOrSend(chat, tap.message?.message_id, `❗ <b>${num}</b> - olmaganingiz menejerga bildirildi. Tez orada bog'lanamiz.`, {
      inline_keyboard: [[{ text: "✅ Endi oldim", callback_data: `confirm_receipt:${o.id}`, style: "success" }]],
    });
    return;
  }

  const upd = await prisma.order.updateMany({ where: { id: o.id, receiverConfirmedAt: null }, data: { receiverConfirmedAt: new Date() } });
  await answerCallbackQuery(tap.id, "Rahmat!");
  if (upd.count !== 1) return;
  // Tasdiqdan keyin joriy hisob shu xabarning o'zida - mijoz qarzini har safar ko'rib turadi
  const debt = o.clientId === p.party.id ? await clientDebt(prisma, p.party.id) : null;
  await editOrSend(
    chat,
    tap.message?.message_id,
    `✅ <b>${num}</b> - qabul qilingani tasdiqlandi. Rahmat!` + (debt && hasDebt(debt.byCurrency) ? `\n\n💳 Joriy qarzingiz: <b>${formatDebt(debt.byCurrency)}</b>` : "")
  );
  orderTouched(o.id);
}
