// Kunlik hisobot (OS-126): sof mantiq. Xodim (bozor/sex) Telegramda matn yoki ovoz bilan yuboradi:
//   "Kunlik hisobot. Bozor. Savdo 5 million, kassa 3 million 200 ming, minus 150 ming, qarz 1 million, qoldiq 800 ming"
// Bu yerda baza va tarmoq yo'q.

import { detectAmount, detectCurrency, detectDate, fmtMoney, norm, type Cur } from "@/lib/finance-voice-core";

export type ReportField = "salesTotal" | "cash" | "minus" | "debt" | "remainder";

export const FIELD_LABEL: Record<ReportField, string> = {
  salesTotal: "Savdo",
  cash: "Kassa",
  minus: "Minus",
  debt: "Qarz",
  remainder: "Qoldiq",
};

// Kalit so'z -> maydon. "summa" faqat savdo yo'q bo'lsa savdo hisoblanadi (pastda).
const KEYWORDS: { re: string; field: ReportField }[] = [
  { re: "savdo\\w*|sotuv\\w*|sotildi|tushum\\w*", field: "salesTotal" },
  { re: "kunlik summa|summa", field: "salesTotal" },
  { re: "kassa\\w*|naqd\\w*", field: "cash" },
  { re: "minus\\w*|kamomad\\w*", field: "minus" },
  { re: "qarz\\w*|nasiya\\w*", field: "debt" },
  { re: "qoldiq\\w*|ostatka|qoldi", field: "remainder" },
];
const KEYWORD_RE = new RegExp(`\\b(${KEYWORDS.map((k) => `(?:${k.re})`).join("|")})`, "g");

function fieldOfKeyword(word: string): ReportField {
  for (const k of KEYWORDS) if (new RegExp(`^(?:${k.re})$`).test(word)) return k.field;
  return "salesTotal";
}

/** Xabar kunlik hisobotmi: "hisobot", "kunlik hisobot", "/hisobot" bilan boshlanadi. */
export function isDailyReportText(text: string): boolean {
  return /^(?:kunlik )?(?:hisobot|otchet|otchot)\b/.test(norm(text));
}

export interface ParsedReport {
  date: string;
  currency: Cur;
  place: string | null;
  values: Partial<Record<ReportField, number>>;
  /** Kalit so'z bor, lekin summasi tushunilmagan maydonlar (botdan qayta so'raladi) */
  unclear: ReportField[];
}

export function parseDailyReport(text: string, todayIso: string): ParsedReport {
  const n = norm(text);
  const hits: { word: string; start: number; end: number }[] = [];
  for (const m of n.matchAll(KEYWORD_RE)) hits.push({ word: m[0], start: m.index!, end: m.index! + m[0].length });

  const values: Partial<Record<ReportField, number>> = {};
  const unclear: ReportField[] = [];
  hits.forEach((h, i) => {
    const next = hits[i + 1]?.start ?? n.length;
    const field = fieldOfKeyword(h.word);
    // "summa" kalit so'zi ("kunlik summa") - savdo allaqachon aytilgan bo'lsa, ikkinchi marta yozilmaydi
    if (h.word === "summa" || h.word === "kunlik summa") {
      if (values.salesTotal !== undefined) return;
    }
    const amount = detectAmount(n.slice(h.end, next));
    if (amount === null || amount < 0) {
      if (!unclear.includes(field) && values[field] === undefined) unclear.push(field);
      return;
    }
    values[field] = amount;
    const k = unclear.indexOf(field);
    if (k >= 0) unclear.splice(k, 1);
  });

  const place = /\b(bozor|sex|ofis|dokon|magazin)\w*/.exec(n)?.[1] ?? null;
  return {
    date: detectDate(text, todayIso) ?? todayIso,
    currency: detectCurrency(text) ?? "UZS",
    place,
    values,
    unclear,
  };
}

export const DAILY_REPORT_HELP =
  "📋 <b>Kunlik hisobot</b>\n\n" +
  "Kun oxirida matn yoki ovoz bilan yuboring, <b>«hisobot»</b> so'zi bilan boshlang:\n\n" +
  "<i>Hisobot. Bozor. Savdo 5 million, kassa 3 million 200 ming, minus 150 ming, qarz 1 million, qoldiq 800 ming</i>\n\n" +
  "Hamma maydon shart emas. Kun ichida qayta yuborsangiz, hisobot yangilanadi (ikkinchi nusxa bo'lmaydi). " +
  "«Kecha» desangiz kechagi kunga yoziladi.";

export interface ReportRow {
  name: string;
  place: string | null;
  currency: string;
  salesTotal: number | null;
  cash: number | null;
  minus: number | null;
  debt: number | null;
  remainder: number | null;
  note?: string | null;
}

const FIELDS: ReportField[] = ["salesTotal", "cash", "minus", "debt", "remainder"];

export function reportLine(r: ReportRow): string {
  const parts = FIELDS.filter((f) => r[f] !== null && r[f] !== undefined).map((f) => `${FIELD_LABEL[f]} <b>${fmtMoney(r[f] as number, r.currency)}</b>`);
  return parts.join(", ") || "<i>summalar yo'q</i>";
}

/** Xodim hisobotini qabul qilgandan keyingi javob. */
export function reportAck(p: ParsedReport, updated: boolean): string {
  const row: ReportRow = { name: "", place: p.place, currency: p.currency, salesTotal: null, cash: null, minus: null, debt: null, remainder: null, ...p.values };
  const lines = [
    `✅ <b>Hisobot ${updated ? "yangilandi" : "qabul qilindi"}</b> (${p.date.split("-").reverse().join(".")}${p.place ? `, ${p.place}` : ""})`,
    reportLine(row),
  ];
  if (p.unclear.length) lines.push(`❗ Summasini tushunmadim: ${p.unclear.map((f) => FIELD_LABEL[f]).join(", ")}. Shu qismni qayta yuboring.`);
  lines.push("Kechqurun rahbarga umumiy xulosa ketadi.");
  return lines.join("\n");
}

// ── Rahbarga kechki xulosa ───────────────────────────────────────

export type MoneyByCur = Record<string, number>;

export interface SummaryInput {
  date: string;
  reports: ReportRow[];
  /** ERP jurnalidan shu kunlik kirim/chiqim (ko'chirishsiz) */
  erpIn: MoneyByCur;
  erpOut: MoneyByCur;
  /** Faol hisoblar qoldig'i (valyuta bo'yicha) */
  balances: MoneyByCur;
  /** Mijozlar qarzi (matn) */
  clientDebtText: string;
  /** Hisobot topshirishi kerak, lekin topshirmaganlar */
  missing: string[];
}

const fmtBy = (o: MoneyByCur) => Object.entries(o).filter(([, v]) => v).map(([c, v]) => fmtMoney(v, c)).join(" + ") || "0";
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Telegram HTML matni. */
export function formatDailySummary(i: SummaryInput): string {
  const lines: string[] = [`📊 <b>Kunlik xulosa - ${i.date.split("-").reverse().join(".")}</b>`, ""];

  if (i.reports.length) {
    lines.push(`👥 <b>Xodimlar hisoboti (${i.reports.length} ta)</b>`);
    for (const r of i.reports) lines.push(`• ${esc(r.name)}${r.place ? ` (${esc(r.place)})` : ""}: ${reportLine(r)}`);
    // Jami: valyuta bo'yicha alohida
    const totals: Record<ReportField, MoneyByCur> = { salesTotal: {}, cash: {}, minus: {}, debt: {}, remainder: {} };
    for (const r of i.reports) for (const f of FIELDS) if (r[f] !== null && r[f] !== undefined) totals[f][r.currency] = (totals[f][r.currency] ?? 0) + (r[f] as number);
    lines.push("");
    lines.push("<b>Jami (xodimlar aytgani):</b>");
    for (const f of FIELDS) if (Object.keys(totals[f]).length) lines.push(`${FIELD_LABEL[f]}: <b>${fmtBy(totals[f])}</b>`);
  } else {
    lines.push("👥 Bugun xodimlardan hisobot kelmadi.");
  }

  if (i.missing.length) lines.push("", `⏳ <b>Hisobot bermaganlar:</b> ${i.missing.map(esc).join(", ")}`);

  lines.push("", "🧾 <b>ERP bo'yicha bugun</b>", `📥 Kirim: <b>${fmtBy(i.erpIn)}</b>`, `📤 Chiqim: <b>${fmtBy(i.erpOut)}</b>`, `💼 Hisoblar qoldig'i: <b>${fmtBy(i.balances)}</b>`, `💳 Mijozlar qarzi: <b>${esc(i.clientDebtText)}</b>`);
  return lines.join("\n");
}

// ── Sozlama ──────────────────────────────────────────────────────

export interface DailyReportConfig {
  enabled: boolean;
  /** Toshkent soati 0-23: shundan keyin yuboriladi */
  hour: number;
  /** Hisobot topshirishi kerak bo'lgan xodimlar (User.id) */
  reporterIds: string[];
}

export const DEFAULT_CONFIG: DailyReportConfig = { enabled: true, hour: 21, reporterIds: [] };

/** Noto'g'ri qiymatdan himoya: soat 0-23 butun, ro'yxat satrlardan iborat. */
export function normalizeConfig(v: unknown): DailyReportConfig {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const hour = typeof o.hour === "number" && Number.isInteger(o.hour) && o.hour >= 0 && o.hour <= 23 ? o.hour : DEFAULT_CONFIG.hour;
  const ids = Array.isArray(o.reporterIds) ? o.reporterIds.filter((x): x is string => typeof x === "string").slice(0, 200) : [];
  return { enabled: o.enabled === false ? false : true, hour, reporterIds: [...new Set(ids)] };
}
