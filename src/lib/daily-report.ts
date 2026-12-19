// Kunlik hisobot (OS-126): DB qatlami, Telegram qabul qilish va rahbarga kechki xulosa jobi.
// Scheduler xotirada (setInterval) EMAS: tashqi cron /api/cron/daily-report ni (CRON_SECRET bilan) chaqiradi.
// Job idempotent: bir kunga bir marta ketadi (Setting "job:daily-report" belgisi bazada).

import { prisma } from "@/lib/prisma";
import { clientDebts, formatDebt, type DebtByCurrency } from "@/lib/debts";
import { EFFECTIVE_PAYMENT_WHERE, directionOf, tashkentDayEnd, tashkentDayStart, tashkentToday } from "@/lib/finance-core";
import { claimDay } from "@/lib/jobs/scheduler";
import { sendMessage } from "@/lib/telegram";
import type { Currency } from "@prisma/client";
import {
  DAILY_REPORT_HELP,
  DEFAULT_CONFIG,
  formatDailySummary,
  isDailyReportText,
  normalizeConfig,
  parseDailyReport,
  reportAck,
  type DailyReportConfig,
  type MoneyByCur,
  type ReportRow,
  type SummaryInput,
} from "@/lib/daily-report-core";
import { staffKeyboard } from "@/lib/bot/menus";
import { noWriteText, type StaffUser } from "@/lib/finance-voice";

export { isDailyReportText };

export const CONFIG_KEY = "daily_report_config";
export const JOB_KEY = "job:daily-report";

const dateOnly = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

export async function loadConfig(): Promise<DailyReportConfig> {
  const s = await prisma.setting.findUnique({ where: { key: CONFIG_KEY } });
  return s ? normalizeConfig(s.value) : DEFAULT_CONFIG;
}

export async function saveConfig(cfg: DailyReportConfig): Promise<DailyReportConfig> {
  const clean = normalizeConfig(cfg);
  await prisma.setting.upsert({
    where: { key: CONFIG_KEY },
    create: { key: CONFIG_KEY, value: clean as unknown as object },
    update: { value: clean as unknown as object },
  });
  return clean;
}

// ── Xodimdan qabul qilish (Telegram) ─────────────────────────────

/**
 * Xodim hisobot yubordi. Bir xodim + bir kun = bitta yozuv (upsert): Telegram qayta yuborsa ham,
 * xodim ikki marta yozsa ham dublikat bo'lmaydi.
 */
export async function handleDailyReport(chatId: number, staff: StaffUser, text: string, source: "text" | "voice") {
  const reply = (t: string) => sendMessage(chatId, t, { reply_markup: staffKeyboard });
  if (staff.locked) return void (await reply(noWriteText(staff)));
  const parsed = parseDailyReport(text, tashkentToday());
  if (Object.keys(parsed.values).length === 0) {
    await reply(parsed.unclear.length ? "Summalarni tushunolmadim.\n\n" + DAILY_REPORT_HELP : DAILY_REPORT_HELP);
    return;
  }
  const reportDate = dateOnly(parsed.date);
  const existing = await prisma.dailyReport.findUnique({ where: { userId_reportDate: { userId: staff.id, reportDate } }, select: { id: true } });
  const data = {
    place: parsed.place,
    currency: parsed.currency,
    // Yangi xabarda aytilmagan maydon eski qiymatni o'chirmasin (xodim faqat tuzatish yuborishi mumkin)
    ...(parsed.values.salesTotal !== undefined ? { salesTotal: parsed.values.salesTotal } : {}),
    ...(parsed.values.cash !== undefined ? { cash: parsed.values.cash } : {}),
    ...(parsed.values.minus !== undefined ? { minus: parsed.values.minus } : {}),
    ...(parsed.values.debt !== undefined ? { debt: parsed.values.debt } : {}),
    ...(parsed.values.remainder !== undefined ? { remainder: parsed.values.remainder } : {}),
    source,
    rawText: text.slice(0, 1000),
  };
  await prisma.dailyReport.upsert({
    where: { userId_reportDate: { userId: staff.id, reportDate } },
    create: { userId: staff.id, reportDate, ...data },
    update: data,
  });
  await reply(reportAck(parsed, !!existing));
}

// ── Kechki xulosa ────────────────────────────────────────────────

const addTo = (o: MoneyByCur, cur: string, v: number) => void (o[cur] = (o[cur] ?? 0) + v);

/** Kun bo'yicha xulosa kirishini bazadan yig'adi. */
export async function gatherSummary(dateKey: string, cfg: DailyReportConfig): Promise<SummaryInput> {
  const [reports, payments, accounts, debts] = await Promise.all([
    prisma.dailyReport.findMany({ where: { reportDate: dateOnly(dateKey) }, orderBy: { createdAt: "asc" } }),
    prisma.payment.findMany({
      where: { date: { gte: tashkentDayStart(dateKey), lte: tashkentDayEnd(dateKey) }, type: { not: "TRANSFER" }, ...EFFECTIVE_PAYMENT_WHERE },
      select: { type: true, amount: true, currency: true },
    }),
    prisma.account.findMany({ where: { isActive: true }, select: { currency: true, balanceCache: true } }),
    clientDebts(prisma),
  ]);

  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set([...reports.map((r) => r.userId), ...cfg.reporterIds])] } },
    select: { id: true, name: true },
  });
  const nameOf = new Map(users.map((u) => [u.id, u.name]));

  const erpIn: MoneyByCur = {};
  const erpOut: MoneyByCur = {};
  for (const p of payments) addTo(directionOf(p.type) === "IN" ? erpIn : erpOut, p.currency, p.amount);
  const balances: MoneyByCur = {};
  for (const a of accounts) addTo(balances, a.currency, a.balanceCache);
  const debtTotal: DebtByCurrency = {};
  for (const d of debts.values()) for (const [c, v] of Object.entries(d.byCurrency) as [Currency, number][]) debtTotal[c] = (debtTotal[c] ?? 0) + v;

  const reported = new Set(reports.map((r) => r.userId));
  return {
    date: dateKey,
    reports: reports.map<ReportRow>((r) => ({
      name: nameOf.get(r.userId) ?? "Xodim",
      place: r.place,
      currency: r.currency,
      salesTotal: r.salesTotal,
      cash: r.cash,
      minus: r.minus,
      debt: r.debt,
      remainder: r.remainder,
    })),
    erpIn,
    erpOut,
    balances,
    clientDebtText: formatDebt(debtTotal, "yo'q"),
    missing: cfg.reporterIds.filter((id) => !reported.has(id)).map((id) => nameOf.get(id) ?? "Xodim"),
  };
}

export interface JobDeps {
  loadConfig(): Promise<DailyReportConfig>;
  /** Rahbarlarning Telegram chat ID'lari */
  recipients(): Promise<string[]>;
  /** shu kun uchun birinchi marta olinayotgan bo'lsa true */
  claim(dateKey: string): Promise<boolean>;
  release(dateKey: string): Promise<void>;
  build(dateKey: string, cfg: DailyReportConfig): Promise<string>;
  send(chatId: string, text: string): Promise<boolean>;
  now(): Date;
}

export type JobStatus = "sent" | "skipped" | "already" | "no_recipients" | "failed";
export interface JobResult {
  status: JobStatus;
  date: string;
  sent: number;
  recipients: number;
  reason?: string;
}

export function tashkentHour(now: Date): number {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Tashkent", hour: "2-digit", hour12: false }).format(now)) % 24;
}

/**
 * Kechki xulosani rahbarlarga yuboradi. Tashqi cron istalgancha tez-tez chaqirishi mumkin:
 *  - sozlangan soatdan oldin: hech narsa qilmaydi (force=true bundan mustasno);
 *  - kun belgisi (claim) bilan bir kunda BIR marta;
 *  - hech kimga yetib bormasa belgi qaytariladi - keyingi chaqiruv qayta urinadi.
 */
export async function runDailyReportJob(opts: { force?: boolean; resend?: boolean } = {}, deps: JobDeps = defaultDeps): Promise<JobResult> {
  const now = deps.now();
  const date = tashkentToday(now);
  const cfg = await deps.loadConfig();
  const base = { date, sent: 0, recipients: 0 };
  if (!cfg.enabled && !opts.force) return { ...base, status: "skipped", reason: "Kunlik hisobot o'chirilgan" };
  if (!opts.force && tashkentHour(now) < cfg.hour) return { ...base, status: "skipped", reason: `Hali vaqt emas (${cfg.hour}:00 dan keyin)` };

  const recipients = await deps.recipients();
  if (recipients.length === 0) {
    return { ...base, status: "no_recipients", reason: "Telegrami ulangan rahbar topilmadi (Sozlamalar > Telegram)" };
  }
  const claimed = opts.resend ? true : await deps.claim(date);
  if (!claimed) return { ...base, status: "already", recipients: recipients.length, reason: "Bugun allaqachon yuborilgan" };

  try {
    const text = await deps.build(date, cfg);
    const results = await Promise.all(recipients.map((id) => deps.send(id, text).catch(() => false)));
    const sent = results.filter(Boolean).length;
    if (sent === 0) {
      await deps.release(date); // hech kimga bormadi: keyingi cron qayta urinadi
      return { ...base, status: "failed", recipients: recipients.length, reason: "Telegramga yuborib bo'lmadi" };
    }
    return { ...base, status: "sent", sent, recipients: recipients.length };
  } catch (e) {
    await deps.release(date).catch(() => {});
    throw e;
  }
}

let doneDay: string | null = null;
/** Testlar uchun: xotiradagi "bugun tayyor" belgisini tozalash */
export function resetDailyReportTick() {
  doneDay = null;
}

/**
 * Ichki rejalovchi (jobs/scheduler.ts) har 5 daqiqada shuni chaqiradi. Sozlangan soatdan keyin kuniga bir marta
 * yuboradi. Dublikatdan himoya: bazadagi kun belgisi (claimDay) - restart yoki ikki replika bo'lsa ham bitta yuborish.
 * Xotiradagi belgi faqat ortiqcha DB so'rovlarni kamaytiradi.
 */
export async function dailyReportTick(deps: JobDeps = defaultDeps): Promise<JobResult | null> {
  const day = tashkentToday(deps.now());
  if (doneDay === day) return null;
  const r = await runDailyReportJob({}, deps);
  if (r.status === "sent" || r.status === "already") doneDay = day;
  return r;
}

const defaultDeps: JobDeps = {
  loadConfig,
  recipients: async () => {
    const rows = await prisma.user.findMany({
      where: { role: "SUPER_ADMIN", isActive: true, telegramChatId: { not: null } },
      select: { telegramChatId: true },
    });
    return rows.map((r) => r.telegramChatId!).filter(Boolean);
  },
  claim: (dateKey) => claimDay(JOB_KEY, dateKey),
  release: async (dateKey) => {
    await prisma.$executeRaw`DELETE FROM "Setting" WHERE key = ${JOB_KEY} AND value = to_jsonb(${dateKey}::text)`;
  },
  build: async (dateKey, cfg) => formatDailySummary(await gatherSummary(dateKey, cfg)),
  send: async (chatId, text) => {
    try {
      await sendMessage(chatId, text);
      return true;
    } catch (e) {
      console.warn("[daily-report] yuborilmadi:", e instanceof Error ? e.message : e);
      return false;
    }
  },
  now: () => new Date(),
};

