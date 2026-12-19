import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { clientDebt } from "@/lib/debts";
import { bot, btn, buttons, calls, net, newUpdateId, rawPost, reset, seen, settle, toasts, until, violations } from "./harness";

// Har bir rol uchun alohida Telegram foydalanuvchisi
const TG = { client: 7001, client2: 7002, driver: 7101, oldDriver: 7102, supplier: 7201, staff: 7301, viewer: 7302, stranger: 7999 };
const GROUP = "-100500";
const ids: Record<string, string> = {};

async function party(key: string, type: "CLIENT" | "SUPPLIER" | "EMPLOYEE" | "OTHER", name: string, phone: string, extra = {}) {
  const c = await prisma.counterparty.create({ data: { type, name, phone, ...extra } });
  ids[key] = c.id;
  return c;
}
async function order(key: string, data: Record<string, unknown>) {
  const o = await prisma.order.create({
    data: {
      orderNumber: `TG-${key}-${Math.floor(Math.random() * 1e9)}`,
      type: "RETAIL",
      status: "YETKAZILMOQDA",
      clientId: ids.client,
      clientNameSnapshot: "Mijoz",
      agreedAmount: 1_000_000,
      ...data,
    } as never,
  });
  ids[key] = o.id;
  return o;
}

beforeAll(async () => {
  for (const u of await prisma.user.findMany({ where: { username: { startsWith: "tge2e_" } }, select: { id: true } })) {
    await prisma.telegramFinanceDraft.deleteMany({ where: { userId: u.id } });
    await prisma.user.update({ where: { id: u.id }, data: { telegramChatId: null, isActive: false, username: `old_${u.id}` } });
  }
  await prisma.counterparty.updateMany({ where: { metadata: { path: ["telegram_id"], gte: 7000 } }, data: { metadata: {}, deletedAt: new Date() } });
  await prisma.counterparty.updateMany({ where: { name: { startsWith: "E2E " } }, data: { deletedAt: new Date() } });
  // ERP telefonni aynan shu ko'rinishda (bo'shliqlar bilan) saqlaydi
  await party("client", "CLIENT", "E2E Mijoz <Aziz>", "+998 90 700 10 01", { metadata: { crm: "saqlansin" }, clientProfile: { create: {} } });
  await party("client2", "CLIENT", "E2E Ikkinchi", "+998 90 700 10 02", { clientProfile: { create: {} } });
  await party("driver", "EMPLOYEE", "E2E Otabek", "+998 90 700 20 01", { employee: { create: { position: "Haydovchi", carNumber: "01A012QA" } } });
  await party("oldDriver", "OTHER", "E2E Eski (haydovchi)", "+998907002002");
  await party("supplier", "SUPPLIER", "E2E Taminotchi", "+998 90 700 30 01", { balanceValue: 1500, balanceCurrency: "USD", supplierProfile: { create: {} } });
  const mk = (n: string, role: string, tg: number) =>
    prisma.user.create({ data: { username: `tge2e_${n}`, password: "x", name: `E2E ${n}`, role: role as never, telegramChatId: String(tg) } });
  ids.staff = (await mk("rahbar", "RAHBAR", TG.staff)).id;
  ids.viewer = (await mk("omborchi", "OMBORCHI", TG.viewer)).id;
  const acc = await prisma.account.create({ data: { name: "E2E Kassa", type: "CASH", currency: "UZS", balanceCache: 10_000_000 } as never });
  ids.acc = acc.id;
  // Bitta valyutada bitta kassa bo'lsin (hisob o'zi tanlanadi)
  await prisma.account.updateMany({ where: { currency: "UZS", type: "CASH", NOT: { id: acc.id } }, data: { isActive: false } });
});
afterAll(() => prisma.$disconnect());
beforeEach(reset);

describe("tanishuv", () => {
  it("ERPda saqlangan telefon (bo'shliqli) bilan mijoz kiradi", async () => {
    await bot.contact(TG.client, "998907001001");
    expect(seen(TG.client)).toContain("E2E Mijoz <Aziz>".replace(/<.*?>/g, "").trim());
    const c = await prisma.counterparty.findUnique({ where: { id: ids.client } });
    expect((c!.metadata as Record<string, unknown>).telegram_id).toBe(TG.client);
  });
  it("kartadagi boshqa metadata o'chib ketmaydi", async () => {
    const c = await prisma.counterparty.findUnique({ where: { id: ids.client } });
    expect((c!.metadata as Record<string, unknown>).crm).toBe("saqlansin");
  });
  it("birovning kontaktini yuborgan odam kira olmaydi", async () => {
    await bot.contact(TG.stranger, "998907001002", 424242);
    const c = await prisma.counterparty.findUnique({ where: { id: ids.client2 } });
    expect((c!.metadata as Record<string, unknown> | null)?.telegram_id).toBeUndefined();
    expect(seen(TG.stranger)).not.toContain("E2E Ikkinchi");
  });
  it("egasi ko'rsatilmagan (qo'lda yozilgan) kontakt ham o'tmaydi", async () => {
    await rawPost({ update_id: newUpdateId(), message: { message_id: 1, from: { id: TG.stranger }, chat: { id: TG.stranger, type: "private" }, contact: { phone_number: "998907001002", first_name: "x" } } });
    const c = await prisma.counterparty.findUnique({ where: { id: ids.client2 } });
    expect((c!.metadata as Record<string, unknown> | null)?.telegram_id).toBeUndefined();
  });
  it("bazada yo'q raqamga tushunarli javob va qayta urinish tugmasi", async () => {
    await bot.contact(TG.stranger, "998931112233");
    expect(seen(TG.stranger)).toMatch(/topilmadi|topa olmadim/);
  });
  it("tanish foydalanuvchiga /start menyu bilan javob beradi", async () => {
    await bot.text(TG.client, "/start");
    expect(seen(TG.client)).toContain("E2E Mijoz");
  });
  it("maxfiy kalitsiz so'rov rad etiladi", async () => {
    expect((await rawPost({}, "notogri")).status).toBe(401);
  });
});

describe("mijoz", () => {
  it("qarz ERPdagi yagona hisob bilan bir xil (valyuta alohida, ortiqcha to'lov aralashmaydi)", async () => {
    await order("debt1", { agreedAmount: 1_000_000, paidAmount: 200_000 });
    await order("debt2", { agreedAmount: 300_000, paidAmount: 900_000 });
    await order("debt3", { agreedAmount: 50, paidAmount: 0, orderCurrency: "USD" });
    const d = await clientDebt(prisma, ids.client);
    expect(d.byCurrency).toEqual({ UZS: 800_000, USD: 50 });
    await bot.text(TG.client, "💳 Qarzim qancha?");
    expect(seen(TG.client)).toContain("800 000");
    expect(seen(TG.client)).toContain("$50.00");
  });
  it("buyurtmalar ro'yxati", async () => {
    await bot.text(TG.client, "🛒 Buyurtmalarim");
    expect(seen(TG.client)).toContain("TG-debt1");
  });
  it("katalog -> savat -> manzil -> buyurtma; ikki marta bosilsa ham bitta buyurtma", async () => {
    await prisma.order.deleteMany({ where: { clientId: ids.client, channel: "TELEGRAM" } });
    net.override = (m) => (m === "sendWidget" ? new Response(JSON.stringify({ ok: false, error_code: 400, description: "Bad Request: widgets off" }), { status: 400 }) : null);
    await bot.text(TG.client, "📦 Yangi buyurtma");
    for (let i = 0; i < 3 && !buttons(TG.client).some((b) => b.callback_data?.startsWith("co:p:")); i++) await bot.tap(TG.client, btn(TG.client, /\(\d+\)$/));
    await bot.tap(TG.client, buttons(TG.client).find((b) => b.callback_data?.startsWith("co:p:"))!.callback_data!);
    await bot.text(TG.client, "7");
    expect(seen(TG.client)).toContain("Jami");
    await bot.tap(TG.client, "co:go");
    await bot.text(TG.client, "Toshkent, Bugungi ko'cha 5");
    expect(seen(TG.client)).toContain("Bugungi ko'cha 5");
    const ok = btn(TG.client, /Buyurtmani yuborish/);
    await Promise.all([bot.tap(TG.client, ok), bot.tap(TG.client, ok)]);
    await settle();
    const made = await prisma.order.findMany({ where: { clientId: ids.client, channel: "TELEGRAM" }, include: { items: true } });
    expect(made).toHaveLength(1);
    expect(made[0].items[0].quantity).toBe(7);
    expect(made[0].deliveryAddress).toContain("Bugungi");
    expect(seen(GROUP)).toContain(made[0].orderNumber);
  });
  it("begona odam birovning buyurtmasini tasdiqlay olmaydi", async () => {
    await order("rcpt", { status: "YAKUNLANDI", receiverPhone: "+998 90 700 10 01" });
    await bot.tap(TG.stranger, `confirm_receipt:${ids.rcpt}`);
    expect((await prisma.order.findUnique({ where: { id: ids.rcpt } }))!.receiverConfirmedAt).toBeNull();
    await bot.tap(TG.client, `confirm_receipt:${ids.rcpt}`);
    expect((await prisma.order.findUnique({ where: { id: ids.rcpt } }))!.receiverConfirmedAt).not.toBeNull();
  });
});

describe("haydovchi", () => {
  it("ERPda xodim (Haydovchi) sifatida ochilgan haydovchi kiradi va yetkazishni yopadi", async () => {
    await order("del", { driverPhone: "+998 90 700 20 01", deliveryAddress: "Chilonzor 5", receiverPhone: "+998 90 700 10 01", deliveryCost: 50_000 });
    await bot.contact(TG.driver, "+998907002001");
    expect(seen(TG.driver)).toMatch(/haydovchi/i);
    await bot.text(TG.driver, "📋 Bugungi yetkazishlar");
    const num = (await prisma.order.findUnique({ where: { id: ids.del } }))!.orderNumber;
    expect(seen(TG.driver)).toContain(num);
    await bot.tap(TG.driver, btn(TG.driver, /Yetkazdim/));
    if (buttons(TG.driver).some((b) => /Ha/.test(b.text))) {
      const yes = btn(TG.driver, /Ha/);
      await Promise.all([bot.tap(TG.driver, yes), bot.tap(TG.driver, yes)]);
    }
    await settle();
    const o = await prisma.order.findUnique({ where: { id: ids.del }, include: { statusHistory: true } });
    expect(o!.status).toBe("YAKUNLANDI");
    expect(o!.deliveredAt).not.toBeNull();
    expect(o!.statusHistory.filter((h) => h.toStatus === "YAKUNLANDI")).toHaveLength(1);
    expect(seen(GROUP)).toContain(num);
    expect(seen(TG.client)).toContain("Oldingizmi");
  });
  it("eski turdagi (OTHER) haydovchi ham ishlaydi, ikki marta tez bosilsa bitta yozuv", async () => {
    await order("del2", { driverPhone: "+998 90 700 20 02" });
    await bot.contact(TG.oldDriver, "998907002002");
    await Promise.all([bot.tap(TG.oldDriver, `deliver:${ids.del2}`), bot.tap(TG.oldDriver, `deliver:${ids.del2}`)]);
    if (buttons(TG.oldDriver).some((b) => /Ha/.test(b.text))) {
      const yes = btn(TG.oldDriver, /Ha/);
      await Promise.all([bot.tap(TG.oldDriver, yes), bot.tap(TG.oldDriver, yes)]);
    }
    const h = await prisma.orderStatusHistory.count({ where: { orderId: ids.del2, toStatus: "YAKUNLANDI" } });
    expect(h).toBe(1);
  });
  it("birovning buyurtmasini yopa olmaydi", async () => {
    await order("del3", { driverPhone: "+998 90 700 20 01" });
    await bot.tap(TG.oldDriver, `deliver:${ids.del3}`);
    await bot.tap(TG.oldDriver, `deliver!:${ids.del3}`);
    expect((await prisma.order.findUnique({ where: { id: ids.del3 } }))!.status).toBe("YETKAZILMOQDA");
  });
  it("yo'l kira hisobi", async () => {
    await bot.text(TG.driver, "💰 Yo'l kira");
    expect(seen(TG.driver)).toContain("50 000");
  });
});

describe("ta'minotchi", () => {
  it("hisob-kitob va to'lovlar", async () => {
    await bot.contact(TG.supplier, "+998 90 700 30 01");
    await bot.text(TG.supplier, "📊 Hisob-kitobimiz");
    expect(seen(TG.supplier)).toMatch(/1[ ,]500/);
    await bot.text(TG.supplier, "💰 To'lovlar tarixi");
    expect(seen(TG.supplier)).toMatch(/to'lov/i);
  });
});

describe("xodim: ovozli kirim-chiqim", () => {
  it("ovoz -> qoralama -> tasdiqlash -> tranzaksiya; ikki marta bosilsa bitta yozuv", async () => {
    const before = (await prisma.account.findUnique({ where: { id: ids.acc } }))!.balanceCache;
    await bot.voice(TG.staff, "Kassadan besh yuz ming so'm transport uchun to'ladim");
    await until(() => buttons(TG.staff).some((b) => /Tasdiqlash/.test(b.text)));
    expect(seen(TG.staff)).toContain("500 000");
    const ok = btn(TG.staff, /Tasdiqlash/);
    await Promise.all([bot.tap(TG.staff, ok), bot.tap(TG.staff, ok)]);
    await settle();
    const pays = await prisma.payment.findMany({ where: { accountId: ids.acc } });
    expect(pays).toHaveLength(1);
    expect(pays[0].amount).toBe(500_000);
    expect((await prisma.account.findUnique({ where: { id: ids.acc } }))!.balanceCache).toBe(before - 500_000);
    expect(seen(TG.staff)).toContain("Yozildi");
  });
  it("ruxsati yo'q xodim yozolmaydi", async () => {
    await bot.text(TG.viewer, "Chiqim 200000 transport");
    expect(seen(TG.viewer)).toMatch(/ruxsat/);
    expect(await prisma.telegramFinanceDraft.count({ where: { userId: ids.viewer } })).toBe(0);
  });
  it("ovoz xizmati ishlamasa - tushunarli xabar", async () => {
    net.transcript = new Error("down");
    await rawPost({ update_id: newUpdateId(), message: { message_id: 1, from: { id: TG.staff }, chat: { id: TG.staff, type: "private" }, voice: { file_id: "f", duration: 3 } } });
    await until(() => /matn qilib yozing/.test(seen(TG.staff)), 15_000);
  });
  it("summasiz xabar - yo'riqnoma", async () => {
    await bot.text(TG.staff, "transport uchun to'ladim");
    expect(seen(TG.staff)).toMatch(/summa|Kirim-chiqim/i);
  });
});

describe("barqarorlik", () => {
  it("guruhda yozilgan oddiy gapga javob bermaydi va qarzni oshkor qilmaydi", async () => {
    await bot.text(TG.client, "💳 Qarzim qancha?", { id: Number(GROUP), type: "supergroup" });
    await bot.text(TG.stranger, "salom hammaga", { id: Number(GROUP), type: "supergroup" });
    expect(seen(GROUP)).toBe("");
  });
  it("Telegram 429 bersa kutib qayta yuboradi", async () => {
    let n = 0;
    net.override = (m) =>
      m === "sendMessage" && n++ === 0 ? new Response(JSON.stringify({ ok: false, error_code: 429, description: "Too Many Requests", parameters: { retry_after: 1 } }), { status: 429 }) : null;
    await bot.text(TG.client, "/start");
    expect(calls.filter((c) => c.method === "sendMessage").length).toBeGreaterThanOrEqual(2);
  });
  it("kutilmagan xato bo'lsa foydalanuvchi javobsiz qolmaydi", async () => {
    let n = 0;
    net.override = (m) => (m === "sendMessage" && n++ === 0 ? new Response(JSON.stringify({ ok: false, error_code: 400, description: "Bad Request: boom" }), { status: 400 }) : null);
    await bot.text(TG.client, "🛒 Buyurtmalarim");
    expect(seen(TG.client)).toMatch(/xato|qayta/i);
  });
  it("bitta update ikki marta kelsa bir marta ishlaydi", async () => {
    const u = { update_id: newUpdateId(), message: { message_id: 1, from: { id: TG.client }, chat: { id: TG.client, type: "private" }, text: "/start" } };
    await rawPost(u);
    const n = calls.length;
    await rawPost(u);
    expect(calls.length).toBe(n);
  });
  it("osilib qolgan Telegram so'rovi cheksiz kutilmaydi", async () => {
    const { sendMessage } = await import("@/lib/telegram");
    net.latency = 25_000;
    const t = Date.now();
    await expect(sendMessage(1, "x")).rejects.toThrow();
    expect(Date.now() - t).toBeLessThan(15_000);
  });
  it("noma'lum tugma bosilsa aylanib qolmaydi", async () => {
    await bot.tap(TG.stranger, "eski:tugma");
    expect(toasts().length).toBe(1);
  });
});

it("hech bir xabar Bot API qoidasini buzmagan (oxirgi sinov)", () => expect(violations).toEqual([]));
