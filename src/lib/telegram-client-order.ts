import { findOverStock, stockByProduct } from "@/lib/stock";
// Mijoz botdan buyurtma beradi: katalog → savat → manzil → tasdiqlash.
//
// Faqat CLIENT roli uchun. Savat mijoz kartochkasidagi metadata.order_draft
// ichida saqlanadi (alohida jadval/migratsiya kerak emas). Buyurtma
// /api/orders bilan bir xil qoidalar bo'yicha yaratiladi: narx serverda
// katalogdan olinadi (mijoz o'zgartira olmaydi), kredit limiti tekshiriladi.

import { createHash } from "node:crypto";
import type { Counterparty, Order, Prisma, UnitType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  answerCallbackQuery,
  answerWidgetQuery,
  editOrSend,
  escape,
  notifyGroup,
  sendMessage,
  sendWidget,
  type InlineMarkup as Markup,
} from "@/lib/telegram";
import { formatPhone, generateOrderNumber } from "@/lib/utils";
import { clientDebt, debtInUzs, formatDebt } from "@/lib/debts";
import { latestUsdRate } from "@/lib/finance";
import { findAmountPhrases, norm } from "@/lib/finance-voice-core";
import { metaOf, patchMeta, type BotMeta } from "@/lib/bot/identity";
import { clientKeyboard } from "@/lib/bot/menus";
import { sendOrderCard, widgetMode } from "@/lib/bot/notify";
import { CATALOG_MAX_QTY, CATALOG_PAGE, catalogHtml, parseCatalogQuery } from "@/lib/bot/widgets";

const PAGE_SIZE = 8;
const MAX_QTY = 1_000_000;
const QUICK_QTY = [1, 5, 10, 20, 50];

interface Draft {
  /** Savat kaliti: buyurtmaning idempotencyKey'i - ikki marta bosilsa ham bitta buyurtma */
  id?: string;
  /** Oxirgi katalog vidjeti: xabar va undagi mahsulotlar tartibi */
  w?: { m: number; p: string[] } | null;
  items: { pid: string; qty: number }[];
  step: "qty" | "address" | null;
  pending?: string;
  address?: string | null;
}

interface CallbackQuery {
  id: string;
  from: { id: number };
  data?: string;
  message?: { message_id: number; chat: { id: number } };
}

type Target = { chatId: number; messageId?: number };

// Faqat sotiladigan, narxi so'mda belgilangan faol mahsulotlar. Narxi yo'q
// yoki boshqa valyutadagi mahsulotni mijoz o'zi buyurtma qila olmaydi -
// u menejer bilan kelishiladi.
const SELLABLE: Prisma.CatalogProductWhereInput = {
  status: "active",
  isSellable: true,
  basePrice: { gt: 0 },
  basePriceCurrency: "UZS",
};

export const UNIT_LABEL: Record<UnitType, string> = {
  DONA: "dona",
  METR: "metr",
  M2: "m²",
  MM: "mm",
  KG: "kg",
  LITR: "litr",
};

const money = (n: number) => `${Math.round(n).toLocaleString("ru-RU")} so'm`;
const qtyText = (n: number) => String(Number.isInteger(n) ? n : +n.toFixed(3));

// ───────────────────────── yordamchilar ─────────────────────────

const draftOf = (meta: BotMeta): Draft => {
  const d = meta.order_draft as Draft | null | undefined;
  return d && Array.isArray(d.items) ? d : { items: [], step: null };
};

async function getDraft(clientId: string): Promise<Draft> {
  const c = await prisma.counterparty.findUnique({ where: { id: clientId }, select: { metadata: true } });
  return c ? draftOf(metaOf(c)) : { items: [], step: null };
}

async function saveDraft(clientId: string, draft: Draft | null) {
  if (draft && !draft.id) draft.id = crypto.randomUUID();
  await patchMeta(clientId, { order_draft: draft, awaiting_order_request: false });
}

const show = (t: Target, text: string, markup?: Markup) => editOrSend(t.chatId, t.messageId, text, markup).then(() => undefined);

const COUNT_WORD = /\b(bir|ikki|uch|tort|besh|olti|yetti|sakkiz|toqqiz|on|yigirma|ottiz|qirq|ellik|oltmish|yetmish|sakson|toqson|yuz|ming)(?:ta|tasi|tadan)\b/g;
/** Son yonida kelishi mumkin bo'lgan so'zlar. Boshqa so'z bo'lsa taxmin qilmaymiz - qayta so'raymiz */
const QTY_FILLER = new Set(
  ("ta dona donasi metr metri m m2 m² kv kvadrat kvm kg kilo kilogramm litr l mm sht shtuk shtuka qop rulon quti pachka idish " +
    "kerak kerek bering beringlar boladi bolsin menga bizga iltimos shu mayli ha faqat jami hammasi nado dayte").split(" ")
);

/** "5", "5 dona", "2,5 kg", "o'n ikkita", "besh dona kerak" -> son; ishonch bo'lmasa null */
export function parseQty(text: string): number | null {
  const t = text.trim().replace(/(\d)[  ](?=\d{3}(?!\d))/g, "$1"); // "1 200" -> 1200
  const m = /^(\d{1,7}(?:[.,]\d{1,3})?)\s*(?:\p{L}*|m2|m²)\.?$/u.exec(t);
  if (m) return Number(m[1].replace(",", "."));
  if (/-\s*\d|\d\s*[x*×]\s*\d/i.test(t)) return null; // "5-6", "3x4"
  if (text.length > 80) return null;
  const clean = norm(t).replace(/\bbitta(?:si)?\b/g, "bir").replace(COUNT_WORD, "$1");
  const found = findAmountPhrases(clean);
  if (found.length !== 1) return null;
  const rest = clean.split(" ").filter(Boolean);
  rest.splice(found[0].start, found[0].end - found[0].start);
  return rest.every((w) => QTY_FILLER.has(w.replace(/[.,!?]/g, ""))) ? found[0].value : null;
}

type Product = Awaited<ReturnType<typeof loadProducts>>[number];

async function loadProducts(ids: string[]) {
  if (ids.length === 0) return [];
  return prisma.catalogProduct.findMany({
    where: { id: { in: ids }, ...SELLABLE },
    select: { id: true, name: true, basePrice: true, unitType: true },
  });
}

// Savatni hozirgi katalog bilan solishtirib qaytaradi (mahsulot o'chirilgan
// yoki sotuvdan olingan bo'lsa - savatdan tushib qoladi).
type CartLine = Awaited<ReturnType<typeof cartLines>>[number];
async function cartLines(draft: Draft) {
  const products = await loadProducts(draft.items.map((i) => i.pid));
  const byId = new Map<string, Product>(products.map((p) => [p.id, p]));
  return draft.items
    .map((i) => {
      const p = byId.get(i.pid);
      if (!p) return null;
      const price = p.basePrice ?? 0;
      return { pid: p.id, name: p.name, unit: p.unitType, qty: i.qty, price, sum: price * i.qty };
    })
    .filter((l): l is NonNullable<typeof l> => l !== null);
}

function cartText(lines: Awaited<ReturnType<typeof cartLines>>, address?: string | null) {
  const body = lines
    .map(
      (l, i) =>
        `${i + 1}. <b>${escape(l.name)}</b>\n    ${qtyText(l.qty)} ${UNIT_LABEL[l.unit]} × ${money(l.price)} = <b>${money(l.sum)}</b>`
    )
    .join("\n");
  const total = lines.reduce((s, l) => s + l.sum, 0);
  return (
    `🛒 <b>Savatingiz</b>\n\n${body}\n\n💰 Jami: <b>${money(total)}</b>` +
    (address !== undefined ? `\n📍 Manzil: ${address ? escape(address) : "keyinroq aytaman"}` : "")
  );
}

// ───────────────────────── ekranlar ─────────────────────────

const cartButton = (d: Draft) => ({
  text: d.items.length ? `🛒 Savat (${d.items.length})` : "🛒 Savat",
  callback_data: "co:cart",
  ...(d.items.length ? { style: "success" as const } : {}),
});

async function showCategories(t: Target, draft: Draft, client: Counterparty) {
  const groups = await prisma.catalogProduct.groupBy({
    by: ["categoryId"],
    where: SELLABLE,
    _count: true,
  });
  if (groups.length === 0) {
    await show(t, "Hozircha buyurtma berish uchun mahsulotlar yo'q. Menejer bilan bog'laning.");
    return;
  }
  // Bitta kategoriya bo'lsa - tanlatib o'tirmaymiz
  if (groups.length === 1) {
    await openCategory(t, draft, client, groups[0].categoryId ?? "_", 0);
    return;
  }
  const cats = await prisma.productCategory.findMany({
    where: { id: { in: groups.map((g) => g.categoryId).filter((x): x is string => !!x) } },
    orderBy: { sortOrder: "asc" },
  });
  const rows: Markup["inline_keyboard"] = cats.map((c) => [
    {
      text: `${c.name} (${groups.find((g) => g.categoryId === c.id)?._count ?? 0})`.slice(0, 60),
      callback_data: `co:l:${c.id}:0`,
    },
  ]);
  if (groups.some((g) => g.categoryId === null)) {
    rows.push([{ text: "Boshqa", callback_data: "co:l:_:0" }]);
  }
  rows.push([
    cartButton(draft),
    { text: "✍️ Matn bilan yozish", callback_data: "co:free" },
  ]);
  await show(t, "📦 <b>Kategoriyani tanlang</b>", { inline_keyboard: rows });
}

const inCategory = (cat: string): Prisma.CatalogProductWhereInput => ({
  ...SELLABLE,
  ...(cat === "_" ? { categoryId: null } : cat === "all" ? {} : { categoryId: cat }),
});

/**
 * Kategoriya ochilganda: ilovasi vidjetni ko'rsatishi isbotlangan mijozga "− 0 +" tugmali jonli
 * katalog, qolganlarga oddiy tugmali ro'yxat. Vidjet yuborilmasa ham oddiy ro'yxat chiqadi.
 */
async function openCategory(t: Target, draft: Draft, client: Counterparty, cat: string, page: number) {
  if (widgetMode(client) !== "yes") return showProducts(t, draft, cat, page);
  const where = inCategory(cat);
  const [total, products] = await Promise.all([
    prisma.catalogProduct.count({ where }),
    prisma.catalogProduct.findMany({
      where,
      orderBy: { name: "asc" },
      skip: page * CATALOG_PAGE,
      take: CATALOG_PAGE,
      select: { id: true, name: true, basePrice: true, unitType: true },
    }),
  ]);
  if (products.length === 0) return showProducts(t, draft, cat, 0);
  const inCart = (pid: string) => Math.min(CATALOG_MAX_QTY, Math.floor(draft.items.find((i) => i.pid === pid)?.qty ?? 0));
  const nav: Markup["inline_keyboard"][number] = [];
  if (page > 0) nav.push({ text: "⬅️ Oldingi", callback_data: `co:l:${cat}:${page - 1}` });
  if ((page + 1) * CATALOG_PAGE < total) nav.push({ text: "Keyingi ➡️", callback_data: `co:l:${cat}:${page + 1}` });
  const pages = Math.ceil(total / CATALOG_PAGE);
  try {
    const m = await sendWidget(t.chatId, {
      html: catalogHtml(
        products.map((p) => ({ n: p.name, p: p.basePrice ?? 0, u: UNIT_LABEL[p.unitType] })),
        products.map((p) => inCart(p.id))
      ),
      chatData: "{}",
      caption: `📦 <b>Mahsulotlar</b> - ${total} ta${pages > 1 ? `, ${page + 1}/${pages}-sahifa` : ""}`,
      allowQueries: true,
      markup: {
        inline_keyboard: [
          ...(nav.length ? [nav] : []),
          [cartButton(draft), { text: "⬅️ Kategoriyalar", callback_data: "co:cat" }],
          [{ text: "📋 Oddiy ro'yxat", callback_data: `co:L:${cat}:0` }],
        ],
      },
    });
    draft.w = { m: m.message_id, p: products.map((p) => p.id) };
    draft.step = null;
    draft.pending = undefined;
    await saveDraft(client.id, draft);
  } catch (e) {
    console.warn("[client order] vidjet yuborilmadi, oddiy ro'yxat:", e instanceof Error ? e.message : e);
    await showProducts(t, draft, cat, 0);
  }
}

/** Katalog vidjetidan "Savatga solish": sonlar savatga YOZILADI (qo'shilmaydi), qayta bosish zararsiz */
export async function handleCatalogQuery(q: { id: string; data: string; message_id?: number }, client: Counterparty, chatId: number) {
  const draft = await getDraft(client.id);
  const w = draft.w && draft.w.m === q.message_id ? draft.w : null;
  const picked = w ? parseCatalogQuery(q.data, w.p.length) : null;
  if (!w || !picked) {
    await answerWidgetQuery(q.id, "Ro'yxat eskirgan. «Yangi buyurtma»ni qayta bosing");
    return;
  }
  const alive = new Set((await loadProducts(w.p)).map((p) => p.id));
  const chosen = new Map(picked.map(([i, n]) => [w.p[i], n]));
  draft.items = draft.items.filter((i) => !w.p.includes(i.pid));
  for (const [pid, qty] of chosen) if (alive.has(pid)) draft.items.push({ pid, qty });
  draft.step = null;
  await saveDraft(client.id, draft);
  await answerWidgetQuery(q.id, `Savatda ${draft.items.length} xil mahsulot`);
  await showCart({ chatId }, client, draft);
}

async function showProducts(t: Target, draft: Draft, cat: string, page: number) {
  const where = inCategory(cat);
  const [total, products] = await Promise.all([
    prisma.catalogProduct.count({ where }),
    prisma.catalogProduct.findMany({
      where,
      orderBy: { name: "asc" },
      skip: page * PAGE_SIZE,
      take: PAGE_SIZE,
      select: { id: true, name: true, basePrice: true, unitType: true },
    }),
  ]);
  const rows: Markup["inline_keyboard"] = products.map((p) => [
    {
      text: `${p.name} - ${money(p.basePrice ?? 0)}`.slice(0, 60),
      callback_data: `co:p:${p.id}`,
    },
  ]);
  const nav: { text: string; callback_data: string }[] = [];
  if (page > 0) nav.push({ text: "⬅️ Oldingi", callback_data: `co:L:${cat}:${page - 1}` });
  if ((page + 1) * PAGE_SIZE < total) nav.push({ text: "Keyingi ➡️", callback_data: `co:L:${cat}:${page + 1}` });
  if (nav.length) rows.push(nav);
  rows.push([
    cartButton(draft),
    { text: "⬅️ Kategoriyalar", callback_data: "co:cat" },
  ]);
  rows.push([{ text: "✍️ Matn bilan yozish", callback_data: "co:free" }]);
  const pages = Math.ceil(total / PAGE_SIZE);
  await show(t, `📦 <b>Mahsulotni tanlang</b> - ${total} ta${pages > 1 ? `, ${page + 1}/${pages}-sahifa` : ""}`, { inline_keyboard: rows });
}

async function showCart(t: Target, client: Counterparty, draft: Draft) {
  const lines = await cartLines(draft);
  if (lines.length === 0) {
    await saveDraft(client.id, { ...draft, items: [], step: null });
    await show(t, "🛒 Savatingiz bo'sh.", {
      inline_keyboard: [[{ text: "➕ Mahsulot tanlash", callback_data: "co:cat", style: "primary" }]],
    });
    return;
  }
  const rows: Markup["inline_keyboard"] = lines.map((l, i) => [
    { text: `✏️ ${i + 1}. ${l.name}`.slice(0, 48), callback_data: `co:p:${l.pid}` },
    { text: "❌", callback_data: `co:rm:${l.pid}` },
  ]);
  rows.push([
    { text: "➕ Yana qo'shish", callback_data: "co:cat" },
    { text: "🗑 Tozalash", callback_data: "co:clr" },
  ]);
  rows.push([{ text: "✅ Davom etish", callback_data: "co:go", style: "success" }]);
  await show(t, cartText(lines), { inline_keyboard: rows });
}

/** Mijoz ko'rib tasdiqlagan savatning izi: mahsulot, son, narx yoki manzil o'zgarsa - boshqa iz */
const cartStamp = (lines: CartLine[], address?: string | null) =>
  createHash("sha256")
    .update(JSON.stringify([lines.map((l) => [l.pid, l.qty, l.price]), address ?? ""]))
    .digest("hex")
    .slice(0, 12);

async function showConfirm(t: Target, client: Counterparty, draft: Draft) {
  const lines = await cartLines(draft);
  if (lines.length === 0) return showCart(t, client, draft);
  await show(
    t,
    cartText(lines, draft.address ?? null) + "\n\nBuyurtmani yuboraylikmi?",
    {
      inline_keyboard: [
        [{ text: "✅ Buyurtmani yuborish", callback_data: `co:ok:${cartStamp(lines, draft.address)}`, style: "success" }],
        [
          { text: "✏️ Savatni o'zgartirish", callback_data: "co:cart" },
          { text: "❌ Bekor qilish", callback_data: "co:x", style: "danger" },
        ],
      ],
    }
  );
}

// ───────────────────────── kirish nuqtalari ─────────────────────────

/** "📦 Yangi buyurtma" tugmasi bosilganda. */
export async function startClientOrder(chatId: number, client: Counterparty) {
  const draft = await getDraft(client.id);
  draft.step = null;
  draft.pending = undefined;
  await saveDraft(client.id, draft);
  await showCategories({ chatId }, draft, client);
}

/**
 * Savat jarayonida yozilgan matn (miqdor yoki manzil). Matn shu jarayonga
 * tegishli bo'lsa true qaytaradi - chaqiruvchi boshqa ishlov bermasin.
 */
export async function handleClientOrderText(
  chatId: number,
  client: Counterparty,
  text: string
): Promise<boolean> {
  const draft = await getDraft(client.id);
  if (draft.step === "qty" && draft.pending) {
    const [p] = await loadProducts([draft.pending]);
    if (!p) {
      draft.step = null;
      await saveDraft(client.id, draft);
      await sendMessage(chatId, "Bu mahsulot endi sotuvda yo'q. Boshqasini tanlang.");
      await showCategories({ chatId }, draft, client);
      return true;
    }
    const qty = parseQty(text) ?? NaN;
    if (!Number.isFinite(qty) || qty <= 0 || qty > MAX_QTY || (p.unitType === "DONA" && !Number.isInteger(qty))) {
      await sendMessage(
        chatId,
        p.unitType === "DONA"
          ? `<b>${escape(p.name)}</b> nechta kerak? Butun son yozing yoki ayting (masalan: <b>5</b>).`
          : `<b>${escape(p.name)}</b> qancha kerak? Son yozing yoki ayting (masalan: <b>2,5</b>).`,
        { reply_markup: { inline_keyboard: [[{ text: "⬅️ Savatga qaytish", callback_data: "co:cart" }]] } }
      );
      return true;
    }
    await setQty(client, draft, p.id, qty);
    await showCart({ chatId }, client, draft);
    return true;
  }
  if (draft.step === "address") {
    const address = text.trim().slice(0, 300);
    if (address.length < 4) {
      await sendMessage(chatId, "Manzilni to'liqroq yozing (masalan: Chilonzor 5-kvartal, 12-uy).");
      return true;
    }
    draft.address = address;
    draft.step = null;
    await saveDraft(client.id, draft);
    await showConfirm({ chatId }, client, draft);
    return true;
  }
  return false;
}

/** Miqdor YOZILADI (ustiga qo'shilmaydi): mahsulot ekranida "hozir savatda" ko'rsatiladi */
async function setQty(client: Counterparty, draft: Draft, pid: string, qty: number) {
  const existing = draft.items.find((i) => i.pid === pid);
  if (existing) existing.qty = qty;
  else draft.items.push({ pid, qty });
  draft.step = null;
  draft.pending = undefined;
  await saveDraft(client.id, draft);
}

/** Mijoz xaritadan joylashuv yuborsa - manzil bosqichida qabul qilinadi */
export async function handleClientLocation(chatId: number, client: Counterparty, lat: number, lng: number): Promise<boolean> {
  const draft = await getDraft(client.id);
  if (draft.step !== "address") return false;
  draft.address = `https://maps.google.com/?q=${lat.toFixed(6)},${lng.toFixed(6)}`;
  draft.step = null;
  await saveDraft(client.id, draft);
  await showConfirm({ chatId }, client, draft);
  return true;
}

/** Barcha "co:..." tugmalari. */
export async function handleClientOrderCallback(query: CallbackQuery, client: Counterparty) {
  const parts = (query.data ?? "").split(":");
  const action = parts[1];
  const chatId = query.message?.chat.id ?? query.from.id;
  const t: Target = { chatId, messageId: query.message?.message_id };
  const draft = await getDraft(client.id);
  let alert: string | undefined;
  // Tugma darhol "aylanishdan" to'xtaydi; faqat xabari bor javoblar ish oxirida ketadi
  const slow = action === "p" || action === "q" || action === "ok";
  if (!slow) void answerCallbackQuery(query.id);

  switch (action) {
    case "cat":
      draft.step = null;
      await saveDraft(client.id, draft);
      await showCategories(t, draft, client);
      break;

    case "l":
      await openCategory(t, draft, client, parts[2] ?? "all", Number(parts[3]) || 0);
      break;

    case "L":
      await showProducts(t, draft, parts[2] ?? "all", Number(parts[3]) || 0);
      break;

    case "p": {
      const [p] = await loadProducts([parts[2] ?? ""]);
      if (!p) {
        alert = "Bu mahsulot endi sotuvda yo'q";
        await showCategories(t, draft, client);
        break;
      }
      draft.step = "qty";
      draft.pending = p.id;
      await saveDraft(client.id, draft);
      await show(
        t,
        `📦 <b>${escape(p.name)}</b>\nNarxi: ${money(p.basePrice ?? 0)} / ${UNIT_LABEL[p.unitType]}\n\n` +
          (draft.items.some((i) => i.pid === p.id) ? `Hozir savatda: <b>${qtyText(draft.items.find((i) => i.pid === p.id)!.qty)}</b>\n\n` : "") +
          `Necha ${UNIT_LABEL[p.unitType]} kerak? Sonni yozing, ayting yoki tugmani bosing:`,
        {
          inline_keyboard: [
            QUICK_QTY.map((n) => ({ text: String(n), callback_data: `co:q:${p.id}:${n}` })),
            [{ text: "⬅️ Orqaga", callback_data: "co:cat" }],
          ],
        }
      );
      break;
    }

    case "q": {
      const qty = Number(parts[3]);
      const [p] = await loadProducts([parts[2] ?? ""]);
      if (!p || !QUICK_QTY.includes(qty)) {
        alert = "Mahsulot topilmadi";
        await showCategories(t, draft, client);
        break;
      }
      await setQty(client, draft, p.id, qty);
      await showCart(t, client, draft);
      break;
    }

    case "cart":
      draft.step = null;
      await saveDraft(client.id, draft);
      await showCart(t, client, draft);
      break;

    case "rm":
      draft.items = draft.items.filter((i) => i.pid !== parts[2]);
      await saveDraft(client.id, draft);
      await showCart(t, client, draft);
      break;

    case "clr":
      await saveDraft(client.id, { ...draft, items: [], step: null });
      await show(t, "🗑 Savat tozalandi.", {
        inline_keyboard: [[{ text: "➕ Mahsulot tanlash", callback_data: "co:cat" }]],
      });
      break;

    case "go": {
      const lines = await cartLines(draft);
      if (lines.length === 0) {
        await showCart(t, client, draft);
        break;
      }
      draft.step = "address";
      await saveDraft(client.id, draft);
      await show(
        t,
        "📍 <b>Qayerga yetkazamiz?</b>\n\nManzilni yozing (masalan: Toshkent, Chilonzor 5-kvartal, 12-uy) " +
          "yoki 📎 → «Joylashuv» orqali nuqtani yuboring.",
        { inline_keyboard: [[{ text: "Keyinroq aytaman", callback_data: "co:skip" }]] }
      );
      break;
    }

    case "skip":
      draft.address = null;
      draft.step = null;
      await saveDraft(client.id, draft);
      await showConfirm(t, client, draft);
      break;

    case "ok":
      alert = await submitOrder(chatId, client, t.messageId, parts[2]);
      break;

    case "x":
      await saveDraft(client.id, null);
      await show(t, "❌ Buyurtma bekor qilindi.");
      break;

    case "free":
      // Katalogda yo'q narsa kerak bo'lsa - eski usul: erkin matn so'rovi
      await saveDraft(client.id, null);
      await patchMeta(client.id, { awaiting_order_request: true });
      await show(
        t,
        "📦 Nima kerakligini bitta xabarda yozing - mahsulot nomi va miqdorini ko'rsating.\n\n" +
          "Masalan: <i>\"Polizol 33kg standart, 20 dona\"</i>"
      );
      break;
  }

  if (slow) await answerCallbackQuery(query.id, alert);
}

// ───────────────────────── buyurtmani yaratish ─────────────────────────

// Xato bo'lsa - mijozga ko'rsatiladigan qisqa matn qaytaradi (alert uchun).
async function submitOrder(
  chatId: number,
  client: Counterparty,
  messageId?: number,
  seenStamp?: string
): Promise<string | undefined> {
  let made: { order: Order; lines: CartLine[]; address: string | null; total: number; limitNote: string };
  try {
    const draft = await getDraft(client.id);
    const lines = await cartLines(draft);
    // Bo'sh savat - odatda ikkinchi bosish: buyurtma allaqachon ketgan, ekrandagi tasdiqni buzmaymiz
    if (lines.length === 0) return "Savat bo'sh yoki buyurtma allaqachon yuborilgan";
    if (lines.length < draft.items.length) {
      draft.items = lines.map((l) => ({ pid: l.pid, qty: l.qty }));
      await saveDraft(client.id, draft);
      await showConfirm({ chatId, messageId }, client, draft);
      return "Ba'zi mahsulotlar sotuvdan olingan. Savatni qayta ko'rib chiqing";
    }
    // Tasdiq oynasi chiqqandan keyin narx yoki savat o'zgargan: mijoz ko'rmagan summaga buyurtma yozilmaydi
    const stamp = cartStamp(lines, draft.address);
    if (seenStamp !== stamp) {
      await showConfirm({ chatId, messageId }, client, draft);
      return "Savat yoki narx o'zgargan. Yangi hisobni ko'rib, qayta tasdiqlang";
    }
    const total = lines.reduce((s, l) => s + l.sum, 0);

    // Omborda bor miqdordan ko'p buyurtma qabul qilinmaydi (ERPdagi bilan bir xil qoida)
    const over = findOverStock(
      lines.map((l) => ({ catalogProductId: l.pid, qty: l.qty, name: l.name })),
      await stockByProduct(prisma, [...new Set(lines.map((l) => l.pid))])
    );
    if (over.length > 0) {
      return over.map((r) => `${r.name}: omborda faqat ${+r.available.toFixed(3)}`).join("; ") + ". Miqdorni kamaytiring";
    }

    const profile = await prisma.clientProfile.findUnique({
      where: { counterpartyId: client.id },
    });
    // Kredit limiti oshsa buyurtma RAD ETILADI (veb-marshrut assertCreditLimit bilan bir xil);
    // savat (qoralama) saqlanadi - mijoz keyinroq qayta urinishi mumkin, menejerga xabar boriladi.
    const limitNote = "";
    if (profile?.creditLimitEnabled && profile.creditLimit != null) {
      // ERPdagi bilan bir xil hisob (lib/debts): valyutali qarz kurs bilan so'mga o'giriladi
      const rate = await latestUsdRate("UZS");
      const debt = (await clientDebt(prisma, client.id)).byCurrency;
      const cur = debtInUzs(debt, rate);
      const limit =
        profile.creditLimitCurrency === "UZS"
          ? profile.creditLimit
          : profile.creditLimitCurrency === "USD" && rate
            ? profile.creditLimit * rate
            : null;
      if (limit !== null && cur.uzs + total > limit + 0.01) {
        const note = `⚠️ Kredit limiti oshgani uchun buyurtma QABUL QILINMADI: joriy qarz ${formatDebt(debt, "0")} + yangi ${money(total)} > limit ${money(limit)}`;
        notifyGroup(
          `⛔ <b>Telegram buyurtma rad etildi</b>\n` +
            `👤 ${escape(client.name)} - ${escape(formatPhone(client.phone))}\n` +
            `💰 ${money(total)}\n${escape(note)}`
        );
        try {
          await prisma.notification.create({
            data: {
              type: "WARNING",
              title: `⛔ Kredit limiti oshdi - ${client.name}`,
              body: `Telegram buyurtma (${money(total)}) rad etildi.\n${note}`,
              link: `/mijozlar/${client.id}`,
            },
          });
        } catch (e) {
          console.error("[client order] limit bildirishnomasi:", e instanceof Error ? e.message : e);
        }
        await sendMessage(
          chatId,
          "⚠️ Kechirasiz, buyurtmangizni hozir qabul qila olmaymiz: qarz limitingiz oshib ketadi.\n" +
            "Iltimos, qarzni to'lang yoki menejerimiz bilan bog'laning. Savatingiz saqlandi - keyinroq qayta urinib ko'rishingiz mumkin."
        ).catch(() => {});
        return "Qarz limiti oshgan - buyurtma qabul qilinmadi";
      }
    }

    const create = (orderNumber: string) => prisma.order.create({
      data: {
        orderNumber,
        idempotencyKey: `tg:${client.id}:${draft.id ?? "0"}:${stamp}`,
        type: profile?.customerKind === "RESELLER" ? "WHOLESALE" : "RETAIL",
        status: "BUYURTMA_OLINDI",
        channel: "TELEGRAM",
        priority: "NORMAL",
        orderCurrency: "UZS",
        agreedAmount: total,
        estimatedAmount: total,
        paidAmount: 0,
        paymentType: "DEFERRED",
        clientId: client.id,
        clientNameSnapshot: client.name,
        clientPhoneSnapshot: client.phone,
        receiverName: client.name,
        receiverPhone: client.phone,
        deliveryAddress: draft.address ?? undefined,
        note: ["📱 Telegram bot orqali mijoz o'zi buyurtma berdi", limitNote]
          .filter(Boolean)
          .join("\n"),
        items: {
          create: lines.map((l) => ({
            catalogProductId: l.pid,
            productNameSnapshot: l.name,
            quantity: l.qty,
            unitType: l.unit,
            unitPrice: l.price,
            currency: "UZS",
          })),
        },
        statusHistory: {
          create: {
            toStatus: "BUYURTMA_OLINDI",
            changedById: `telegram:${client.id}`,
            reason: "Mijoz Telegram botdan buyurtma berdi",
          },
        },
      },
    });
    let order: Awaited<ReturnType<typeof create>> | null = null;
    for (let i = 0; i < 5 && !order; i++) {
      try {
        order = await create(generateOrderNumber("BZ"));
      } catch (e) {
        const err = e as { code?: string; meta?: { target?: unknown } };
        if (err.code !== "P2002") throw e;
        // Shu savat allaqachon buyurtma bo'lgan (ikki marta bosilgan) - ikkinchisi yaratilmaydi
        if (String(err.meta?.target).includes("idempotencyKey")) {
          await saveDraft(client.id, null); // aks holda keyingi buyurtmalar ham shu kalitga urilardi
          return "Buyurtmangiz allaqachon qabul qilingan";
        }
        // aks holda tasodifiy raqam band - yangi raqam bilan qayta urinamiz
      }
    }
    if (!order) throw new Error("buyurtma raqami yaratilmadi");
    made = { order, lines, address: draft.address ?? null, total, limitNote };
  } catch (e) {
    console.error("[client order]", e);
    return "Xatolik yuz berdi, qaytadan urinib ko'ring";
  }

  // Buyurtma YOZILDI. Bundan keyingi nosozlik (Telegram sekin, xabar ketmadi) mijozga "xato" deb
  // ko'rsatilmaydi - aks holda u xuddi shu buyurtmani ikkinchi marta berardi.
  const { order, lines, address, total, limitNote } = made;
  const step = async (what: string, job: () => Promise<unknown>) => {
    try {
      await job();
    } catch (e) {
      console.error(`[client order] ${order.orderNumber} ${what}:`, e instanceof Error ? e.message : e);
    }
  };
  notifyGroup(
    `🆕 <b>Telegramdan yangi buyurtma</b>\n` +
      `📦 ${escape(order.orderNumber)}\n` +
      `👤 ${escape(client.name)} - ${escape(formatPhone(client.phone))}\n` +
      lines.map((l) => `• ${escape(l.name)} - ${qtyText(l.qty)} ${UNIT_LABEL[l.unit]}`).join("\n") +
      `\n💰 ${money(total)}` +
      (limitNote ? `\n${escape(limitNote)}` : "")
  );
  await step("savat tozalanmadi", () => saveDraft(client.id, null));
  await step("bildirishnoma", () =>
    prisma.notification.create({
      data: {
        type: limitNote ? "WARNING" : "INFO",
        title: `📱 Telegramdan buyurtma - ${client.name}`,
        body:
          `${order.orderNumber}: ${lines.length} xil mahsulot, ${money(total)}` +
          (limitNote ? `\n${limitNote}` : ""),
        link: `/buyurtmalar/${order.id}`,
      },
    })
  );
  await step("tasdiq oynasi", () =>
    show({ chatId, messageId }, cartText(lines, address).replace("🛒 <b>Savatingiz</b>", `📦 <b>${escape(order.orderNumber)}</b>`))
  );
  // Jonli karta: bosqich o'zgarsa (yo'lda, yetkazildi) shu xabarning o'zi yangilanadi
  await step("karta", () => sendOrderCard(chatId, order.id, "✅ <b>Buyurtmangiz qabul qilindi!</b>\nMenejerimiz tez orada bog'lanadi."));
  // Pastdagi asosiy menyu tugmalari ko'rinib tursin
  await step("menyu", () => sendMessage(chatId, "Holati o'zgarsa shu yerda xabar beramiz.", { reply_markup: clientKeyboard }));
  return "Buyurtma qabul qilindi";
}
