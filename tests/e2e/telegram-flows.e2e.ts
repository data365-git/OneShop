// ERP <-> bot: haqiqiy ERP route'lari chaqiriladi, bot tomonida nima ko'ringani tekshiriladi.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { clientDebt } from "@/lib/debts";

const auth = vi.hoisted(() => ({ session: null as unknown }));
vi.mock("@/lib/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/api")>()),
  requireApiPermission: async () => auth.session,
  requireApiSession: async () => auth.session,
}));

import { buildSession } from "@/lib/auth";
import { POST as transition } from "@/app/api/orders/[id]/transition/route";
import { PATCH as patchOrder } from "@/app/api/orders/[id]/route";
import { PATCH as patchParty } from "@/app/api/counterparties/[id]/route";
import { setEmployeeActive } from "@/lib/staff";
import { POST as createTx } from "@/app/api/moliya/tranzaksiya/route";
import { POST as receiveLot } from "@/app/api/inventory-lots/route";
import { POST as twoFa } from "@/app/api/telegram/2fa/route";
import { runDebtReminderJob } from "@/lib/jobs/debt-reminder";
import { runTaskReminderJob } from "@/lib/jobs/task-reminder";
import { runRecurringReminderJob } from "@/lib/jobs/recurring-reminder";
import { webhookSecret } from "@/lib/two-factor";
import { claimDay } from "@/lib/jobs/scheduler";
import { tashkentToday } from "@/lib/finance-core";
import { bot, btn, buttons, calls, net, newUpdateId, rawPost, reset, seen, settle, toasts, until, violations } from "./harness";

const TG = { client: 8001, plain: 8002, driver: 8101, driver2: 8102, supplier: 8201, staff: 8301, newStaff: 8302, both: 8303, stranger: 8999 };
const GROUP = "-100500";
const ids: Record<string, string> = {};
const DRIVER = { driverName: "Otabek", driverPhone: "+998 90 800 20 01", driverCarNumber: "01A012QA" };

const metaOf = async (id: string) => ((await prisma.counterparty.findUnique({ where: { id } }))!.metadata ?? {}) as Record<string, unknown>;
const setMeta = (id: string, m: Record<string, unknown>) => prisma.counterparty.update({ where: { id }, data: { metadata: m as never } });
async function party(key: string, type: "CLIENT" | "SUPPLIER" | "EMPLOYEE", name: string, phone: string, tg: number | null, extra = {}) {
  const c = await prisma.counterparty.create({ data: { type, name, phone, metadata: tg ? { telegram_id: tg } : {}, ...extra } });
  return (ids[key] = c.id);
}
async function order(data: Record<string, unknown> = {}) {
  return prisma.order.create({
    data: {
      orderNumber: `FL-${Math.floor(Math.random() * 1e9)}`, type: "RETAIL", status: "BUYURTMA_OLINDI", clientId: ids.client,
      clientNameSnapshot: "E2E F Mijoz", clientPhoneSnapshot: "+998 90 800 10 01", agreedAmount: 1_000_000, deliveryAddress: "Chilonzor 5", ...data,
    } as never,
  });
}
const req = (body: unknown, method = "POST") => new Request("http://erp.test/x", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const move = async (id: string, to: string, reason?: string) => {
  const r = await transition(req({ to, reason }), { params: Promise.resolve({ id }) });
  expect(r.status, await r.clone().text()).toBe(200);
};
const widgets = (chat: number) => calls.filter((c) => c.method === "sendWidget" && c.body.chat_id === chat);
const cardEdits = () => calls.filter((c) => c.method === "editMessageWidgetData" || (c.method === "editMessageText" && c.body.chat_data));

beforeAll(async () => {
  for (const u of await prisma.user.findMany({ where: { username: { startsWith: "tge2e_" } }, select: { id: true } })) {
    await prisma.telegramFinanceDraft.deleteMany({ where: { userId: u.id } });
    await prisma.user.update({ where: { id: u.id }, data: { telegramChatId: null, isActive: false, username: `old_${u.id}` } });
  }
  await prisma.counterparty.updateMany({ where: { metadata: { path: ["telegram_id"], gte: 7000 } }, data: { metadata: {}, deletedAt: new Date() } });
  await prisma.counterparty.updateMany({ where: { name: { startsWith: "E2E " } }, data: { deletedAt: new Date() } });
  await party("client", "CLIENT", "E2E F Mijoz", "+998 90 800 10 01", TG.client, { clientProfile: { create: {} } });
  await party("plain", "CLIENT", "E2E F Eski ilova", "+998 90 800 10 02", TG.plain, { clientProfile: { create: {} } });
  await setMeta(ids.plain, { telegram_id: TG.plain, widgets: new Date().toISOString() });
  await party("driver", "EMPLOYEE", "E2E F Otabek", "+998 90 800 20 01", TG.driver, { employee: { create: { position: "Haydovchi" } } });
  await party("driver2", "EMPLOYEE", "E2E F Sanjar", "+998 90 800 20 02", TG.driver2, { employee: { create: { position: "Haydovchi" } } });
  await party("supplier", "SUPPLIER", "E2E F Taminotchi", "+998 90 800 30 01", TG.supplier, { balanceValue: 5_000_000, balanceCurrency: "UZS", supplierProfile: { create: {} } });
  await party("both", "CLIENT", "E2E F Ikki rol", "+998 90 800 10 03", TG.both, { clientProfile: { create: {} } });
  const mk = (n: string, role: string, tg: number | null, extra = {}) =>
    prisma.user.create({ data: { username: `tge2e_${n}`, password: "x", name: `E2E ${n}`, role: role as never, telegramChatId: tg ? String(tg) : null, ...extra } });
  ids.staff = (await mk("f_rahbar", "RAHBAR", TG.staff)).id;
  ids.bothUser = (await mk("f_both", "RAHBAR", TG.both)).id;
  auth.session = await buildSession(ids.staff);
  const acc = (name: string, currency: string) => prisma.account.create({ data: { name, type: "CASH", currency, balanceCache: 50_000_000 } as never });
  ids.uzs = (await acc("E2E F Kassa", "UZS")).id;
  ids.usd = (await acc("E2E F Dollar", "USD")).id;
  await prisma.account.updateMany({ where: { type: "CASH", NOT: { id: { in: [ids.uzs, ids.usd] } } }, data: { isActive: false } });
});
afterAll(() => prisma.$disconnect());
beforeEach(reset);

describe("buyurtma bosqichi -> mijoz va haydovchi", () => {
  it("birinchi karta sinov tariqasida vidjet bilan ketadi, ilova javob bersa jonli rejim yoqiladi", async () => {
    const o = await order(DRIVER);
    await move(o.id, "YETKAZILMOQDA");
    await until(() => widgets(TG.client).length === 1);
    const w = widgets(TG.client)[0].body;
    expect(String(w.caption)).toMatch(/yo'lda/i);
    expect(String(w.caption)).toContain(o.orderNumber);
    const data = JSON.parse(String(w.chat_data));
    expect(data).toMatchObject({ o: o.orderNumber, i: 1 });
    await until(async () => !!(await prisma.telegramOrderCard.findUnique({ where: { orderId: o.id } })));
    const card = (await prisma.telegramOrderCard.findUnique({ where: { orderId: o.id } }))!;
    await bot.widget(TG.client, "hi", card.messageId);
    expect((await metaOf(ids.client)).widgets).toBe("yes");
    // Haydovchiga ham topshiriq tushdi
    await until(() => seen(TG.driver).includes(o.orderNumber));
    expect(seen(TG.driver)).toContain("Sizga yetkazish biriktirildi");
    expect(seen(TG.driver2)).toBe("");

    // Haydovchi yopadi -> karta yangilanadi, mijozdan tasdiq so'raladi
    reset();
    await bot.tap(TG.driver, `deliver:${o.id}`);
    await bot.tap(TG.driver, btn(TG.driver, /Ha/));
    await until(() => cardEdits().length > 0 && seen(TG.client).includes("Oldingizmi?"));
    expect(JSON.parse(String(cardEdits()[0].body.chat_data)).i).toBe(2);
    await bot.tap(TG.client, btn(TG.client, /Ha, oldim/));
    expect((await prisma.order.findUnique({ where: { id: o.id } }))!.receiverConfirmedAt).not.toBeNull();
    expect(violations).toEqual([]);
  });

  it("vidjetni ko'rsatmaydigan ilovaga oddiy matn ketadi", async () => {
    const o = await order({ ...DRIVER, clientId: ids.plain });
    await move(o.id, "YETKAZILMOQDA");
    await until(() => seen(TG.plain).includes(o.orderNumber));
    expect(widgets(TG.plain)).toHaveLength(0);
    expect(seen(TG.plain)).toContain("Otabek");
  });

  it("Telegram vidjetni rad etsa ham xabar yo'qolmaydi", async () => {
    net.override = (m) => (m === "sendWidget" ? new Response(JSON.stringify({ ok: false, error_code: 400, description: "Bad Request: WIDGET_INVALID" }), { status: 400 }) : null);
    const o = await order(DRIVER);
    await move(o.id, "YETKAZILMOQDA");
    await until(() => seen(TG.client).includes("Buyurtmangiz yo'lda"));
    await setMeta(ids.client, { telegram_id: TG.client, widgets: "yes" });
  });

  it("orqaga qaytarishda mijozga xabar ketmaydi, haydovchiga 'sizda emas' deyiladi", async () => {
    const o = await order({ ...DRIVER, status: "YETKAZILMOQDA" });
    await move(o.id, "BUYURTMA_OLINDI");
    await until(() => seen(TG.driver).includes("endi sizda emas"));
    await settle();
    expect(seen(TG.client)).toBe("");
  });

  it("bekor qilinganda mijoz biladi, ichki sabab oshkor bo'lmaydi", async () => {
    const o = await order({ ...DRIVER, status: "YETKAZILMOQDA" });
    await move(o.id, "CANCELLED", "Mijoz firibgar ekan");
    await until(() => /bekor qilindi/i.test(seen(TG.client)) && seen(TG.driver).includes("endi sizda emas"));
    expect(seen(TG.client)).not.toContain("firibgar");
  });

  it("haydovchi almashtirilsa: yangisiga topshiriq, eskisiga xabar", async () => {
    const o = await order({ ...DRIVER, status: "YETKAZILMOQDA" });
    const r = await patchOrder(req({ driverName: "Sanjar", driverPhone: "998908002002" }, "PATCH"), { params: Promise.resolve({ id: o.id }) });
    expect(r.status).toBe(200);
    await until(() => seen(TG.driver2).includes("Sizga yetkazish biriktirildi") && seen(TG.driver).includes("endi sizda emas"));
    // Raqam formati o'zgarsa - bu almashish emas
    reset();
    await patchOrder(req({ driverPhone: "+998 90 800 20 02" }, "PATCH"), { params: Promise.resolve({ id: o.id }) });
    await settle();
    expect(seen(TG.driver2)).toBe("");
  });

  it("Telegram osilib qolsa ham ERPdagi xodim kutmaydi", async () => {
    const o = await order(DRIVER);
    net.latency = 4000;
    const t = Date.now();
    await move(o.id, "YETKAZILMOQDA");
    expect(Date.now() - t).toBeLessThan(1500);
    net.latency = 0;
    await settle(4200);
  });

  it("mijoz 'olmadim' desa ERPda ogohlantirish va guruhga xabar", async () => {
    const o = await order({ status: "YAKUNLANDI" });
    await bot.tap(TG.client, `deny_receipt:${o.id}`);
    expect(await prisma.notification.count({ where: { title: { contains: o.orderNumber } } })).toBe(1);
    expect(seen(GROUP)).toContain(o.orderNumber);
    expect(btn(TG.client, /Endi oldim/)).toBe(`confirm_receipt:${o.id}`);
  });
});

describe("moliya -> mijoz va ta'minotchi", () => {
  it("mijozdan kirim: xabar va jonli kartadagi qoldiq yangilanadi", async () => {
    const o = await order();
    await prisma.telegramOrderCard.create({ data: { orderId: o.id, chatId: String(TG.client), messageId: 777 } });
    const r = await createTx(req({ kind: "IN", date: tashkentToday(), counterpartyId: ids.client, orderId: o.id, accountId: ids.uzs, amount: 400_000 }));
    expect(r.status, await r.clone().text()).toBe(200);
    await until(() => seen(TG.client).includes("To'lovingiz qabul qilindi") && cardEdits().length > 0);
    expect(seen(TG.client)).toContain("600 000");
    expect(JSON.parse(String(cardEdits()[0].body.chat_data)).r).toContain("600");
  });
  it("ta'minotchiga chiqim: to'lov va qolgan hisob aytiladi", async () => {
    const r = await createTx(req({ kind: "OUT", date: tashkentToday(), counterpartyId: ids.supplier, accountId: ids.uzs, amount: 2_000_000 }));
    expect(r.status, await r.clone().text()).toBe(200);
    await until(() => seen(TG.supplier).includes("Sizga to'lov qildik"));
    const left = (await prisma.counterparty.findUnique({ where: { id: ids.supplier } }))!.balanceValue;
    expect(left).toBe(3_000_000);
    expect(seen(TG.supplier)).toContain("3 000 000");
  });
  it("qabul: bir nechta qator bitta xabar bo'lib boradi, narx ko'rinmaydi", async () => {
    const [p, p2] = await prisma.catalogProduct.findMany({ where: { status: "active" }, take: 2 });
    const wh = (await prisma.warehouse.findFirst({ where: { isActive: true } }))!;
    for (const x of [p, p2]) {
      const r = await receiveLot(req({ catalogProductId: x.id, warehouseId: wh.id, qty: 12, cost: 98765, supplierId: ids.supplier, invoiceNo: "HF-77" }));
      expect(r.status, await r.clone().text()).toBe(200);
    }
    await until(() => seen(TG.supplier).includes("qabul qilindi"));
    await settle(300);
    expect(calls.filter((c) => c.body.chat_id === TG.supplier)).toHaveLength(1);
    expect(seen(TG.supplier)).toContain("HF-77");
    expect(seen(TG.supplier)).not.toMatch(/98\s?765/);
  });
});

describe("mijoz: vidjetli katalog va so'rovlar", () => {
  it("vidjetda sonlar tanlanadi -> savat -> joylashuv -> buyurtma", async () => {
    await prisma.order.deleteMany({ where: { clientId: ids.client, channel: "TELEGRAM" } });
    await setMeta(ids.client, { telegram_id: TG.client, widgets: "yes" });
    await bot.text(TG.client, "📦 Yangi buyurtma");
    for (let i = 0; i < 3 && !widgets(TG.client).length; i++) await bot.tap(TG.client, btn(TG.client, /\(\d+\)$/));
    expect(widgets(TG.client)).toHaveLength(1);
    const draft = (await metaOf(ids.client)).order_draft as { w: { m: number; p: string[] } };
    await bot.widget(TG.client, "c:0x5", draft.w.m);
    expect(seen(TG.client)).toContain("Savatingiz");
    // Xuddi shu son qayta yuborilsa - qo'shilib ketmaydi
    await bot.widget(TG.client, "c:0x5", draft.w.m);
    expect(((await metaOf(ids.client)).order_draft as { items: unknown[] }).items).toEqual([{ pid: draft.w.p[0], qty: 5 }]);
    // Eski yoki buzilgan so'rov savatni o'zgartirmaydi
    await bot.widget(TG.client, "c:0x9", 1);
    await bot.widget(TG.client, "c:99x9", draft.w.m);
    expect(((await metaOf(ids.client)).order_draft as { items: { qty: number }[] }).items[0].qty).toBe(5);
    await bot.tap(TG.client, "co:go");
    await rawPost({ update_id: newUpdateId(), message: { message_id: 1, from: { id: TG.client }, chat: { id: TG.client, type: "private" }, location: { latitude: 41.311, longitude: 69.24 } } });
    await bot.tap(TG.client, btn(TG.client, /Buyurtmani yuborish/));
    const made = await prisma.order.findMany({ where: { clientId: ids.client, channel: "TELEGRAM" }, include: { items: true } });
    expect(made).toHaveLength(1);
    expect(made[0].items[0].quantity).toBe(5);
    expect(made[0].deliveryAddress).toContain("41.311");
    expect(violations).toEqual([]);
  });
  it("menyuda yo'q gap: menejerga yuborish taklif qilinadi va bir marta ketadi", async () => {
    await bot.text(TG.client, "Ertaga soat 10 da olib kelsangiz bo'ladimi?");
    const yes = btn(TG.client, /Ha, yuborish/);
    const m = Math.max(...Object.keys((await metaOf(ids.client)).pending_requests as object).map(Number));
    await Promise.all([bot.tap(TG.client, yes, m), bot.tap(TG.client, yes, m)]);
    await settle();
    expect(calls.filter((c) => String(c.body.chat_id) === GROUP)).toHaveLength(1);
    expect(seen(GROUP)).toContain("soat 10");
  });
  it("rasm yoki stiker yuborilsa ham javob bor", async () => {
    await rawPost({ update_id: newUpdateId(), message: { message_id: 1, from: { id: TG.client }, chat: { id: TG.client, type: "private" }, sticker: {} } });
    expect(seen(TG.client)).toContain("matn yoki ovozli");
  });
  it("mijoz miqdorni ovozda aytadi", async () => {
    const p = (await prisma.catalogProduct.findFirst({ where: { status: "active", basePrice: { gt: 0 }, unitType: "DONA" } }))!;
    await setMeta(ids.plain, { telegram_id: TG.plain, widgets: new Date().toISOString() });
    await bot.tap(TG.plain, `co:p:${p.id}`);
    await bot.voice(TG.plain, "yigirma besh dona");
    const d = (await metaOf(ids.plain)).order_draft as { items: { pid: string; qty: number }[] } | undefined;
    expect(d?.items).toEqual([{ pid: p.id, qty: 25 }]);
  });
});

describe("nosozlik va himoya (tekshiruvda topilganlar)", () => {
  const bad = (code: number, d: string) => new Response(JSON.stringify({ ok: false, error_code: code, description: d }), { status: code });
  const cart = async (tg: number) => {
    const p = (await prisma.catalogProduct.findFirst({ where: { status: "active", basePrice: { gt: 0 }, unitType: "DONA" } }))!;
    await bot.tap(tg, `co:q:${p.id}:5`);
    await bot.tap(tg, "co:go");
    await bot.text(tg, "Sergeli 7-mavze, 3-uy");
    return { p, ok: btn(tg, /Buyurtmani yuborish/) };
  };
  const tgOrders = (id: string) => prisma.order.count({ where: { clientId: id, channel: "TELEGRAM" } });
  beforeEach(async () => {
    await setMeta(ids.plain, { telegram_id: TG.plain, widgets: new Date().toISOString() });
    await setMeta(ids.client, { telegram_id: TG.client, widgets: "yes" });
  });

  it("buyurtma yozilgach Telegram ishlamay qolsa: mijozga 'xato' deyilmaydi, guruh biladi, savat bo'shaydi", async () => {
    const { ok } = await cart(TG.client);
    const n = await tgOrders(ids.client);
    net.override = (m, b) => (b.chat_id === TG.client && m !== "answerCallbackQuery" ? bad(500, "Internal") : null);
    await bot.tap(TG.client, ok);
    expect(await tgOrders(ids.client)).toBe(n + 1);
    expect(toasts().join()).not.toMatch(/xato/i);
    await until(() => seen(GROUP).includes("Telegramdan yangi buyurtma"));
    net.override = null;
    await bot.tap(TG.client, ok);
    expect(await tgOrders(ids.client)).toBe(n + 1);
  });
  it("tasdiq oynasidan keyin narx o'zgarsa - yozilmaydi, yangi hisob ko'rsatiladi", async () => {
    const { p, ok } = await cart(TG.plain);
    const n = await tgOrders(ids.plain);
    await prisma.catalogProduct.update({ where: { id: p.id }, data: { basePrice: p.basePrice! + 1000 } });
    try {
      await bot.tap(TG.plain, ok);
      expect(await tgOrders(ids.plain)).toBe(n);
      const fresh = btn(TG.plain, /Buyurtmani yuborish/);
      expect(fresh).not.toBe(ok);
      await bot.tap(TG.plain, fresh);
      expect(await tgOrders(ids.plain)).toBe(n + 1);
    } finally {
      await prisma.catalogProduct.update({ where: { id: p.id }, data: { basePrice: p.basePrice } });
    }
  });
  it("buyurtma boshqa mijozga o'tkazilsa, eski mijozning kartasi yangilanmaydi", async () => {
    const o = await order({ ...DRIVER, clientId: ids.plain });
    await prisma.telegramOrderCard.create({ data: { orderId: o.id, chatId: String(TG.client), messageId: 909 } });
    await move(o.id, "YETKAZILMOQDA");
    await until(() => seen(TG.plain).includes(o.orderNumber));
    expect(cardEdits()).toHaveLength(0);
    expect(seen(TG.client)).toBe("");
    expect(await prisma.telegramOrderCard.count({ where: { orderId: o.id } })).toBe(0);
  });
  it("ERPda telefon almashtirilsa eski odam kira olmaydi; format o'zgarishi uzmaydi", async () => {
    const save = (phone: string) => patchParty(req({ phone }, "PATCH"), { params: Promise.resolve({ id: ids.plain }) });
    expect((await save("998908001002")).status).toBe(200);
    expect((await metaOf(ids.plain)).telegram_id).toBe(TG.plain);
    expect((await save("+998 90 800 19 99")).status).toBe(200);
    await bot.text(TG.plain, "💳 Qarzim qancha?");
    expect(seen(TG.plain)).toContain("telefon raqamingizni yuboring");
    await save("+998 90 800 10 02");
  });
  it("ishdan bo'shatilgan haydovchi yetkazishlarni ko'rmaydi", async () => {
    await setEmployeeActive(ids.driver2, false, auth.session as never);
    await bot.text(TG.driver2, "📋 Yetkazishlarim");
    expect(seen(TG.driver2)).toContain("telefon raqamingizni yuboring");
    await setEmployeeActive(ids.driver2, true, auth.session as never);
  });
  it("ketma-ket ikki savol: ikkalasi ham menejerga yetadi", async () => {
    await bot.text(TG.client, "Birinchi savol: chegirma bormi?");
    const a = calls.filter((c) => /yuboraymi/.test(String(c.body.text))).length;
    const last = async () => Math.max(...Object.keys((await metaOf(ids.client)).pending_requests as object).map(Number));
    const m1 = await last();
    await bot.text(TG.client, "Ikkinchi savol: ertaga ochiqmisiz?");
    const m2 = await last();
    await bot.text(TG.client, "📦 Yangi buyurtma");
    await bot.tap(TG.client, "rq:yes", m1);
    await bot.tap(TG.client, "rq:yes", m2);
    await settle();
    expect(a).toBe(1);
    expect(seen(GROUP)).toContain("chegirma");
    expect(seen(GROUP)).toContain("ertaga ochiqmisiz");
  });
  it("haydovchi ekrani yangilanmasa ham mijoz va guruh xabardor bo'ladi", async () => {
    const o = await order({ ...DRIVER, status: "YETKAZILMOQDA", clientId: ids.plain });
    net.override = (m, b) => (b.chat_id === TG.driver ? bad(500, "Internal") : null);
    await bot.tap(TG.driver, `deliver!:${o.id}`);
    await until(() => seen(TG.plain).includes("Oldingizmi?") && seen(GROUP).includes(o.orderNumber));
  });
  it("juda uzun manzil xabarni buzmaydi", async () => {
    const o = await order({ ...DRIVER, clientId: ids.plain, deliveryAddress: "<Katta> & ko'cha ".repeat(120) });
    await move(o.id, "YETKAZILMOQDA");
    await until(() => seen(TG.plain).includes(o.orderNumber) && seen(TG.driver).includes(o.orderNumber));
    expect(violations).toEqual([]);
  });
  it("boshqa valyutadagi to'lovda ta'minotchiga noto'g'ri qoldiq aytilmaydi", async () => {
    const r = await createTx(req({ kind: "OUT", date: tashkentToday(), counterpartyId: ids.supplier, accountId: ids.usd, amount: 500 }));
    expect(r.status, await r.clone().text()).toBe(200);
    await until(() => seen(TG.supplier).includes("Sizga to'lov qildik"));
    expect(seen(TG.supplier)).not.toMatch(/qolgan qarzimiz|yopildi|oldindan/i);
  });
});

describe("xodim: qoralamani tuzatish", () => {
  const lastDraft = () => prisma.telegramFinanceDraft.findFirst({ where: { userId: ids.staff }, orderBy: { createdAt: "desc" } });
  it("ovoz bitta xabarda qoralamaga aylanadi; summa, sana va izoh tugma bilan tuzatiladi", async () => {
    await bot.voice(TG.staff, "kassadan besh yuz ming so'm transportga to'ladim");
    expect(calls.filter((c) => c.method === "sendMessage" && c.body.chat_id === TG.staff)).toHaveLength(1);
    expect(seen(TG.staff)).toContain("500 000");
    const id = (await lastDraft())!.id;
    await bot.tap(TG.staff, btn(TG.staff, /Summa/));
    await bot.text(TG.staff, "600 ming");
    expect(seen(TG.staff)).toContain("600 000");
    await bot.tap(TG.staff, btn(TG.staff, /Sana/));
    await bot.tap(TG.staff, btn(TG.staff, /Kecha/));
    await bot.tap(TG.staff, btn(TG.staff, /Izoh/));
    await bot.voice(TG.staff, "Yunusobodga yuk");
    const ok = btn(TG.staff, /Tasdiqlash/);
    await Promise.all([bot.tap(TG.staff, ok), bot.tap(TG.staff, ok), bot.tap(TG.staff, ok)]);
    const d = (await prisma.telegramFinanceDraft.findUnique({ where: { id } }))!;
    expect(d.status).toBe("DONE");
    const pays = await prisma.payment.findMany({ where: { createdById: ids.staff, description: { contains: "Yunusobod" } } });
    expect(pays).toHaveLength(1);
    expect(pays[0].amount).toBe(600_000);
    expect(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" }).format(pays[0].date)).toBe(
      new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" }).format(new Date(Date.now() - 86_400_000))
    );
    expect(buttons(TG.staff).some((b) => b.url?.startsWith("https://erp.example.test"))).toBe(true);
    expect(violations).toEqual([]);
  });
  it("valyuta o'zgarsa hisob ham mos valyutaga o'tadi", async () => {
    await bot.text(TG.staff, "kassadan 500 ming so'm transportga to'ladim");
    await bot.tap(TG.staff, btn(TG.staff, /Summa/));
    await bot.text(TG.staff, "150 dollar");
    const p = (await lastDraft())!.payload as Record<string, unknown>;
    expect(p).toMatchObject({ amount: 150, currency: "USD", accountId: ids.usd });
    await bot.tap(TG.staff, btn(TG.staff, /Bekor/));
  });
  it("tuzatish kutilayotganda to'liq yangi gap aytilsa - yangi qoralama", async () => {
    await bot.text(TG.staff, "kassadan 500 ming so'm transportga to'ladim");
    const first = (await lastDraft())!.id;
    await bot.tap(TG.staff, btn(TG.staff, /Summa/));
    await bot.text(TG.staff, "kassadan 70 ming so'm tushlikka to'ladim bugun");
    const now = (await lastDraft())!;
    expect(now.id).not.toBe(first);
    expect((await prisma.telegramFinanceDraft.findUnique({ where: { id: first } }))!.payload).toMatchObject({ amount: 500_000 });
  });
  it("hisoblar va bugungi yozuvlar", async () => {
    await bot.text(TG.staff, "💼 Hisoblar");
    expect(seen(TG.staff)).toContain("E2E F Kassa");
    await bot.text(TG.staff, "🧾 Bugungi yozuvlar");
    expect(seen(TG.staff)).toContain("Bugungi yozuvlar");
  });
  it("bloklangan xodim eski qoralama bilan ham yozolmaydi", async () => {
    await bot.text(TG.staff, "kassadan 90 ming so'm transportga to'ladim");
    const ok = btn(TG.staff, /Tasdiqlash/);
    await prisma.user.update({ where: { id: ids.staff }, data: { lockedUntil: new Date(Date.now() + 3600_000) } });
    const before = await prisma.payment.count({ where: { createdById: ids.staff } });
    await bot.tap(TG.staff, ok);
    expect(await prisma.payment.count({ where: { createdById: ids.staff } })).toBe(before);
    await bot.text(TG.staff, "💼 Hisoblar");
    expect(seen(TG.staff)).not.toContain("E2E F Kassa:");
    await prisma.user.update({ where: { id: ids.staff }, data: { lockedUntil: null } });
  });
  it("bir odam ham mijoz, ham xodim: moliyaviy gap qoralamaga, qolgani mijoz menyusiga", async () => {
    await bot.text(TG.both, "kassadan 80 ming so'm transportga to'ladim");
    expect(buttons(TG.both).some((b) => /Tasdiqlash/.test(b.text))).toBe(true);
    reset();
    await bot.text(TG.both, "💳 Qarzim qancha?");
    expect(seen(TG.both)).toContain("Qarzingiz yo'q");
  });
});

describe("guruh va tartib", () => {
  it("/chatid guruhda ishlaydi", async () => {
    await bot.text(TG.client, "/chatid", { id: -42, type: "group" });
    expect(seen(-42)).toContain("-42");
  });
  it("bir odamning tez ketma-ket bosishlari savatni buzmaydi", async () => {
    const ps = await prisma.catalogProduct.findMany({ where: { status: "active", basePrice: { gt: 0 }, unitType: "DONA" }, take: 4 });
    await setMeta(ids.plain, { telegram_id: TG.plain, widgets: new Date().toISOString() });
    await Promise.all(ps.map((p) => bot.tap(TG.plain, `co:q:${p.id}:5`)));
    expect(((await metaOf(ids.plain)).order_draft as { items: unknown[] }).items).toHaveLength(ps.length);
  });
  it("uzoq ish webhookni 8 soniyadan ortiq ushlab turmaydi, lekin oxirigacha bajariladi", async () => {
    net.latency = 6000;
    const t = Date.now();
    await bot.voice(TG.staff, "kassadan 55 ming so'm transportga to'ladim");
    expect(Date.now() - t).toBeLessThan(8800);
    net.latency = 0;
    await until(async () => (await prisma.telegramFinanceDraft.count({ where: { userId: ids.staff, sourceText: { contains: "55 ming" } } })) === 1, 15_000);
  });
});

describe("kirish kodi boti (2FA)", () => {
  const two = (u: unknown, secret = "e2e-2fa") =>
    twoFa(new Request("http://erp.test/2fa", { method: "POST", headers: { "x-telegram-bot-api-secret-token": secret === "x" ? secret : webhookSecret() }, body: JSON.stringify(u) }));
  it("kalitsiz so'rov rad etiladi", async () => {
    expect((await two({}, "x")).status).toBe(401);
  });
  it("xodim o'z raqami bilan ulanadi va asosiy botda darhol ishlay oladi", async () => {
    const cp = await party("newEmp", "EMPLOYEE", "E2E F Yangi xodim", "+998 90 800 40 01", null, { employee: { create: { position: "Kassir" } } });
    const u = await prisma.user.create({ data: { username: "tge2e_f_new", password: "x", name: "E2E f_new", role: "RAHBAR" } });
    await prisma.employee.update({ where: { counterpartyId: cp }, data: { userId: u.id } });
    // avval asosiy botga kirsa - nima qilishni tushuntiradi
    await bot.contact(TG.newStaff, "998908004001");
    expect(seen(TG.newStaff)).toContain("Telegramni ulash");
    await two({ message: { chat: { id: TG.newStaff, type: "private" }, from: { id: TG.newStaff }, contact: { phone_number: "998908004001", user_id: 1 } } });
    expect((await prisma.user.findUnique({ where: { id: u.id } }))!.telegramChatId).toBeNull();
    await two({ message: { chat: { id: TG.newStaff, type: "private" }, from: { id: TG.newStaff }, contact: { phone_number: "998908004001", user_id: TG.newStaff } } });
    expect((await prisma.user.findUnique({ where: { id: u.id } }))!.telegramChatId, seen(TG.newStaff)).toBe(String(TG.newStaff));
    reset();
    await bot.text(TG.newStaff, "kassadan 45 ming so'm transportga to'ladim");
    expect(buttons(TG.newStaff).some((b) => /Tasdiqlash/.test(b.text))).toBe(true);
  });
});

describe("eslatmalar", () => {
  it("qarz eslatmasi: bloklagan mijoz sanalmaydi, qolganlarga yetadi", async () => {
    await order({ clientId: ids.plain, agreedAmount: 777_000 });
    net.override = (m, b) => (m === "sendMessage" && b.chat_id === TG.client ? new Response(JSON.stringify({ ok: false, error_code: 403, description: "Forbidden: bot was blocked by the user" }), { status: 403 }) : null);
    const r = await runDebtReminderJob();
    const ok = calls.filter((c) => c.method === "sendMessage" && /Qarz eslatmasi/.test(String(c.body.text)) && c.body.chat_id !== TG.client);
    expect(r.notified).toBe(ok.length);
    const debt = (await clientDebt(prisma, ids.plain)).byCurrency.UZS!;
    expect(debt).toBeGreaterThanOrEqual(777_000);
    expect(seen(TG.plain)).toContain(debt.toLocaleString("ru-RU").replace(/\u00a0/g, " "));
  });
  it("bir kunda faqat bir marta (server qayta ishga tushsa ham)", async () => {
    const key = `job:test-${Date.now()}`;
    expect(await claimDay(key, "2026-12-18")).toBe(true);
    expect(await claimDay(key, "2026-12-18")).toBe(false);
    expect(await claimDay(key, "2026-12-25")).toBe(true);
    await prisma.setting.delete({ where: { key } });
  });
  it("vazifa va takroriy to'lov eslatmalari xatosiz ishlaydi", async () => {
    await runTaskReminderJob();
    await runRecurringReminderJob();
    await settle();
    expect(violations).toEqual([]);
  });
});
