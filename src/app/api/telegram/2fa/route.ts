import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { escapeHtml, phoneKey, sameHash, tgAnswerCallback, tgCall, webhookSecret } from "@/lib/two-factor";
import { LINK_REPLY, continueLoginAfterLink, handleNotMe, handleStartToken, linkChat, type TgCallback } from "@/lib/security/service";

/**
 * Ikki bosqichli kirish boti (@mardonbek_2fa_bot) webhook'i. Buyurtma boti
 * (/api/telegram/webhook) bilan aloqasi yo'q.
 *  - /start <token>: kirish sahifasi / profildan bir martalik havola.
 *  - /start: yuboruvchining @username'i xodim kartasidagi Telegram bilan
 *    mos kelsa - darhol ulanadi; aks holda "telefon raqamni yuborish" tugmasi.
 *  - contact (faqat o'z raqami): xodim kartasidagi telefon bilan solishtiriladi.
 *  - callback "nm:<eventId>": "Bu men emasman" - hamma joydan chiqarish + blok.
 *  - guruhda /chatid: chat id (TWO_FA_GROUP_CHAT_ID uchun).
 * Bitta Telegram - bitta xodim; ulangan Telegram ustidan yozilmaydi.
 */

type TgUser = { id: number; username?: string; first_name?: string };
type TgMessage = {
  chat: { id: number; type: string };
  from?: TgUser;
  text?: string;
  contact?: { phone_number: string; user_id?: number };
};

const shareKeyboard = {
  keyboard: [[{ text: "Telefon raqamni yuborish", request_contact: true }]],
  resize_keyboard: true,
  one_time_keyboard: true,
};

/** "@ali", "t.me/ali", "https://t.me/ali" -> "ali" */
function tgHandle(v: string | null | undefined) {
  return (v ?? "")
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/^t\.me\//i, "")
    .replace(/^@/, "")
    .toLowerCase();
}

/** Web'ga kiradigan faol xodimlar va ularning kartasidagi telefon / Telegram */
async function staffContacts() {
  const users = await prisma.user.findMany({
    where: { isActive: true, role: { notIn: ["TAMINOTCHI", "MIJOZ", "HAYDOVCHI"] } },
    select: { id: true, name: true, employee: { select: { counterparty: { select: { phone: true, phone2: true, telegram: true } } } } },
  });
  return users.map((u) => ({
    id: u.id,
    name: u.name,
    phones: [u.employee?.counterparty.phone, u.employee?.counterparty.phone2].map(phoneKey).filter(Boolean),
    handle: tgHandle(u.employee?.counterparty.telegram),
  }));
}

async function link(chatId: number, userId: string, name: string) {
  const outcome = await linkChat(userId, String(chatId));
  if (outcome !== "ok") {
    await tgCall("sendMessage", { chat_id: chatId, text: LINK_REPLY[outcome], reply_markup: { remove_keyboard: true } });
    return;
  }
  await tgCall("sendMessage", {
    chat_id: chatId,
    text: `✅ Tayyor, ${escapeHtml(name)}. Endi OneShop ERP tizimiga kirishda kod shu yerga keladi.`,
    parse_mode: "HTML",
    reply_markup: { remove_keyboard: true },
  });
  // Kirish "Telegramni ulash" bosqichida kutib turgan bo'lsa - kodni hozir yuboramiz
  await continueLoginAfterLink(userId, String(chatId));
}

export async function POST(req: Request) {
  const secret = webhookSecret();
  if (!secret || !sameHash(req.headers.get("x-telegram-bot-api-secret-token") ?? "", secret)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  const update = (await req.json().catch(() => null)) as { message?: TgMessage; callback_query?: TgCallback } | null;

  const cb = update?.callback_query;
  if (cb) {
    if (cb.data?.startsWith("nm:")) await handleNotMe(cb, cb.data.slice(3));
    else await tgAnswerCallback(cb.id, "Bu tugma eskirgan.");
    return NextResponse.json({ ok: true });
  }

  const msg = update?.message;
  if (!msg) return NextResponse.json({ ok: true });

  const chatId = msg.chat.id;
  const text = (msg.text ?? "").trim();

  if (msg.chat.type !== "private") {
    if (/^\/chatid(@\w+)?$/.test(text)) {
      await tgCall("sendMessage", { chat_id: chatId, text: `Chat ID: ${chatId}` });
    }
    return NextResponse.json({ ok: true });
  }

  if (msg.contact) {
    if (msg.contact.user_id !== msg.from?.id) {
      await tgCall("sendMessage", { chat_id: chatId, text: "Iltimos, o'zingizning raqamingizni tugma orqali yuboring." });
      return NextResponse.json({ ok: true });
    }
    const key = phoneKey(msg.contact.phone_number);
    const match = key ? (await staffContacts()).filter((u) => u.phones.includes(key)) : [];
    if (match.length === 1) {
      await link(chatId, match[0].id, match[0].name);
    } else {
      await tgCall("sendMessage", {
        chat_id: chatId,
        text: "Bu raqam OneShop ERP xodimlari ro'yxatida topilmadi. Rahbarga murojaat qiling: xodim kartangizga telefon raqamingizni yozib qo'ysin yoki tizimdagi «Telegramni ulash» havolasidan foydalaning.",
        reply_markup: { remove_keyboard: true },
      });
    }
    return NextResponse.json({ ok: true });
  }

  if (text.startsWith("/start")) {
    const payload = text.split(/\s+/, 2)[1];
    if (payload && (await handleStartToken(String(chatId), payload))) return NextResponse.json({ ok: true });
    const uname = msg.from?.username?.toLowerCase();
    if (uname) {
      const users = (await staffContacts()).filter((u) => u.handle === uname);
      if (users.length === 1) {
        await link(chatId, users[0].id, users[0].name);
        return NextResponse.json({ ok: true });
      }
    }
    await tgCall("sendMessage", {
      chat_id: chatId,
      text: "Assalomu alaykum! Bu OneShop ERP tizimiga kirish kodlari boti.\n\nHisobingizni ulash uchun pastdagi tugma orqali telefon raqamingizni yuboring yoki tizimdagi «Telegramni ulash» havolasini bosing.",
      reply_markup: shareKeyboard,
    });
    return NextResponse.json({ ok: true });
  }

  await tgCall("sendMessage", {
    chat_id: chatId,
    text: "Kirish kodlari shu yerga avtomatik keladi. Hisobni ulash uchun /start bosing.",
  });
  return NextResponse.json({ ok: true });
}
