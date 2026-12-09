// Telegram Bot webhook - kelayotgan update'larni qabul qiladi.
// Setup: TELEGRAM_BOT_TOKEN va TELEGRAM_WEBHOOK_SECRET .env'da.
// Webhook o'rnatish: POST /api/telegram/setup

import { prisma } from "@/lib/prisma";
import { EFFECTIVE_PAYMENT_WHERE } from "@/lib/finance-core";
import {
  sendMessage,
  editMessageText,
  answerCallbackQuery,
  supplierKeyboard,
  clientKeyboard,
  driverKeyboard,
  contactRequestKeyboard,
  escape,
  isGroupConfigured,
  sendGroupMessage,
  downloadTelegramFile,
} from "@/lib/telegram";
import { transcribeAudio, isSttConfigured } from "@/lib/gemini";
import {
  HELP_TEXT,
  findStaffByTelegramId,
  handleFinanceCallback,
  hasAmountInText,
  looksFinancial,
  startFinanceDraft,
} from "@/lib/finance-voice";
import {
  startClientOrder,
  handleClientOrderText,
  handleClientOrderCallback,
  findClientByTelegramId,
} from "@/lib/telegram-client-order";
import { stagesFor } from "@/lib/state-machine";
import { orderStatusLabel } from "@/lib/labels";
import { NextResponse } from "next/server";
import type { OrderStatus } from "@prisma/client";

// Savdo (retail/wholesale) buyurtmalari "Yetkazilmoqda"ga, ishlab chiqarish
// buyurtmalari esa "Tayyor"ga yetganda haydovchiga topshiriladi - ikkala
// bosqich ham "hali yetkazilmagan, lekin haydovchiga tayyor" degani.
const ACTIVE_DELIVERY_STATUSES: OrderStatus[] = ["YETKAZILMOQDA", "READY"];
const DELIVERED_STATUSES: OrderStatus[] = ["YAKUNLANDI", "DELIVERED"];

// Aniq GPS koordinata bazada yo'q - "Manzil" oddiy matn maydoni. Agar shu
// maydonga tayyor Google Maps (yoki boshqa) havola qo'yilgan bo'lsa (masalan,
// mijoz Telegram'da joylashuvini yuborgan, sotuvchi o'sha havolani nusxalab
// shu yerga qo'ygan bo'lsa) - uni o'zgartirmasdan ishlatamiz, chunki u aniq
// nuqtaga ishora qiladi. Aks holda matn bo'yicha Maps qidiruviga tushamiz.
function mapsLink(address: string): string {
  const trimmed = address.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://maps.google.com/?q=${encodeURIComponent(address)}`;
}

interface TelegramMessage {
  message_id: number;
  from?: {
    id: number;
    first_name?: string;
    username?: string;
  };
  chat: {
    id: number;
    type: string;
  };
  text?: string;
  contact?: {
    phone_number: string;
    first_name?: string;
    last_name?: string;
    user_id?: number;
  };
  voice?: {
    file_id: string;
    duration: number;
    mime_type?: string;
    file_size?: number;
  };
}

interface Update {
  update_id: number;
  message?: TelegramMessage;
  callback_query?: {
    id: string;
    from: { id: number };
    data?: string;
    message?: TelegramMessage;
  };
}

// Foydalanuvchini Telegram ID bo'yicha topadi - bazada to'g'ridan-to'g'ri
// (metadata.telegram_id). Oldin birinchi 200 ta kontragent olinib, ular
// ichidan qidirilardi: kontragentlar 200 dan oshgach, yangi qo'shilganlar
// botga kirgandan keyin ham "avval /start" xatosini olardi. Bir nechta
// yozuv mos kelsa - eng oxirgi yangilangani (ya'ni hozirgina /start
// qilib bog'langani) olinadi.
async function findByTelegramId(tgId: number, type?: "OTHER") {
  return prisma.counterparty.findFirst({
    where: {
      deletedAt: null,
      ...(type ? { type } : {}),
      metadata: { path: ["telegram_id"], equals: tgId },
    },
    orderBy: { updatedAt: "desc" },
  });
}

function normalizePhone(s: string): string {
  return s.replace(/\D/g, "").replace(/^998/, "+998");
}

// Telegram klaviaturasi qurilmada saqlanib qoladi - bot yangilansa ham,
// bot yangi reply_markup yubormaguncha eski tugmalar ko'rinib turadi.
// Shuning uchun har bir javobga joriy rolga mos klaviaturani qayta
// biriktiramiz - shu bilan u o'z-o'zidan yangilanib boradi.
function keyboardFor(type: string) {
  if (type === "SUPPLIER") return supplierKeyboard;
  if (type === "CLIENT") return clientKeyboard;
  if (type === "OTHER") return driverKeyboard;
  return undefined;
}

async function findRoleByPhone(phone: string): Promise<{
  role: "SUPPLIER" | "CLIENT" | "DRIVER" | "UNKNOWN";
  counterparty?: { id: string; name: string; type: string };
} | null> {
  const norm = normalizePhone(phone);
  const candidates = [phone, norm, norm.replace("+", "")];

  const cp = await prisma.counterparty.findFirst({
    where: {
      OR: candidates.flatMap((p) => [
        { phone: { contains: p } },
        { phone2: { contains: p } },
      ]),
      deletedAt: null,
    },
  });

  if (!cp) return { role: "UNKNOWN" };

  if (cp.type === "SUPPLIER") return { role: "SUPPLIER", counterparty: cp };
  if (cp.type === "CLIENT") return { role: "CLIENT", counterparty: cp };
  // OTHER type used for drivers in seed
  if (cp.name.toLowerCase().includes("haydovchi") || cp.type === "OTHER")
    return { role: "DRIVER", counterparty: cp };
  return { role: "UNKNOWN", counterparty: cp };
}

async function handleStart(chatId: number, fromName: string) {
  await sendMessage(
    chatId,
    `Assalomu alaykum, <b>${escape(fromName)}</b>!\n\n` +
      `Bu <b>OneShop ERP</b> boti.\n` +
      `Sizni tanish uchun telefon raqamingizni yuboring.`,
    { reply_markup: contactRequestKeyboard }
  );
}

async function handleContact(msg: TelegramMessage) {
  if (!msg.contact) return;
  const phone = msg.contact.phone_number;
  const found = await findRoleByPhone(phone);

  if (!found || found.role === "UNKNOWN") {
    await sendMessage(
      msg.chat.id,
      `Kechirasiz, sizni bazadan topa olmadim.\n` +
        `Telefon: <code>${escape(phone)}</code>\n\n` +
        `Iltimos, bosh ofis bilan bog'laning: <b>+998 71 200 00 00</b>`,
      { reply_markup: { remove_keyboard: true } }
    );
    return;
  }

  // Save telegram_id to counterparty metadata for future use
  if (found.counterparty && msg.from?.id) {
    await prisma.counterparty.update({
      where: { id: found.counterparty.id },
      data: {
        metadata: {
          telegram_id: msg.from.id,
          telegram_username: msg.from.username,
        },
      },
    });
  }

  if (found.role === "SUPPLIER") {
    await sendMessage(
      msg.chat.id,
      `✅ Sizni topdim - <b>${escape(found.counterparty!.name)}</b>\n\n` +
        `Siz <b>ta'minotchi</b>siz.`,
      { reply_markup: supplierKeyboard }
    );
  } else if (found.role === "CLIENT") {
    await sendMessage(
      msg.chat.id,
      `✅ Sizni topdim - <b>${escape(found.counterparty!.name)}</b>\n\n` +
        `Xush kelibsiz, aziz mijoz!`,
      { reply_markup: clientKeyboard }
    );
  } else if (found.role === "DRIVER") {
    await sendMessage(
      msg.chat.id,
      `✅ Sizni topdim - <b>${escape(found.counterparty!.name)}</b>\n\n` +
        `Siz <b>haydovchi</b>siz.`,
      { reply_markup: driverKeyboard }
    );
  }
}

interface DriverOrClientMeta {
  telegram_id?: number;
  telegram_username?: string;
  awaiting_order_request?: boolean;
}

// Menyu tugmalarining matni - erkin matn kutilayotganda ham, foydalanuvchi
// tugma bossa, buni "buyurtma matni" deb noto'g'ri qabul qilib qo'ymaslik
// uchun ro'yxat.
const MENU_BUTTON_HINTS = [
  "Buyurtmalarim",
  "Qarzim",
  "Yangi buyurtma",
  "Menejer bilan",
  "Bosh ofis",
  "Rahbariyat",
  "Bugungi",
  "yetkazish",
  "Yetkazdim",
  "Yo'l kira",
  "Yol kira",
];

async function handleVoice(msg: TelegramMessage) {
  const chatId = msg.chat.id;
  if (!msg.voice) return;

  const user = msg.from ? await findByTelegramId(msg.from.id) : null;

  // Tizim xodimi (User.telegramChatId): ovozli kirim-chiqim. Kontragent bo'lmasa har doim,
  // bo'lsa faqat matn moliyaviy ko'ringanda (mijoz/haydovchi oqimini buzmaslik uchun).
  const staff = msg.from && msg.chat.type === "private" ? await findStaffByTelegramId(msg.from.id) : null;
  if (staff) {
    if (msg.voice.duration > 120 || (msg.voice.file_size ?? 0) > 5 * 1024 * 1024) {
      await sendMessage(chatId, "Ovozli xabar juda uzun. Iltimos, 2 daqiqadan qisqa qilib yuboring.");
      return;
    }
    if (!isSttConfigured()) {
      await sendMessage(chatId, "Hozircha ovozli xabarlar qabul qilinmaydi - iltimos, matn qilib yozing.");
      return;
    }
    try {
      const audio = await downloadTelegramFile(msg.voice.file_id);
      const transcript = await transcribeAudio(audio, msg.voice.mime_type ?? "audio/ogg");
      if (!user || looksFinancial(transcript)) {
        await sendMessage(chatId, `🎙 Eshitib oldim:\n<i>"${escape(transcript)}"</i>`);
        await startFinanceDraft(chatId, staff, transcript, "voice");
        return;
      }
      await sendMessage(chatId, `🎙 Eshitib oldim:\n<i>"${escape(transcript)}"</i>`);
      await handleText(msg, transcript);
    } catch (e) {
      console.error("[Telegram webhook] ovozli kirim-chiqimda xato:", e);
      await sendMessage(chatId, "Kechirasiz, ovozli xabarni tushunolmadim - iltimos, matn qilib yozing.");
    }
    return;
  }

  if (!user) {
    await sendMessage(chatId, "Iltimos, avval /start orqali tanishuv.", {
      reply_markup: contactRequestKeyboard,
    });
    return;
  }

  if (!isSttConfigured()) {
    await sendMessage(
      chatId,
      "Kechirasiz, hozircha ovozli xabarlar qabul qilinmaydi - iltimos, matn qilib yozing.",
      { reply_markup: keyboardFor(user.type) }
    );
    return;
  }

  try {
    const audio = await downloadTelegramFile(msg.voice.file_id);
    const transcript = await transcribeAudio(
      audio,
      msg.voice.mime_type ?? "audio/ogg"
    );
    await sendMessage(
      chatId,
      `🎙 Eshitib oldim:\n<i>"${escape(transcript)}"</i>`
    );
    await handleText(msg, transcript);
  } catch (e) {
    console.error("[Telegram webhook] ovozli xabarni o'girishda xato:", e);
    await sendMessage(
      chatId,
      "Kechirasiz, ovozli xabarni tushunolmadim - iltimos, matn qilib yozing.",
      { reply_markup: keyboardFor(user.type) }
    );
  }
}

async function handleText(msg: TelegramMessage, overrideText?: string) {
  // overrideText - ovozli xabar Gemini orqali matnga o'girilganda shu yerdan
  // keladi (handleVoice), aks holda foydalanuvchi yozgan matnning o'zi.
  const text = overrideText ?? msg.text ?? "";
  const chatId = msg.chat.id;

  // Find who this user is by their telegram_id
  const user = msg.from ? await findByTelegramId(msg.from.id) : null;

  // Tizim xodimi: matnli kirim-chiqim (ovozdan kelgan matn handleVoice'da alohida ishlanadi)
  if (!overrideText && msg.from && msg.chat.type === "private") {
    const staff = await findStaffByTelegramId(msg.from.id);
    if (staff && (!user || looksFinancial(text))) {
      if (text.startsWith("/start") || text.startsWith("/yordam") || text.startsWith("/help")) {
        await sendMessage(chatId, `Salom, ${escape(staff.name)}!\n\n${HELP_TEXT}`);
        return;
      }
      if (!user && !hasAmountInText(text)) {
        await sendMessage(chatId, HELP_TEXT);
        return;
      }
      await startFinanceDraft(chatId, staff, text, "text");
      return;
    }
  }

  if (!user) {
    if (text.startsWith("/start")) {
      await handleStart(chatId, msg.from?.first_name ?? "mijoz");
      return;
    }
    await sendMessage(
      chatId,
      "Iltimos, avval /start orqali tanishuv.",
      { reply_markup: contactRequestKeyboard }
    );
    return;
  }

  const kb = keyboardFor(user.type);
  const meta = (user.metadata as DriverOrClientMeta | null) ?? {};

  // Katalog orqali buyurtma berish jarayonida yozilgan matn (miqdor / manzil).
  if (
    user.type === "CLIENT" &&
    !MENU_BUTTON_HINTS.some((h) => text.includes(h)) &&
    (await handleClientOrderText(chatId, user, text))
  ) {
    return;
  }

  // Mijoz "📦 Yangi buyurtma"ni bosgandan keyin yuborgan KEYINGI erkin
  // matn - bu uning so'rovi. Menyu tugmasi bosilsa (masalan fikridan
  // qaytib "Buyurtmalarim"ni bossa), buni so'rov deb hisoblamaymiz.
  if (
    user.type === "CLIENT" &&
    meta.awaiting_order_request &&
    !MENU_BUTTON_HINTS.some((h) => text.includes(h))
  ) {
    await prisma.counterparty.update({
      where: { id: user.id },
      data: { metadata: { ...meta, awaiting_order_request: false } },
    });
    await prisma.notification.create({
      data: {
        type: "INFO",
        title: `🆕 Yangi buyurtma so'rovi - ${user.name}`,
        body: text,
        link: `/mijozlar/${user.id}`,
      },
    });
    await prisma.counterpartyNote.create({
      data: {
        counterpartyId: user.id,
        text: `[Telegram bot - Yangi buyurtma so'rovi]\n${text}`,
      },
    });
    await sendMessage(
      chatId,
      "✅ So'rovingiz qabul qilindi!\n\nTez orada menejerlarimiz siz bilan " +
        "bog'lanib, buyurtmangizni rasmiylashtirishadi.",
      { reply_markup: kb }
    );
    await sendGroupMessage(
      `🆕 <b>Yangi buyurtma so'rovi</b> - ${escape(user.name)}\n${escape(text)}`
    ).catch(() => {});
    return;
  }

  if (
    text.includes("Bosh ofis") ||
    text.includes("Rahbariyat") ||
    text.includes("Menejer bilan")
  ) {
    await sendMessage(chatId, "☎️ Bosh ofis: <b>+998 71 200 00 00</b>", {
      reply_markup: kb,
    });
    return;
  }

  // Route by role
  if (user.type === "SUPPLIER") {
    if (text.includes("Hisob-kitob") || text.includes("Qarzim")) {
      const balance = user.balanceValue;
      await sendMessage(
        chatId,
        `<b>${escape(user.name)}</b>\n\n` +
          `Sizga qarzimiz: <b>${Math.abs(balance).toLocaleString("ru-RU")} ${user.balanceCurrency}</b>` +
          (balance >= 0 ? " (biz qarzdormiz)" : " (siz qarzdorsiz)"),
        { reply_markup: kb }
      );
      return;
    }
    if (text.includes("To'lovlar tarixi")) {
      const payments = await prisma.payment.findMany({
        where: { counterpartyId: user.id, ...EFFECTIVE_PAYMENT_WHERE },
        orderBy: { date: "desc" },
        take: 10,
      });
      if (payments.length === 0) {
        await sendMessage(chatId, "Hozircha to'lovlar tarixi yo'q", {
          reply_markup: kb,
        });
        return;
      }
      const lines = payments
        .map((p) => {
          const isOut = p.type === "CASH_OUT" || p.type === "BANK_OUT";
          const d = new Date(p.date).toLocaleDateString("ru-RU");
          return `${isOut ? "➖" : "➕"} ${d} - ${p.amount.toLocaleString("ru-RU")} ${p.currency}` +
            (p.description ? ` (${escape(p.description)})` : "");
        })
        .join("\n");
      await sendMessage(
        chatId,
        `<b>${escape(user.name)} - to'lovlar tarixi</b>\n\n${lines}`,
        { reply_markup: kb }
      );
      return;
    }
  }

  if (user.type === "CLIENT") {
    if (text.includes("Yangi buyurtma")) {
      // Katalogdan tanlash → savat → manzil → tasdiq (telegram-client-order.ts).
      // Katalogda yo'q narsa uchun u yerda "✍️ Matn bilan yozish" tugmasi bor.
      await startClientOrder(chatId, user);
      return;
    }
    if (text.includes("Buyurtmalarim")) {
      const orders = await prisma.order.findMany({
        where: { clientId: user.id },
        take: 5,
        orderBy: { createdAt: "desc" },
      });
      if (orders.length === 0)
        return sendMessage(chatId, "Buyurtmalar yo'q", { reply_markup: kb });
      const lines = orders
        .map(
          (o) =>
            `📋 ${escape(o.orderNumber)} - ${orderStatusLabel[o.status]} -${(o.agreedAmount ?? 0).toLocaleString("ru-RU")} ${o.orderCurrency}`
        )
        .join("\n");
      await sendMessage(chatId, `<b>Buyurtmalaringiz:</b>\n${lines}`, {
        reply_markup: kb,
      });
      return;
    }
    if (text.includes("Qarzim")) {
      const orders = await prisma.order.aggregate({
        where: { clientId: user.id, status: { not: "CANCELLED" } },
        _sum: { agreedAmount: true, paidAmount: true },
      });
      const debt =
        (orders._sum.agreedAmount ?? 0) - (orders._sum.paidAmount ?? 0);
      await sendMessage(
        chatId,
        `<b>${escape(user.name)}</b>\n\n` +
          (debt > 0
            ? `Qarzingiz: <b>${debt.toLocaleString("ru-RU")} ${user.balanceCurrency}</b>`
            : `Qarzingiz yo'q ✓`),
        { reply_markup: kb }
      );
      return;
    }
  }

  if (user.type === "OTHER") {
    if (text.includes("Bugungi") || text.includes("yetkazish")) {
      await sendDeliveryList(chatId, user, kb);
      return;
    }

    if (text.includes("Yetkazdim")) {
      await sendMessage(
        chatId,
        "Qaysi buyurtmani yetkazganingizni belgilash uchun " +
          "«📋 Bugungi yetkazishlar»ni oching - har bir buyurtma tagida " +
          "o'zining «✅ Yetkazdim» tugmasi bor.",
        { reply_markup: kb }
      );
      return;
    }

    if (text.includes("Yo'l kira") || text.includes("Yol kira")) {
      const driverPhoneNorm = normalizePhone(user.phone ?? "");
      const recent = await prisma.order.findMany({
        where: {
          status: { in: [...ACTIVE_DELIVERY_STATUSES, ...DELIVERED_STATUSES] },
          driverPhone: { not: null },
        },
        orderBy: { updatedAt: "desc" },
        take: 100,
      });
      const mine = recent.filter(
        (o) => o.driverPhone && normalizePhone(o.driverPhone) === driverPhoneNorm
      );
      if (mine.length === 0)
        return sendMessage(chatId, "Sizga biriktirilgan yo'l kira topilmadi", {
          reply_markup: kb,
        });

      const total = mine.reduce((s, o) => s + (o.deliveryCost ?? 0), 0);
      const paid = mine
        .filter((o) => o.deliveryPaidAt)
        .reduce((s, o) => s + (o.deliveryCost ?? 0), 0);
      const unpaid = total - paid;
      const lines = mine
        .slice(0, 10)
        .map(
          (o) =>
            `${o.deliveryPaidAt ? "✅" : "⏳"} ${escape(o.orderNumber)} - ${(o.deliveryCost ?? 0).toLocaleString("ru-RU")} so'm` +
            (o.deliveryPaidAt ? "" : " (to'lanmagan)")
        )
        .join("\n");
      await sendMessage(
        chatId,
        `<b>Yo'l kira hisobingiz</b>\n\n` +
          `Jami belgilangan: <b>${total.toLocaleString("ru-RU")} so'm</b>\n` +
          `To'langan: ${paid.toLocaleString("ru-RU")} so'm\n` +
          `Qolgan (to'lanmagan): <b>${unpaid.toLocaleString("ru-RU")} so'm</b>\n\n` +
          `${lines}`,
        { reply_markup: kb }
      );
      return;
    }
  }

  await sendMessage(chatId, "Menyudan tanlang.", { reply_markup: kb });
}

async function sendDeliveryList(
  chatId: number,
  driver: { phone: string | null },
  kb?: ReturnType<typeof keyboardFor>
) {
  // Faqat SHU haydovchiga biriktirilgan yetkazishlar - telefon bo'yicha.
  // Sana filtri qo'llanilmaydi: yetkazish kechikkan bo'lsa ham (rejalashtirilgan
  // sana o'tib ketgan bo'lsa ham), u hali "Yetkazilmoqda" holatida ekan -
  // botdan g'oyib bo'lmasligi kerak.
  const driverPhoneNorm = normalizePhone(driver.phone ?? "");
  const allActive = await prisma.order.findMany({
    where: { status: { in: ACTIVE_DELIVERY_STATUSES } },
    orderBy: [{ expectedDeliveryDate: "asc" }],
    take: 50,
    include: { client: true },
  });
  const orders = allActive.filter(
    (o) => o.driverPhone && normalizePhone(o.driverPhone) === driverPhoneNorm
  );
  if (orders.length === 0) {
    await sendMessage(chatId, "Sizga biriktirilgan yetkazishlar yo'q", {
      reply_markup: kb,
    });
    return;
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  await sendMessage(chatId, `<b>Yetkazishlaringiz (${orders.length}):</b>`, {
    reply_markup: kb,
  });

  // Har bir buyurtma - alohida xabar, o'zining "Yetkazdim" tugmasi bilan
  // (bitta umumiy tugma qaysi buyurtmaga tegishli ekanini bildirmasdi).
  for (const o of orders) {
    const overdue = o.expectedDeliveryDate && o.expectedDeliveryDate < today;
    const address = o.deliveryAddress || "-";
    const text =
      `${overdue ? "⚠️ KECHIKMOQDA" : "🚚"} <b>${escape(o.orderNumber)}</b>\n` +
      `👤 ${escape(o.client?.name ?? "-")}\n` +
      `📍 <a href="${mapsLink(address)}">${escape(address)}</a>\n` +
      `📱 ${escape(o.client?.phone ?? "-")}`;
    await sendMessage(chatId, text, {
      reply_markup: {
        inline_keyboard: [
          [{ text: "✅ Yetkazdim", callback_data: `deliver:${o.id}` }],
        ],
      },
    });
  }
}

async function handleCallback(query: NonNullable<Update["callback_query"]>) {
  const data = query.data ?? "";

  // Kirim-chiqim qoralamasi tugmalari ("fd:...")
  if (data.startsWith("fd:")) {
    await handleFinanceCallback(query);
    return;
  }

  // Mijozning katalog orqali buyurtma berish tugmalari ("co:..."). Faqat
  // CLIENT roli; boshqa rollarning tugmalariga tegmaydi.
  if (data.startsWith("co:")) {
    const client = await findClientByTelegramId(query.from.id);
    if (!client) {
      await answerCallbackQuery(query.id, "Siz mijoz sifatida topilmadingiz");
      return;
    }
    await handleClientOrderCallback(query, client);
    return;
  }

  const [action, orderId] = data.split(":");

  if (action === "confirm_receipt" || action === "deny_receipt") {
    await handleReceiptCallback(query, orderId, action === "confirm_receipt");
    return;
  }

  if (action !== "deliver" || !orderId) {
    await answerCallbackQuery(query.id);
    return;
  }

  const driver = await findByTelegramId(query.from.id, "OTHER");
  if (!driver) {
    await answerCallbackQuery(query.id, "Siz haydovchi sifatida topilmadingiz");
    return;
  }

  const order = await prisma.order.findUnique({ where: { id: orderId } });
  const driverPhoneNorm = normalizePhone(driver.phone ?? "");
  if (
    !order ||
    !order.driverPhone ||
    normalizePhone(order.driverPhone) !== driverPhoneNorm
  ) {
    await answerCallbackQuery(query.id, "Bu buyurtma sizga tegishli emas");
    return;
  }
  if (!ACTIVE_DELIVERY_STATUSES.includes(order.status)) {
    await answerCallbackQuery(query.id, "Bu buyurtma allaqachon yakunlangan");
    return;
  }

  // Savdo buyurtmasi uchun keyingi bosqich "Yakunlandi", ishlab chiqarish
  // buyurtmasi uchun "Yetkazildi" - ikkalasi ham o'sha pipeline'ning
  // "topshirildi" bosqichi, shuning uchun holat grafigidan olinadi.
  const flow = stagesFor(order.type);
  const nextStatus = flow[flow.indexOf(order.status) + 1] as OrderStatus;

  await prisma.$transaction([
    prisma.order.update({
      where: { id: orderId },
      data: { status: nextStatus, deliveredAt: new Date() },
    }),
    prisma.orderStatusHistory.create({
      data: {
        orderId,
        fromStatus: order.status,
        toStatus: nextStatus,
        changedById: `telegram:${driver.id}`,
        reason: "Haydovchi botda \"Yetkazdim\" tugmasini bosdi",
      },
    }),
  ]);

  await answerCallbackQuery(query.id, "✅ Yetkazildi deb belgilandi!");
  if (query.message) {
    await editMessageText(
      query.message.chat.id,
      query.message.message_id,
      `✅ <b>YETKAZILDI</b> - ${escape(order.orderNumber)}`,
      { reply_markup: { inline_keyboard: [] } }
    );
  }
  await sendGroupMessage(
    `🚚✅ <b>Yetkazib berildi!</b>\n` +
      `📦 ${escape(order.orderNumber)}\n` +
      `👤 ${escape(order.clientNameSnapshot ?? "-")} - ${escape(order.clientPhoneSnapshot ?? "-")}\n` +
      `🧑‍✈️ ${escape(driver.name)}`
  ).catch(() => {});

  // Qabul qiluvchi ham botdan foydalansa (telefon raqami orqali topilsa) -
  // undan "oldingizmi?" deb so'raladi. Topilmasa (u bot bilan tanishmagan),
  // jim o'tkazib yuboriladi - haydovchi tomonidan belgilangani yetarli.
  if (order.receiverPhone) {
    const receiverPhoneNorm = normalizePhone(order.receiverPhone);
    const receiver = await prisma.counterparty.findFirst({
      where: {
        deletedAt: null,
        OR: [
          { phone: { contains: receiverPhoneNorm } },
          { phone2: { contains: receiverPhoneNorm } },
        ],
      },
    });
    const receiverTelegramId = (
      receiver?.metadata as { telegram_id?: number } | null
    )?.telegram_id;
    if (receiverTelegramId) {
      await sendMessage(
        receiverTelegramId,
        `📦 <b>${escape(order.orderNumber)}</b> yetkazildi.\n\nOldingizmi?`,
        {
          reply_markup: {
            inline_keyboard: [
              [
                { text: "✅ Ha, oldim", callback_data: `confirm_receipt:${orderId}` },
                { text: "❌ Yo'q", callback_data: `deny_receipt:${orderId}` },
              ],
            ],
          },
        }
      ).catch(() => {});
    }
  }
}

async function handleReceiptCallback(
  query: NonNullable<Update["callback_query"]>,
  orderId: string | undefined,
  confirmed: boolean
) {
  if (!orderId) {
    await answerCallbackQuery(query.id);
    return;
  }
  const order = await prisma.order.findUnique({ where: { id: orderId } });
  if (!order) {
    await answerCallbackQuery(query.id, "Buyurtma topilmadi");
    return;
  }

  if (!confirmed) {
    await answerCallbackQuery(query.id, "Xabaringiz uchun rahmat");
    if (query.message) {
      await editMessageText(
        query.message.chat.id,
        query.message.message_id,
        `❌ <b>${escape(order.orderNumber)}</b> - qabul qilinmagani bildirildi`,
        { reply_markup: { inline_keyboard: [] } }
      );
    }
    await sendGroupMessage(
      `🚨 <b>Diqqat! Mijoz olmadi</b>\n` +
        `📦 ${escape(order.orderNumber)}\n` +
        `👤 ${escape(order.clientNameSnapshot ?? "-")} - ${escape(order.clientPhoneSnapshot ?? order.receiverPhone ?? "-")}\n` +
        `👉 Tezroq bog'laning!`
    ).catch(() => {});
    return;
  }

  await prisma.order.update({
    where: { id: orderId },
    data: { receiverConfirmedAt: new Date() },
  });

  await answerCallbackQuery(query.id, "✅ Rahmat!");
  if (query.message) {
    await editMessageText(
      query.message.chat.id,
      query.message.message_id,
      `✅ <b>${escape(order.orderNumber)}</b> - qabul qilingani tasdiqlandi. Rahmat!`,
      { reply_markup: { inline_keyboard: [] } }
    );
  }

  // Meeting'da aytilganidek - tasdiqlagandan keyin joriy hisob-kitob
  // (schyot) yuboriladi, toki mijoz qarzini har safar eslab tursin.
  if (order.clientId) {
    const debtAgg = await prisma.order.aggregate({
      where: { clientId: order.clientId, status: { not: "CANCELLED" } },
      _sum: { agreedAmount: true, paidAmount: true },
    });
    const debt =
      (debtAgg._sum.agreedAmount ?? 0) - (debtAgg._sum.paidAmount ?? 0);
    if (debt > 0 && query.message) {
      await sendMessage(
        query.message.chat.id,
        `<b>Hisobingiz</b>\n\n` +
          `Joriy qarzingiz: <b>${debt.toLocaleString("ru-RU")} ${order.orderCurrency}</b>`
      ).catch(() => {});
    }
  }
}

// Oxirgi update_id'lar (Telegram qayta yuborishidan himoya). Bitta nusxada ishlaydi.
const recentUpdates = new Map<number, number>();
function seenUpdate(id: number): boolean {
  const now = Date.now();
  for (const [k, ts] of recentUpdates) if (now - ts > 10 * 60_000) recentUpdates.delete(k);
  if (recentUpdates.has(id)) return true;
  recentUpdates.set(id, now);
  return false;
}

export async function POST(req: Request) {
  // Verify webhook secret (if set)
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (secret) {
    const provided = req.headers.get("x-telegram-bot-api-secret-token");
    if (provided !== secret) {
      return NextResponse.json({ ok: false }, { status: 401 });
    }
  }

  try {
    const update: Update = await req.json();

    // Telegram javob kechiksa shu update'ni qayta yuboradi: ikki marta ishlamaslik uchun
    if (seenUpdate(update.update_id)) return NextResponse.json({ ok: true, duplicate: true });

    // Guruh ID'sini topish rejimi: TELEGRAM_GROUP_CHAT_ID hali sozlanmagan
    // bo'lsa, bot qo'shilgan har qanday guruh/superguruhdagi xabarga o'sha
    // guruhning ID'sini javob qilib yozadi - shuni nusxalab, .env'ga
    // GROUP_CHAT_ID sifatida saqlash kifoya. Sozlangandan keyin bu bloк
    // ishlamay qoladi (jim, spam qilmaydi).
    const chatType = update.message?.chat.type;
    if (
      !isGroupConfigured() &&
      update.message &&
      (chatType === "group" || chatType === "supergroup")
    ) {
      await sendMessage(
        update.message.chat.id,
        `🆔 Bu guruhning ID'si: <code>${update.message.chat.id}</code>\n\n` +
          `Buni nusxalab, botni sozlagan odamga yuboring.`
      );
      return NextResponse.json({ ok: true });
    }

    if (update.message?.contact) {
      await handleContact(update.message);
    } else if (update.message?.voice) {
      await handleVoice(update.message);
    } else if (update.message?.text) {
      await handleText(update.message);
    } else if (update.callback_query) {
      await handleCallback(update.callback_query);
    }

    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("[Telegram webhook]", e);
    // Always return 200 to Telegram so it doesn't retry
    return NextResponse.json({ ok: false, error: String(e) });
  }
}

export async function GET() {
  // Health check
  const { isTelegramConfigured } = await import("@/lib/telegram");
  return NextResponse.json({
    configured: isTelegramConfigured(),
    webhook: "/api/telegram/webhook",
  });
}
