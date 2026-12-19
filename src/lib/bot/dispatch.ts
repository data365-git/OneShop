// Telegram update -> kim yozdi -> qaysi bo'lim. Webhook route faqat shu yerga uzatadi.
import { prisma } from "@/lib/prisma";
import { formatPhone } from "@/lib/utils";
import { isSttConfigured, transcribeAudio } from "@/lib/gemini";
import { contextFromOptions, stopwatch } from "@/lib/voice-core";
import { transcribeAndParse } from "@/lib/voice-ai";
import { tashkentToday } from "@/lib/finance-core";
import { handleDailyReport, isDailyReportText } from "@/lib/daily-report";
import type { AiHints } from "@/lib/finance-voice-core";
import {
  HELP_TEXT,
  noWriteText,
  findStaffByTelegramId,
  handleDraftInput,
  handleFinanceCallback,
  hasAmountInText,
  looksFinancial,
  optionsForParse,
  sendAccounts,
  sendToday,
  startFinanceDraft,
  type StaffUser,
} from "@/lib/finance-voice";
import {
  handleCatalogQuery,
  handleClientLocation,
  handleClientOrderCallback,
  handleClientOrderText,
  startClientOrder,
} from "@/lib/telegram-client-order";
import {
  TelegramError,
  answerCallbackQuery,
  answerWidgetQuery,
  downloadTelegramFile,
  editMessageText,
  editOrSend,
  escape,
  isGroupConfigured,
  notifyGroup,
  sendMessage,
  sendTyping,
} from "@/lib/telegram";
import { findPerson, linkByPhone, metaOf, officePhone, patchMeta, type Person } from "./identity";
import { contactRequestKeyboard, intentOf, keyboardOf, staffKeyboard } from "./menus";
import { widgetSeen } from "./notify";
import {
  forwardToManagers,
  greet,
  handleDeliverTap,
  handleForwardTap,
  handleReceiptTap,
  handleRoleIntent,
  offerForward,
  type Tap,
} from "./roles";

interface From {
  id: number;
  first_name?: string;
  username?: string;
}
interface Message {
  message_id: number;
  from?: From;
  chat: { id: number; type: string };
  text?: string;
  caption?: string;
  contact?: { phone_number: string; user_id?: number };
  voice?: { file_id: string; duration: number; mime_type?: string; file_size?: number };
  location?: { latitude: number; longitude: number };
}
interface WidgetQuery {
  id: string;
  from: From;
  chat?: { id: number };
  message_id?: number;
  data: string;
}
export interface Update {
  update_id: number;
  message?: Message;
  callback_query?: Tap;
  widget_query?: WidgetQuery;
  my_chat_member?: { chat: { id: number; type: string }; new_chat_member?: { status: string } };
}

const MAX_VOICE_SEC = 120;
const MAX_VOICE_BYTES = 5 * 1024 * 1024;

// ── Navbat va takror ────────────────────────────────────────────

// Telegram javobni kutib qolsa shu update'ni qayta yuboradi - ikkinchisi ishlanmaydi
const seen = new Map<number, number>();
function isRepeat(id: number): boolean {
  const now = Date.now();
  if (seen.size > 2000) for (const [k, t] of seen) if (now - t > 3600_000) seen.delete(k);
  if (seen.has(id)) return true;
  seen.set(id, now);
  return false;
}

// Bitta odamning xabarlari ketma-ket ishlanadi: tez bosilgan ikki tugma savatni bir-birining
// ustidan yozib yubormaydi. Turli odamlar bir-birini kutmaydi.
const queues = new Map<number, Promise<void>>();
function inOrder(key: number, job: () => Promise<void>): Promise<void> {
  const run = (queues.get(key) ?? Promise.resolve()).then(job);
  queues.set(key, run);
  void run.finally(() => {
    if (queues.get(key) === run) queues.delete(key);
  });
  return run;
}

/** Ishni navbatga qo'yadi. Va'da hech qachon xato bilan tugamaydi: xato odamga ham, logga ham aytiladi. */
export function processUpdate(u: Update): Promise<void> {
  if (typeof u?.update_id !== "number" || isRepeat(u.update_id)) return Promise.resolve();
  const who = u.message?.from?.id ?? u.callback_query?.from.id ?? u.widget_query?.from.id ?? u.my_chat_member?.chat.id ?? 0;
  return inOrder(who, async () => {
    try {
      await route(u);
    } catch (e) {
      if (e instanceof TelegramError && e.unreachable) return;
      console.error("[bot] update ishlanmadi:", e);
      await apologize(u).catch(() => {});
    }
  });
}

async function apologize(u: Update) {
  const text = "Kechirasiz, texnik xatolik bo'ldi. Bir daqiqadan keyin qayta urinib ko'ring.";
  if (u.callback_query) {
    // Tugmaga javob allaqachon berilgan bo'lishi mumkin (oynacha chiqmaydi) - shuning uchun xabar ham yuboramiz
    await answerCallbackQuery(u.callback_query.id);
    await sendMessage(u.callback_query.message?.chat.id ?? u.callback_query.from.id, text);
    return;
  }
  if (u.widget_query) return answerWidgetQuery(u.widget_query.id, text);
  if (u.message?.chat.type === "private") await sendMessage(u.message.chat.id, text);
}

async function route(u: Update): Promise<void> {
  if (u.my_chat_member) {
    // Bot guruhga qo'shildi: guruh hali sozlanmagan bo'lsa ID'sini bir marta aytadi
    const { chat, new_chat_member } = u.my_chat_member;
    if (chat.type !== "private" && !isGroupConfigured() && /member|administrator/.test(new_chat_member?.status ?? "")) await sendChatId(chat.id);
    return;
  }
  if (u.widget_query) return onWidget(u.widget_query);
  if (u.callback_query) return onTap(u.callback_query);
  const m = u.message;
  if (!m?.from) return;
  if (m.chat.type !== "private") {
    // Guruhda oddiy suhbatga aralashmaydi: hech kimning qarzi guruhga chiqib ketmasin
    if (/^\/chatid(@\w+)?$/.test((m.text ?? "").trim())) await sendChatId(m.chat.id);
    return;
  }
  if (m.contact) return onContact(m, m.from);
  const [person, staff] = await Promise.all([findPerson(m.from.id), findStaffByTelegramId(m.from.id)]);
  if (m.voice) return onVoice(m, person, staff);
  if (m.location) return onLocation(m, person);
  const text = (m.text ?? m.caption ?? "").trim();
  if (text) return onText(m.chat.id, m.from, text, person, staff);
  if (!person && !staff) return askContact(m.chat.id, m.from);
  await sendMessage(m.chat.id, "Bu turdagi xabarni o'qiy olmayman. Iltimos, matn yoki ovozli xabar yuboring.", {
    reply_markup: person ? keyboardOf(person.role) : staffKeyboard,
  });
}

const sendChatId = (id: number) => sendMessage(id, `🆔 Bu guruhning ID raqami: <code>${id}</code>`);

// ── Tanishuv ────────────────────────────────────────────────────

const askContact = (chatId: number, from: From) =>
  sendMessage(
    chatId,
    `Assalomu alaykum${from.first_name ? `, <b>${escape(from.first_name)}</b>` : ""}!\n\nBu <b>OneShop</b> boti. Davom etish uchun pastdagi tugma orqali telefon raqamingizni yuboring 👇`,
    { reply_markup: contactRequestKeyboard }
  ).then(() => undefined);

async function onContact(m: Message, from: From) {
  // Faqat O'Z raqami: begona kontaktni yuborib birovning qarzini ko'rib bo'lmaydi
  if (m.contact!.user_id !== from.id) {
    await sendMessage(m.chat.id, "Iltimos, o'zingizning raqamingizni pastdagi tugma orqali yuboring 👇", { reply_markup: contactRequestKeyboard });
    return;
  }
  const res = await linkByPhone(from, m.contact!.phone_number);
  if (res.person) {
    await greet(m.chat.id, res.person);
    return;
  }
  if (res.staffCard) {
    await sendMessage(
      m.chat.id,
      "Siz xodimlar ro'yxatida borsiz. Kirim-chiqim yozish uchun ERPdagi profilingizda «Telegramni ulash»ni bosing, so'ng shu yerga qaytib yozing.",
      { reply_markup: { remove_keyboard: true } }
    );
    return;
  }
  const phone = await officePhone();
  await reportNewcomer(from, m.contact!.phone_number);
  await sendMessage(
    m.chat.id,
    "Raqamingiz ro'yxatimizda topilmadi, shuning uchun uni menejerga yubordik - tez orada siz bilan bog'lanadi.\n\n" +
      (phone ? `Shoshilinch bo'lsa: <b>${escape(formatPhone(phone))}</b>\n\n` : "") +
      "Ro'yxatga qo'shilgach, /start bosing.\n\n" +
      "Rahbar yoki xodim bo'lsangiz: ERPda <b>Sozlamalar → Telegram → «Telegramni ulash»</b> orqali ulang (telefon raqam kerak emas).",
    { reply_markup: { remove_keyboard: true } }
  );
}

/** Ro'yxatda yo'q odam o'z raqamini yubordi: bu yangi mijoz bo'lishi mumkin. Bir raqam - kuniga bitta xabar. */
async function reportNewcomer(from: From, rawPhone: string) {
  const phone = formatPhone(rawPhone);
  const title = `Botga yangi odam yozdi - ${phone}`;
  const since = new Date(Date.now() - 24 * 3600_000);
  if (await prisma.notification.findFirst({ where: { title, createdAt: { gte: since } }, select: { id: true } })) return;
  const name = [from.first_name, from.username ? `@${from.username}` : ""].filter(Boolean).join(", ").slice(0, 100) || "ism yo'q";
  await prisma.notification.create({ data: { type: "INFO", title, body: `${name}. Mijozlar ro'yxatiga qo'shsangiz, botdan foydalana oladi.`, link: "/mijozlar" } });
  notifyGroup(`👋 <b>Botga yangi odam yozdi</b>\n👤 ${escape(name)}\n📱 ${escape(phone)}\n\nMijozlarga qo'shsangiz, botdan foydalana oladi.`);
}

// ── Matn ────────────────────────────────────────────────────────

async function onText(chatId: number, from: From, text: string, person: Person | null, staff: StaffUser | null) {
  const intent = intentOf(text);

  // Kunlik hisobot: "Hisobot. Bozor. Savdo 5 million, kassa ..." (OS-126)
  if (staff && !intent && isDailyReportText(text)) return void (await handleDailyReport(chatId, staff, text, "text"));

  if (staff && intent) {
    if (intent === "accounts") return void (await sendAccounts(chatId, staff));
    if (intent === "today") return void (await sendToday(chatId, staff));
    if (!person) return void (await sendMessage(chatId, `Salom, <b>${escape(staff.name)}</b>!\n\n${staff.canWrite ? HELP_TEXT : noWriteText(staff)}`, { reply_markup: staffKeyboard }));
  }
  if (staff && !intent && (await handleDraftInput(chatId, staff, text))) return;

  if (person?.role === "CLIENT" && !intent && (await handleClientOrderText(chatId, person.party, text))) return;

  if (staff && !intent && (!person || looksFinancial(text))) {
    if (!staff.canWrite) return void (await sendMessage(chatId, noWriteText(staff), { reply_markup: person ? keyboardOf(person.role) : staffKeyboard }));
    if (!hasAmountInText(text)) {
      return void (await sendMessage(chatId, `Summani topolmadim.\n\n${HELP_TEXT}`, { reply_markup: staffKeyboard }));
    }
    sendTyping(chatId);
    return startFinanceDraft(chatId, staff, text, "text");
  }

  if (!person) return askContact(chatId, from);

  if (intent) {
    if (person.role === "CLIENT") {
      if (metaOf(person.party).awaiting_order_request) await patchMeta(person.party.id, { awaiting_order_request: false });
      if (intent === "new_order") return startClientOrder(chatId, person.party);
    }
    if (await handleRoleIntent(chatId, person, intent)) return;
    // Boshqa rolning eski tugmasi: joriy menyuni qayta yuboramiz
    return void (await greet(chatId, person));
  }

  if (person.role === "CLIENT" && metaOf(person.party).awaiting_order_request) {
    await patchMeta(person.party.id, { awaiting_order_request: false });
    await forwardToManagers(person, text.slice(0, 1500));
    return void (await sendMessage(chatId, "✅ So'rovingiz qabul qilindi. Menejerimiz tez orada bog'lanadi.", { reply_markup: keyboardOf("CLIENT") }));
  }
  return offerForward(chatId, person.party, text);
}

async function onLocation(m: Message, person: Person | null) {
  const { latitude, longitude } = m.location!;
  if (!person) return askContact(m.chat.id, m.from!);
  if (person.role === "CLIENT" && (await handleClientLocation(m.chat.id, person.party, latitude, longitude))) return;
  return offerForward(m.chat.id, person.party, `Joylashuv: https://maps.google.com/?q=${latitude.toFixed(6)},${longitude.toFixed(6)}`);
}

// ── Ovoz ────────────────────────────────────────────────────────

async function onVoice(m: Message, person: Person | null, staff: StaffUser | null) {
  const chatId = m.chat.id;
  const v = m.voice!;
  if (!person && !staff) return askContact(chatId, m.from!);
  const say = (t: string) => sendMessage(chatId, t, { reply_markup: person ? keyboardOf(person.role) : staffKeyboard });
  // Ruxsati yo'q odamning ovozi umuman tashqi xizmatga yuborilmaydi
  if (!person && staff && !staff.canWrite) return void (await say(noWriteText(staff)));
  if (v.duration > MAX_VOICE_SEC || (v.file_size ?? 0) > MAX_VOICE_BYTES) {
    return void (await say("Ovozli xabar juda uzun. Iltimos, 2 daqiqadan qisqa qilib yuboring."));
  }
  if (!isSttConfigured()) return void (await say("Hozircha ovozli xabarlar qabul qilinmaydi - iltimos, matn qilib yozing."));

  const sw = stopwatch();
  // "Eshityapman" va yuklab olish PARALLEL: xabar yuborilishini kutib turmaymiz (OS-092)
  const progressP = sendMessage(chatId, "🎙 Eshityapman…");
  progressP.catch(() => {});
  sendTyping(chatId);
  const options = staff?.canWrite && !person ? optionsForParse() : undefined;
  options?.catch(() => {}); // transkripsiya yiqilsa ham "unhandled rejection" bo'lmasin
  const audioP = downloadTelegramFile(v.file_id);
  audioP.catch(() => {});
  const mime = v.mime_type ?? "audio/ogg";

  let text = "";
  let ai: AiHints | null | undefined;
  try {
    const audio = await audioP;
    sw.mark("yuklash");
    if (options) {
      // Bitta chaqiruv: transkript + maydonlar (ikkinchi LLM chaqiruvi yo'q). Qoralamani startFinanceDraft quradi.
      const parsed = await transcribeAndParse(audio, mime, contextFromOptions(await options, tashkentToday()));
      text = parsed.transcript.trim();
      ai = parsed.hints;
    } else {
      text = (await transcribeAudio(audio, mime)).trim();
    }
    sw.mark("stt");
  } catch (e) {
    console.error("[bot] ovoz matnga o'girilmadi:", e instanceof Error ? e.message : e);
  }
  const progress = (await progressP.catch(() => null))?.message_id;
  if (!text) {
    await editOrSend(chatId, progress, "Kechirasiz, ovozni tushunolmadim. Yaqinroqdan qayta ayting yoki matn qilib yozing.");
    return;
  }
  const heard = () => (progress ? editMessageText(chatId, progress, `🎙 <i>${escape(text.slice(0, 600))}</i>`) : Promise.resolve());
  const menu = intentOf(text) !== null;
  if (staff && !menu && (await handleDraftInput(chatId, staff, text))) return void (await heard());
  // Kunlik hisobot (xodim ovozda ham yuboradi)
  if (staff && !menu && isDailyReportText(text)) {
    await heard();
    return void (await handleDailyReport(chatId, staff, text, "voice"));
  }
  // Kirim-chiqim: qoralama "Eshityapman…" xabarining o'rniga chiqadi
  if (staff?.canWrite && !menu && (!person || looksFinancial(text))) {
    await startFinanceDraft(chatId, staff, text, "voice", progress, options, ai);
    sw.mark("qoralama");
    console.log(sw.line("bot-ovoz"));
    return;
  }
  await heard();
  return onText(chatId, m.from!, text, person, staff);
}

// ── Tugmalar va vidjet ──────────────────────────────────────────

async function onTap(q: Tap) {
  const data = q.data ?? "";
  if (data.startsWith("fd:")) {
    if (!(await handleFinanceCallback(q))) await answerCallbackQuery(q.id, "Bu tugma eskirgan");
    return;
  }
  const person = await findPerson(q.from.id);
  if (data.startsWith("co:")) {
    if (person?.role !== "CLIENT") return answerCallbackQuery(q.id, "Siz mijoz sifatida topilmadingiz. /start bosing", true);
    return void (await handleClientOrderCallback(q, person.party));
  }
  if (data.startsWith("rq:")) {
    if (!person) return answerCallbackQuery(q.id, "Avval /start bosing", true);
    return handleForwardTap(q, person);
  }
  const i = data.indexOf(":");
  const op = i < 0 ? data : data.slice(0, i);
  const id = i < 0 ? "" : data.slice(i + 1);
  if (op === "deliver" || op === "deliver!" || op === "deliver?") return void (await handleDeliverTap(q, person, op, id));
  if (op === "confirm_receipt" || op === "deny_receipt") return void (await handleReceiptTap(q, person, id, op === "confirm_receipt"));
  await answerCallbackQuery(q.id, "Bu tugma eskirgan");
}

async function onWidget(q: WidgetQuery) {
  const person = await findPerson(q.from.id);
  if (!person) return answerWidgetQuery(q.id, "Avval /start bosing").then(() => undefined);
  // Vidjet so'rov yubordi - demak bu ilova vidjetni ko'rsata oladi
  await widgetSeen(person.party);
  if (q.data.startsWith("c:") && person.role === "CLIENT") return handleCatalogQuery(q, person.party, q.chat?.id ?? q.from.id);
  await answerWidgetQuery(q.id);
}
