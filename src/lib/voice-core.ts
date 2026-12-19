// Ovozli kirim-chiqim (web va Telegram uchun BITTA yo'l): sof mantiq.
// Bu yerda tarmoq va baza yo'q, shuning uchun vitest bilan sinaladi.
// Oqim: audio -> bitta multimodal chaqiruv (transkript + maydonlar) -> buildDraft (qoidaviy + AI taklifi,
// ro'yxatlar bilan tekshiriladi) -> foydalanuvchi tasdiqlaydi.

import type { AiHints, Cur, Draft, Kind, Options } from "@/lib/finance-voice-core";

/** Hech qanday STT kaliti (OPENROUTER_API_KEY / GEMINI_API_KEY) sozlanmagan. 503 emas, tushunarli xabar. */
export class VoiceNotConfiguredError extends Error {
  constructor() {
    super("Ovozli kiritish hozircha sozlanmagan (serverda OPENROUTER_API_KEY yoki GEMINI_API_KEY yo'q). Hozircha summani qo'lda kiriting.");
    this.name = "VoiceNotConfiguredError";
  }
}

/** Barcha xizmatlar javob bermadi / ovoz tushunarsiz. */
export class VoiceFailedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VoiceFailedError";
  }
}

export interface VoiceContext {
  todayIso: string;
  accounts: string[];
  categories: { name: string; type: "income" | "expense"; subs: string[] }[];
  counterparties: string[];
  departments: string[];
}

/** Ro'yxatlarni (hisob, kategoriya, kontragent, bo'lim) AI uchun qisqa kontekstga aylantiradi. */
export function contextFromOptions(options: Options, todayIso: string): VoiceContext {
  return {
    todayIso,
    accounts: options.accounts.filter((a) => a.isActive).map((a) => `${a.name} (${a.currency})`),
    categories: options.categories
      .filter((c) => !c.archived && !c.isSystem)
      .map((c) => ({ name: c.name, type: c.type, subs: c.subcategories.filter((s) => !s.archived).map((s) => s.name) })),
    counterparties: options.counterparties.map((c) => c.name).slice(0, 200),
    departments: options.departments.filter((d) => d.isActive).map((d) => d.name),
  };
}

/** Bitta chaqiruvda ham transkript, ham maydonlar so'raladigan ko'rsatma. */
export function buildVoicePrompt(ctx: VoiceContext): string {
  return (
    "Bu ovozli xabarda odam kassa/bank tranzaksiyasi (pul kirimi yoki chiqimi) haqida gapiryapti (o'zbek yoki rus tilida). " +
    "Avval aynan aytilgan gapni transkript qil, so'ng shu asosda FAQAT quyidagi JSON'ni qaytar, boshqa hech narsa yozma:\n" +
    '{"transcript":"...","kind":"IN"|"OUT"|null,"amount":son yoki null,"currency":"UZS"|"USD"|"EUR"|"RUB"|null,' +
    '"accountName":ro\'yxatdan aynan bitta nom yoki null,"categoryName":ro\'yxatdan nom yoki null,' +
    '"subcategoryName":ro\'yxatdan nom yoki null,"counterpartyName":kimga/kimdan (ism yoki kompaniya) yoki null,' +
    '"departmentName":ro\'yxatdan nom yoki null,"description":qisqa izoh yoki null,"date":"YYYY-MM-DD" yoki null}\n' +
    "Qoidalar: pul chiqsa (to'ladim, berdim, xarajat) kind=OUT, kirsa (oldim, tushdi) kind=IN. " +
    "Summani raqamda yoz (500 ming = 500000). Summa yoki valyuta aniq aytilmagan bo'lsa null qoldir, taxmin qilma. " +
    "Ro'yxatda aniq mos nom bo'lmasa null qoldir. 'kecha' = bugundan bir kun oldin. Bugun: " + ctx.todayIso + ".\n" +
    "Hisoblar: " + ctx.accounts.join("; ") + "\n" +
    "Kategoriyalar: " +
    ctx.categories.map((c) => `${c.name} [${c.type === "income" ? "kirim" : "chiqim"}]` + (c.subs.length ? ` (${c.subs.join(", ")})` : "")).join("; ") + "\n" +
    "Kontragentlar: " + ctx.counterparties.join("; ") + "\n" +
    "Bo'limlar: " + ctx.departments.join("; ")
  );
}

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 200) : null);

/** Model javobidan (```json``` o'rami bo'lishi ham mumkin) transkript va AI takliflarini oladi. null - o'qib bo'lmadi. */
export function parseVoiceJson(raw: string): { transcript: string; hints: AiHints } | null {
  const body = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  let p: Record<string, unknown>;
  try {
    p = JSON.parse(body.slice(start, end + 1));
  } catch {
    return null;
  }
  const cur = p.currency === "USD" || p.currency === "EUR" || p.currency === "RUB" || p.currency === "UZS" ? (p.currency as Cur) : null;
  return {
    transcript: typeof p.transcript === "string" ? p.transcript.trim() : "",
    hints: {
      kind: p.kind === "IN" || p.kind === "OUT" ? (p.kind as Kind) : null,
      amount: typeof p.amount === "number" && Number.isFinite(p.amount) ? p.amount : null,
      currency: cur,
      accountName: str(p.accountName),
      categoryName: str(p.categoryName),
      subcategoryName: str(p.subcategoryName),
      counterpartyName: str(p.counterpartyName),
      departmentName: str(p.departmentName),
      description: str(p.description),
      date: str(p.date),
    },
  };
}

/**
 * Bir necha xizmatni ketma-ket emas, "pog'onali" ishga tushiradi: birinchisi darhol, keyingisi oldingisi
 * `delayMs` ichida javob bermasa (yoki xato bersa - darhol) boshlanadi. Birinchi MUVAFFAQIYATLI natija olinadi,
 * qolganlari bekor qilinadi. Hammasi yiqilsa yoki `deadlineMs` o'tsa - xato.
 * Eng yomon holatda ham 20+15+25 soniya emas, `deadlineMs` bilan chegaralanadi.
 */
export function staggered<T>(
  tasks: ((signal: AbortSignal) => Promise<T>)[],
  opts: { delayMs: number; deadlineMs: number }
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (tasks.length === 0) return reject(new Error("xizmat yo'q"));
    const ctrl = new AbortController();
    let started = 0;
    let failed = 0;
    let done = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastErr: unknown;

    const finish = (fn: () => void) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearTimeout(deadline);
      ctrl.abort();
      fn();
    };
    const deadline = setTimeout(() => finish(() => reject(lastErr ?? new Error("vaqt tugadi"))), opts.deadlineMs);

    const startNext = () => {
      clearTimeout(timer);
      if (done || started >= tasks.length) return;
      const run = tasks[started++];
      if (started < tasks.length) timer = setTimeout(startNext, opts.delayMs);
      run(ctrl.signal).then(
        (v) => finish(() => resolve(v)),
        (e) => {
          lastErr = e;
          failed++;
          if (failed >= tasks.length) return finish(() => reject(lastErr));
          startNext(); // oldingi yiqildi: kutmasdan keyingisi
        }
      );
    };
    startNext();
  });
}

export interface Clarification {
  field: "amount" | "currency" | "kind" | "account";
  /** Foydalanuvchiga ko'rsatiladigan so'rov */
  question: string;
  /** true - shu bo'lmasa tasdiqlab bo'lmaydi */
  blocking: boolean;
}

/** Ovoz sifati: aniq summa/valyuta/yo'nalish/hisob tushunilmasa nima so'rash kerak. */
export function clarificationsFor(d: Draft): Clarification[] {
  const out: Clarification[] = [];
  if (!(d.amount > 0)) out.push({ field: "amount", question: "Summani tushunolmadim. Summani qayta ayting yoki yozing.", blocking: true });
  if (d.amount > 0 && !d.currencyStated) {
    out.push({ field: "currency", question: `Valyuta aytilmadi, ${d.currency === "UZS" ? "so'm" : d.currency} deb oldim. To'g'rimi?`, blocking: false });
  }
  if (!d.kind) out.push({ field: "kind", question: "Kirimmi yoki chiqimmi? Tanlang.", blocking: true });
  if (!d.accountId) out.push({ field: "account", question: "Qaysi hisob (kassa/karta)? Tanlang.", blocking: true });
  return out;
}

/** Web formasini to'ldirish uchun tekis javob (payment-modal). */
export function formFromDraft(d: Draft) {
  return {
    kind: d.kind,
    amount: d.amount > 0 ? d.amount : 0,
    currency: d.currency,
    currencyStated: d.currencyStated,
    accountId: d.accountId,
    categoryId: d.categoryId,
    subcategoryId: d.subcategoryId,
    categoryLabel: d.categoryLabel,
    counterpartyId: d.counterpartyId,
    counterpartyName: d.counterpartyName,
    department: d.departmentName,
    date: d.date,
    description: d.description,
  };
}

/** Vaqt loglari uchun: bosqich nomi -> ms. */
export function stopwatch(now: () => number = Date.now) {
  const t0 = now();
  let last = t0;
  const marks: Record<string, number> = {};
  return {
    mark(name: string) {
      const t = now();
      marks[name] = t - last;
      last = t;
    },
    total: () => now() - t0,
    line(tag: string) {
      return `[${tag}] ${Object.entries(marks).map(([k, v]) => `${k}=${v}ms`).join(" ")} jami=${now() - t0}ms`;
    },
    marks: () => ({ ...marks, total: now() - t0 }),
  };
}
