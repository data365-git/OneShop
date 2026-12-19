// Telegram bot orqali ovozli/matnli kirim-chiqim: sof (toza) mantiq.
// Ovozdan olingan matndan summa, yo'nalish, valyuta, sana ajratiladi va
// hisob / kategoriya / kontragent / bo'lim mavjud ma'lumotlar bilan
// moslashtiriladi. Bu yerda baza va tarmoq yo'q, shuning uchun testlanadi.
// Muhim qoida: topilmagan narsani TAXMIN QILMAYMIZ - "tanlanmagan" qoladi.

export type Kind = "IN" | "OUT";
export type Cur = "UZS" | "USD" | "EUR" | "RUB";

// ── Matnni tekislash ────────────────────────────────────────────

const CYR: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "yo", ж: "j", з: "z", и: "i", й: "y", к: "k", л: "l",
  м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "x", ц: "ts", ч: "ch", ш: "sh",
  щ: "sh", ъ: "", ы: "i", ь: "", э: "e", ю: "yu", я: "ya", ў: "o", қ: "q", ғ: "g", ҳ: "h",
};

/** Kichik harf, kirill -> lotin, apostroflar olib tashlanadi, ortiqcha belgilar bo'shliqqa. */
export function norm(s: string): string {
  let out = "";
  for (const ch of s.toLowerCase()) out += CYR[ch] ?? ch;
  return out
    .replace(/[ʻʼ'’`‘´]/g, "")
    .replace(/[^a-z0-9$€₽\s.,]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Faqat kelishik/ko'plik qo'shimchalari (egalik "-im" kabilar ismning o'zini buzadi: Karim)
const SUFFIXES = ["larning", "lardan", "larga", "larni", "ning", "dan", "ga", "ka", "qa", "ni", "da", "lar"];

/** O'zbekcha qo'shimchalarni kesadi: "karimga" -> "karim". */
export function stem(token: string): string {
  if (token.length <= 4) return token;
  for (const suf of SUFFIXES) {
    if (token.endsWith(suf) && token.length - suf.length >= 3) return token.slice(0, -suf.length);
  }
  return token;
}

function nameTokens(s: string): string[] {
  return norm(s)
    .split(" ")
    .filter(Boolean)
    .map(stem);
}

// ── Summa ───────────────────────────────────────────────────────

const WORD_UNITS: Record<string, number> = {
  bir: 1, ikki: 2, uch: 3, tort: 4, besh: 5, olti: 6, yetti: 7, sakkiz: 8, toqqiz: 9,
  "on": 10, yigirma: 20, ottiz: 30, qirq: 40, ellik: 50, oltmish: 60, yetmish: 70, sakson: 80, toqson: 90,
  // ruscha
  odin: 1, dva: 2, tri: 3, chetyre: 4, pyat: 5, shest: 6, sem: 7, vosem: 8, devyat: 9, desyat: 10,
  dvesti: 200, trista: 300, chetyresta: 400, pyatsot: 500, shestsot: 600, semsot: 700, vosemsot: 800, devyatsot: 900,
  dvadtsat: 20, tridtsat: 30, sorok: 40, pyatdesyat: 50, shestdesyat: 60, semdesyat: 70, vosemdesyat: 80, devyanosto: 90,
};
const MULT: Record<string, number> = {
  ming: 1e3, ming_: 1e3, k: 1e3, tys: 1e3, tisyach: 1e3, tisyachi: 1e3, tisyacha: 1e3, tysyach: 1e3, tysyachi: 1e3, tysyacha: 1e3,
  million: 1e6, milyon: 1e6, millon: 1e6, mln: 1e6, mil: 1e6, millionov: 1e6, milliona: 1e6,
  milliard: 1e9, mlrd: 1e9, milyard: 1e9, milliardov: 1e9,
};
const HUNDRED = new Set(["yuz", "sto", "sot"]);

/** "mingga" -> "ming", "milliondan" -> "million": ko'paytiruvchiga qo'shilgan kelishik kesiladi. */
function multBase(t: string): string {
  const m = /^(ming|million|milyon|millon|mln|milliard|milyard|mlrd)(ga|dan|ni|da|ning|lik)$/.exec(t);
  return m ? m[1] : t;
}

/** Telefon raqami (998901234567) summa emas. */
const PHONE_TOKEN = /^998\d{9}$/;

const CURRENCY_WORDS: [Cur, RegExp][] = [
  ["USD", /(^|\s)(dollar\w*|usd|baks\w*|dollr\w*|doller\w*|dolar\w*|\$)(\s|$)|\$/],
  ["EUR", /(^|\s)(yevro\w*|evro\w*|euro\w*|eur)(\s|$)|€/],
  ["RUB", /(^|\s)(rubl\w*|rub|rubel\w*)(\s|$)|₽/],
  ["UZS", /(^|\s)(som(da|ga|dan|ni|lik)?|sum(da|ga|dan|ni)?|uzs|soum)(\s|$)/],
];

/** Matndan aniq aytilgan valyuta (aytilmagan bo'lsa null). */
export function detectCurrency(text: string): Cur | null {
  const n = norm(text);
  for (const [cur, re] of CURRENCY_WORDS) if (re.test(n) || re.test(text.toLowerCase())) return cur;
  return null;
}

interface Phrase {
  value: number;
  start: number;
  end: number;
}

/**
 * Matnni summa tahlili uchun tokenlarga ajratadi. Mingliklar ajratgichi bitta songa birlashtiriladi:
 * "500 000", "500.000", "1.200.000", "500,000" -> 500000. Ajratgichdan keyin aniq 3 raqam bo'lsa
 * u mingliklar ajratgichi (so'mda kasr yo'q); "1,5" / "2.5" esa kasr bo'lib qoladi.
 */
function amountTokens(text: string): string[] {
  return norm(text)
    .replace(/(\d{1,3})(?:[ \u00a0](\d{3}))+(?!\d)/g, (m) => m.replace(/[ \u00a0]/g, ""))
    .replace(/(\d{1,3})(?:[.,](\d{3}))+(?!\d)/g, (m) => m.replace(/[.,]/g, ""))
    .split(" ")
    .filter(Boolean);
}

/** Matndagi barcha summa iboralari: "500 ming", "2 mln 300 ming", "besh yuz ming", "1,5 million". */
export function findAmountPhrases(text: string): Phrase[] {
  // "500 000" / "1 200 000" -> bitta son
  const toks = amountTokens(text);
  const phrases: Phrase[] = [];

  let total = 0;
  let cur = 0;
  let started = false;
  let startIdx = 0;
  let seenAny = false;

  const flush = (endIdx: number) => {
    if (started && seenAny) {
      const value = total + cur;
      if (value > 0) phrases.push({ value, start: startIdx, end: endIdx });
    }
    total = 0;
    cur = 0;
    started = false;
    seenAny = false;
  };

  for (let i = 0; i < toks.length; i++) {
    const t = toks[i].replace(/^[.,]+|[.,]+$/g, "");
    const clean = multBase(t.replace("$", ""));
    if (PHONE_TOKEN.test(clean)) {
      flush(i);
      continue;
    }
    const dec = /^\d+([.,]\d+)?$/.test(clean) ? Number(clean.replace(",", ".")) : NaN;
    // "500k", "2mln", "1.5mln"
    const glued = /^(\d+(?:[.,]\d+)?)(k|mln|mlrd|ming)$/.exec(clean);

    if (glued) {
      if (!started) { started = true; startIdx = i; }
      total += Number(glued[1].replace(",", ".")) * MULT[glued[2]];
      seenAny = true;
      continue;
    }
    if (!Number.isNaN(dec)) {
      if (started && cur !== 0 && !Number.isInteger(cur)) flush(i);
      if (started && cur > 0 && Number.isInteger(dec) && cur % 1 === 0 && toks[i - 1] && /^\d/.test(toks[i - 1])) flush(i);
      if (!started) { started = true; startIdx = i; }
      cur = dec;
      seenAny = true;
      continue;
    }
    if (clean in WORD_UNITS) {
      if (!started) { started = true; startIdx = i; }
      cur += WORD_UNITS[clean];
      seenAny = true;
      continue;
    }
    if (clean === "yarim") {
      if (!started) { started = true; startIdx = i; }
      cur += 0.5;
      seenAny = true;
      continue;
    }
    if (HUNDRED.has(clean) && started) {
      cur = (cur || 1) * 100;
      seenAny = true;
      continue;
    }
    if (HUNDRED.has(clean) && !started) {
      started = true; startIdx = i; cur = 100; seenAny = true;
      continue;
    }
    if (clean in MULT && (started || clean === "ming" || clean === "million" || clean === "milyon")) {
      if (!started) { started = true; startIdx = i; }
      total += (cur || 1) * MULT[clean];
      cur = 0;
      seenAny = true;
      // "200 mingdan 1 million" - "har biri 200 ming", keyingi songa qo'shilmaydi
      if (clean !== t.replace("$", "")) flush(i + 1);
      continue;
    }
    if (clean === "va" && started) continue;
    flush(i);
  }
  flush(toks.length);
  return phrases;
}

/** Eng mos summa: valyuta so'zi yonidagi ibora, bo'lmasa eng kattasi. */
export function detectAmount(text: string): number | null {
  const phrases = findAmountPhrases(text);
  if (phrases.length === 0) return null;
  const toks = amountTokens(text);
  const hasCur = (p: Phrase) => {
    const around = [toks[p.start - 1], toks[p.end], toks[p.end + 1]].filter(Boolean).join(" ");
    return CURRENCY_WORDS.some(([, re]) => re.test(around));
  };
  const withCur = phrases.filter(hasCur);
  const pool = withCur.length ? withCur : phrases;
  const best = pool.reduce((a, b) => (b.value > a.value ? b : a));
  return Math.round(best.value * 100) / 100;
}

// ── Yo'nalish ───────────────────────────────────────────────────

const OUT_RES: RegExp[] = [
  /\bchiqim\w*/, /\bxarajat\w*/, /\btoladim\b/, /\btolov qildim\b/, /\btolab berdim\b/, /\bberdim\b/, /\bberdik\b/,
  /\bsarfladim\b/, /\bxarid\w*/, /\bchiqdi\b/, /\bolib chiqdim\b/, /\brasxod\w*/, /\boplatil\b/, /\bzaplatil\b/,
  /\bvidal\b/, /\bzaplatili\b/, /\boplatili\b/, /\btoladik\b/, /\bketdi\b/, /\bqaytardi[mk]\b/, /\bquydi[mk]\b/, /\btolandi\b/, /\botkazdim\b/, /\byubordim\b/, /\btolab qoydim\b/,
];
const IN_RES: RegExp[] = [
  /\bkirim\w*/, /\btushdi\b/, /\btushum\w*/, /\boldim\b/, /\boldik\b/, /\bqabul qildi[mk]\b/, /\bolindi\b/,
  /\bdaromad\w*/, /\bkirdi\b/, /\bkeldi\b/, /\bprixod\w*/, /\bpoluchil\b/, /\bpostupil[oai]?\b/, /\bpoluchili\b/, /\bberdi\b/,
  /\btolab berdi\b/, /\btolov qildi\b/, /\btoladi\b/, /\bqaytdi\b/, /\bqaytardi\b/,
];

// "oldim" ikki ma'noli: "300 ming oldim" - pul oldim (kirim), "non oldim 12 ming" - sotib oldim (chiqim).
// Oldidagi so'z pul/summa bo'lsagina kirim deb hisoblaymiz, aks holda taxmin qilmaymiz (tugma bilan so'raladi).
const MONEY_BEFORE_OLDIM =
  /(?:\b(?:ming|million|milyon|mln|milliard|yuz|som|sum|dollar|usd|yevro|evro|rubl?|pul|pulni|qarz|qarzni|naqd|avans|tolov|tolovni|foyda)|[\d$€₽]) old(?:im|ik)\b/;

/** Matndan kirim/chiqim; aniqlanmasa null (tugmalar bilan so'raladi). */
export function detectKind(text: string): Kind | null {
  const n = norm(text);
  if (/^(chiqim|rasxod|xarajat)\b/.test(n)) return "OUT";
  if (/^(kirim|prixod|daromad)\b/.test(n)) return "IN";
  // "sotib oldim" - chiqim; qolgan "oldim" - kirim
  const sotib = (n.match(/\bsotib old(im|ik)\b/g) ?? []).length;
  let stripped = n.replace(/\bsotib old(im|ik)\b/g, " ");
  if (!MONEY_BEFORE_OLDIM.test(stripped)) stripped = stripped.replace(/\bold(im|ik)\b/g, " ");
  // "25 mingga suv oldim", "besh dollarga oldik" - narxga sotib olingan
  const bought = /\b(ming|million|milyon|mln|som|sum|dollar|yevro|evro)(ga)\b.*\bold(im|ik)\b/.test(n) ? 1 : 0;
  const out = sotib + bought + OUT_RES.filter((re) => re.test(stripped)).length;
  const inn = IN_RES.filter((re) => re.test(stripped)).length;
  if (out > inn) return "OUT";
  if (inn > out) return "IN";
  return null;
}

// ── Sana ────────────────────────────────────────────────────────

function addDays(iso: string, delta: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

const MONTHS: [RegExp, number][] = [
  [/^yanvar/, 1], [/^fevral/, 2], [/^mart(?!a)/, 3], [/^aprel/, 4], [/^(may|maya|mayda)$/, 5], [/^iyun/, 6],
  [/^iyul/, 7], [/^avgust/, 8], [/^sent[yi]?abr/, 9], [/^okt[yi]?abr/, 10], [/^noyabr/, 11], [/^dekabr/, 12],
];
// So'z to'liq mos kelishi shart: "Jumaboy", "Jumayev" - ism, "Dushanbaga" - shahar, hafta kuni emas.
// "Juma akaga" ham ism, shuning uchun "juma" o'zi kuni/da bilan yoki "o'tgan juma" ko'rinishida olinadi.
const day = (uz: string, ru: string) => new RegExp(`\\b(?:${uz})(?:da|gi)?\\b(?! (?:aka|opa|uka|ota|bobo))|\\b(?:${ru})\\b`);
const WEEKDAYS: [RegExp, number][] = [
  [day("yakshanba", "voskresenye"), 0], [day("dushanba", "ponedelnik"), 1], [day("seshanba", "vtornik"), 2], [day("chorshanba", "sreda|sredu"), 3],
  [day("payshanba", "chetverg"), 4], [day("juma(?=da|gi| kun)|(?<=otgan )juma", "pyatnitsa|pyatnitsu"), 5], [day("shanba", "subbota|subbotu"), 6],
];
// Raqamdan keyin shu so'z kelsa - bu sana emas, miqdor: "1.5 million", "1.10 mln", "12.05 kg"
const QTY_AFTER = /^\s*(ming|million|milyon|millon|mln|mlrd|milliard|milyard|tys|k\b|som|so'm|so‘m|soʻm|sum|dollar|usd|\$|evro|yevro|euro|€|rub|kg|kilo|tonna|metr|m2|m²|m\b|dona|litr|ta\b|foiz|%|млн|млрд|тыс|миллион|сум|сўм|доллар|кг)/i;

function validIso(y: number, m: number, d: number): string | null {
  const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const back = new Date(`${iso}T12:00:00Z`);
  return !Number.isNaN(back.getTime()) && back.toISOString().slice(0, 10) === iso ? iso : null;
}

/** "kecha", "bugun", "3 kun oldin", "dushanba", "15 dekabr", "05.12" -> YYYY-MM-DD; ko'rsatilmasa null. */
export function detectDate(text: string, todayIso: string): string | null {
  const n = norm(text);
  if (/\b(avvalgi kun|ikki kun oldin|oldingi kun)\b/.test(n)) return addDays(todayIso, -2);
  if (/\b(kecha|vchera|kechagi)\b/.test(n)) return addDays(todayIso, -1);
  if (/\b(bugun|segodnya)\b/.test(n)) return todayIso;
  const ago = /\b(\d{1,2}|bir|ikki|uch|tort|besh|olti|yetti) kun (oldin|avval)\b/.exec(n);
  if (ago) {
    const k = /^\d/.test(ago[1]) ? Number(ago[1]) : (WORD_UNITS[ago[1]] ?? 0);
    if (k > 0 && k <= 31) return addDays(todayIso, -k);
  }
  const year = Number(todayIso.slice(0, 4));
  // "15 dekabr" (kelajakda chiqsa - o'tgan yil)
  const toks = n.split(" ");
  for (let i = 0; i + 1 < toks.length; i++) {
    if (!/^\d{1,2}$/.test(toks[i])) continue;
    const mon = MONTHS.find(([re]) => re.test(toks[i + 1]))?.[1];
    if (!mon) continue;
    const iso = validIso(year, mon, Number(toks[i]));
    if (iso) return iso <= todayIso ? iso : validIso(year - 1, mon, Number(toks[i]));
  }
  // "05.12", "05.12.2026". Yilsiz yozuvda oy ikki raqamli bo'lishi shart: "1.5 million" sana emas.
  for (const m of text.matchAll(/(?<![\d.,/])(\d{1,2})[./](\d{1,2})(?:[./](\d{4}|\d{2}))?(?![\d.,/]*\d)/g)) {
    if (!m[3] && m[2].length !== 2) continue;
    if (QTY_AFTER.test(text.slice(m.index + m[0].length))) continue;
    let yy = m[3] ? Number(m[3]) : year;
    if (yy < 100) yy += 2000;
    const iso = validIso(yy, Number(m[2]), Number(m[1]));
    if (iso && iso <= todayIso) return iso;
  }
  // "dushanba kuni", "o'tgan juma" - eng yaqin o'tgan shu kun (bugun bo'lsa - "o'tgan" bo'lmasa bugun)
  const wd = WEEKDAYS.find(([re]) => re.test(n))?.[1];
  if (wd !== undefined) {
    const cur = new Date(`${todayIso}T12:00:00Z`).getUTCDay();
    const back = (cur - wd + 7) % 7;
    return addDays(todayIso, -(back === 0 && /\b(otgan|proshl)/.test(n) ? 7 : back));
  }
  return null;
}

// ── Fuzzy moslashtirish ─────────────────────────────────────────

function bigrams(s: string): string[] {
  const t = ` ${s} `;
  const out: string[] = [];
  for (let i = 0; i < t.length - 1; i++) out.push(t.slice(i, i + 2));
  return out;
}

function dice(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const A = bigrams(a);
  const B = bigrams(b);
  const map = new Map<string, number>();
  for (const x of B) map.set(x, (map.get(x) ?? 0) + 1);
  let hit = 0;
  for (const x of A) {
    const c = map.get(x) ?? 0;
    if (c > 0) { hit++; map.set(x, c - 1); }
  }
  return (2 * hit) / (A.length + B.length);
}

/** So'rov va nom orasidagi o'xshashlik 0..1. */
export function similarity(query: string, name: string): number {
  const q = nameTokens(query);
  const n = nameTokens(name);
  if (q.length === 0 || n.length === 0) return 0;
  const qs = q.join(" ");
  const ns = n.join(" ");
  if (qs === ns) return 1;
  // So'z-so'z solishtirish. Aniq so'z mosligi ustun; "Karimov" "Karim"ga mos EMAS (boshqa odam).
  const extra = Math.max(0, n.length - q.length);
  const exactCover = q.every((t) => n.includes(t));
  const exactBack = n.every((u) => q.includes(u));
  // faqat so'rov so'zi nom so'zining boshi bo'lsa (qisman yozilgan): "Aliy" -> "Aliyev"
  const prefixCover = q.every((t) => n.some((u) => u === t || (t.length >= 4 && u.startsWith(t))));
  let score = dice(qs, ns);
  if (exactCover) score = Math.max(score, 0.93 - 0.03 * extra);
  else if (exactBack) score = Math.max(score, 0.9);
  else if (prefixCover) score = Math.max(score, 0.8 - 0.03 * extra);
  return Math.min(1, score);
}

export interface Named {
  id: string;
  name: string;
}

export interface Ranked<T> {
  item: T;
  score: number;
}

export function rank<T extends Named>(query: string, items: T[]): Ranked<T>[] {
  return items
    .map((item) => ({ item, score: similarity(query, item.name) }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score);
}

export type Pick<T> =
  | { status: "match"; item: T }
  | { status: "ambiguous"; candidates: T[] }
  | { status: "none" };

/** Ishonchli bo'lsa bitta, o'xshash bir nechta bo'lsa nomzodlar, aks holda none. */
export function pickBest<T extends Named>(query: string | null | undefined, items: T[]): Pick<T> {
  if (!query || !query.trim()) return { status: "none" };
  const ranked = rank(query, items);
  if (ranked.length === 0) return { status: "none" };
  const [top, second] = ranked;
  if (top.score >= 0.8 && (!second || top.score - second.score >= 0.12)) return { status: "match", item: top.item };
  const near = ranked.filter((r) => r.score >= 0.55).slice(0, 6);
  if (near.length === 1 && near[0].score >= 0.7) return { status: "match", item: near[0].item };
  if (near.length > 0) return { status: "ambiguous", candidates: near.map((r) => r.item) };
  return { status: "none" };
}

/** AI ishlamaganda: matndagi 1-3 so'zli bo'laklarni nomlar bilan solishtiradi. */
export function scanText<T extends Named>(text: string, items: T[], minScore = 0.86): Pick<T> {
  const toks = norm(text).split(" ").filter(Boolean);
  const best = new Map<string, { item: T; score: number }>();
  for (let size = 1; size <= 3; size++) {
    for (let i = 0; i + size <= toks.length; i++) {
      const gram = toks.slice(i, i + size).join(" ");
      if (size === 1 && stem(gram).length < 4) continue;
      for (const item of items) {
        const s = similarity(gram, item.name);
        if (s >= minScore && s > (best.get(item.id)?.score ?? 0)) best.set(item.id, { item, score: s });
      }
    }
  }
  const list = [...best.values()].sort((a, b) => b.score - a.score);
  if (list.length === 0) return { status: "none" };
  if (list.length === 1 || list[0].score - list[1].score >= 0.1) return { status: "match", item: list[0].item };
  return { status: "ambiguous", candidates: list.slice(0, 6).map((l) => l.item) };
}

// ── Ma'lumotlar ro'yxatlari ─────────────────────────────────────

export interface AccountOpt extends Named {
  type: "CASH" | "BANK";
  currency: string;
  isActive: boolean;
}
export interface CategoryOpt extends Named {
  type: "income" | "expense";
  archived: boolean;
  isSystem: boolean;
  subcategories: { id: string; name: string; archived: boolean }[];
}
export interface CounterpartyOpt extends Named {
  type: string;
}
export interface DeptOpt extends Named {
  isActive: boolean;
}

export interface Options {
  accounts: AccountOpt[];
  categories: CategoryOpt[];
  counterparties: CounterpartyOpt[];
  departments: DeptOpt[];
}

/** AI (yoki bo'sh) tomonidan ajratilgan maydonlar - faqat TAKLIF, baribir ro'yxat bilan tekshiriladi. */
export interface AiHints {
  kind?: Kind | null;
  amount?: number | null;
  currency?: Cur | null;
  accountName?: string | null;
  categoryName?: string | null;
  subcategoryName?: string | null;
  counterpartyName?: string | null;
  departmentName?: string | null;
  description?: string | null;
  date?: string | null;
}

// ── Qoralama ────────────────────────────────────────────────────

export interface Cand {
  id: string;
  label: string;
  /** kategoriya ro'yxatida: tanlanganda subkategoriya ham */
  subId?: string | null;
}

export interface Draft {
  kind: Kind | null;
  amount: number;
  currency: Cur;
  currencyStated: boolean;
  accountId: string | null;
  accountLabel: string | null;
  categoryId: string | null;
  subcategoryId: string | null;
  categoryLabel: string | null;
  counterpartyId: string | null;
  counterpartyName: string | null;
  departmentName: string | null;
  description: string;
  date: string | null;
  /** tanlov ro'yxatlari (tugmalar uchun) */
  lists: { a: Cand[]; c: Cand[]; p: Cand[] };
  /** noaniq bo'lgan maydonlar uchun nomzodlar bor-yo'qligi */
  notes: string[];
  /** Bot keyingi xabarda shu maydon qiymatini kutmoqda */
  wait?: DraftInput | null;
  /** Qoralama turgan xabar - javobdan keyin o'sha yangilanadi */
  msg?: number | null;
}

export type DraftInput = "amount" | "party" | "note";

const HINT_CASH = /\b(kassa\w*|naqd\w*|nalichn\w*|nal)\b/;
const HINT_BANK = /\b(bank\w*|karta\w*|hisob raqam\w*|perechislen\w*|schet\w*|terminal\w*)\b/;

function candOf(n: Named, label?: string): Cand {
  return { id: n.id, label: label ?? n.name };
}

/** Hisob tanlash: ismi bo'yicha, bo'lmasa valyuta + kassa/bank ishorasi bo'yicha. */
export function resolveAccount(
  accounts: AccountOpt[],
  currency: Cur,
  hintName: string | null | undefined,
  text: string
): { account: AccountOpt | null; candidates: AccountOpt[] } {
  const active = accounts.filter((a) => a.isActive);
  const sameCur = active.filter((a) => a.currency === currency);
  if (hintName) {
    const p = pickBest(hintName, sameCur.length ? sameCur : active);
    if (p.status === "match" && p.item.currency === currency) return { account: p.item, candidates: sameCur };
  }
  const n = norm(text);
  const byText = scanText(text, sameCur, 0.9);
  if (byText.status === "match") return { account: byText.item, candidates: sameCur };
  let pool = sameCur;
  if (HINT_CASH.test(n) && !HINT_BANK.test(n)) pool = sameCur.filter((a) => a.type === "CASH");
  else if (HINT_BANK.test(n) && !HINT_CASH.test(n)) pool = sameCur.filter((a) => a.type === "BANK");
  if (pool.length === 1) return { account: pool[0], candidates: sameCur };
  return { account: null, candidates: sameCur };
}

export interface BuildInput {
  text: string;
  options: Options;
  ai?: AiHints | null;
  todayIso: string;
}

/** Matn + AI taklifi + mavjud ma'lumotlardan qoralama. Aniqlanmagan maydon null qoladi. */
export function buildDraft({ text, options, ai, todayIso }: BuildInput): Draft {
  const statedCur = detectCurrency(text) ?? ai?.currency ?? null;
  const currency: Cur = statedCur ?? "UZS";
  const kind = detectKind(text) ?? ai?.kind ?? null;
  const ruleAmount = detectAmount(text);
  const aiAmount = typeof ai?.amount === "number" && Number.isFinite(ai.amount) && ai.amount > 0 ? ai.amount : null;
  const amount = ruleAmount ?? aiAmount ?? 0;
  const date = detectDate(text, todayIso) ?? (ai?.date && /^\d{4}-\d{2}-\d{2}$/.test(ai.date) && ai.date <= todayIso ? ai.date : null);

  const notes: string[] = [];
  const lists: Draft["lists"] = { a: [], c: [], p: [] };

  // Hisob
  const acc = resolveAccount(options.accounts, currency, ai?.accountName, text);
  lists.a = acc.candidates.slice(0, 10).map((a) => candOf(a, `${a.name} (${a.currency})`));
  if (!acc.account) notes.push("hisob");

  // Kategoriya (yo'nalishga mos, arxivsiz, tizimiy emas)
  const wantType = kind === "IN" ? "income" : kind === "OUT" ? "expense" : null;
  const cats = options.categories.filter((c) => !c.archived && !c.isSystem && (!wantType || c.type === wantType));
  let categoryId: string | null = null;
  let subcategoryId: string | null = null;
  let categoryLabel: string | null = null;
  const catQuery = ai?.categoryName ?? null;
  let cpick: Pick<CategoryOpt> = catQuery ? pickBest(catQuery, cats) : scanText(text, cats, 0.88);
  if (cpick.status === "none" && ai?.subcategoryName) {
    const flat = cats.flatMap((c) => c.subcategories.filter((s) => !s.archived).map((s) => ({ id: `${c.id}|${s.id}`, name: s.name })));
    const sp = pickBest(ai.subcategoryName, flat);
    if (sp.status === "match") {
      const [cid, sid] = sp.item.id.split("|");
      const cat = cats.find((c) => c.id === cid)!;
      categoryId = cat.id;
      subcategoryId = sid;
      categoryLabel = `${cat.name} / ${sp.item.name}`;
      cpick = { status: "match", item: cat };
    }
  }
  if (cpick.status === "match" && !categoryId) {
    categoryId = cpick.item.id;
    categoryLabel = cpick.item.name;
    if (ai?.subcategoryName) {
      const sp = pickBest(ai.subcategoryName, cpick.item.subcategories.filter((s) => !s.archived));
      if (sp.status === "match") {
        subcategoryId = sp.item.id;
        categoryLabel = `${cpick.item.name} / ${sp.item.name}`;
      }
    }
  }
  const catCands = cpick.status === "ambiguous" ? cpick.candidates : cats;
  lists.c = catCands.slice(0, 12).map((c) => candOf(c));
  if (!categoryId) notes.push("kategoriya");

  // Kontragent
  let counterpartyId: string | null = null;
  let counterpartyName: string | null = null;
  const cpQuery = ai?.counterpartyName ?? null;
  const ppick: Pick<CounterpartyOpt> = cpQuery ? pickBest(cpQuery, options.counterparties) : scanText(text, options.counterparties, 0.88);
  if (ppick.status === "match") {
    counterpartyId = ppick.item.id;
    counterpartyName = ppick.item.name;
  } else if (ppick.status === "ambiguous") {
    lists.p = ppick.candidates.map((c) => candOf(c));
    notes.push("kontragent");
  } else if (cpQuery && cpQuery.trim()) {
    // Ro'yxatda yo'q: aytilgan ism matn sifatida (qoralamada ochiq ko'rsatiladi)
    counterpartyName = cpQuery.trim().slice(0, 200);
  }

  // Bo'lim
  let departmentName: string | null = null;
  const depts = options.departments.filter((d) => d.isActive);
  const dpick: Pick<DeptOpt> = ai?.departmentName ? pickBest(ai.departmentName, depts) : scanText(text, depts, 0.9);
  if (dpick.status === "match") departmentName = dpick.item.name;

  const description = (ai?.description?.trim() || text.trim()).slice(0, 300);

  return {
    kind,
    amount,
    currency,
    currencyStated: statedCur !== null,
    accountId: acc.account?.id ?? null,
    accountLabel: acc.account ? `${acc.account.name} (${acc.account.currency})` : null,
    categoryId,
    subcategoryId,
    categoryLabel,
    counterpartyId,
    counterpartyName,
    departmentName,
    description,
    date,
    lists,
    notes,
  };
}

// ── Xabar va tugmalar ───────────────────────────────────────────

const KIND_LABEL: Record<Kind, string> = { IN: "Kirim", OUT: "Chiqim" };

export function fmtMoney(n: number, cur: string): string {
  const s = Number.isInteger(n) ? n.toLocaleString("ru-RU") : n.toLocaleString("ru-RU", { maximumFractionDigits: 2 });
  return `${s} ${cur === "UZS" ? "so'm" : cur}`.replace(/\u00a0/g, " ");
}

function dateLabel(date: string | null, todayIso: string): string {
  if (!date || date === todayIso) return "bugun";
  if (date === addDays(todayIso, -1)) return `kecha (${date.split("-").reverse().join(".")})`;
  return date.split("-").reverse().join(".");
}

const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const UNSET = "<i>tanlanmagan</i>";

/** Qoralama xabari (Telegram HTML). */
export function draftText(d: Draft, todayIso: string): string {
  const head = d.kind ? `Qoralama: <b>${KIND_LABEL[d.kind]}</b>` : "Qoralama: <b>yo'nalish tanlanmagan</b>";
  const lines = [
    `📝 ${head}`,
    `💰 Summa: <b>${fmtMoney(d.amount, d.currency)}</b>`,
    `🏦 Hisob: ${d.accountLabel ? escHtml(d.accountLabel) : UNSET}`,
    `📂 Kategoriya: ${d.categoryLabel ? escHtml(d.categoryLabel) : UNSET}`,
    `👤 Kontragent: ${
      d.counterpartyId && d.counterpartyName
        ? escHtml(d.counterpartyName)
        : d.counterpartyName
          ? `${escHtml(d.counterpartyName)} <i>(ro'yxatda yo'q, matn)</i>`
          : UNSET
    }`,
  ];
  if (d.departmentName) lines.push(`🏢 Bo'lim: ${escHtml(d.departmentName)}`);
  lines.push(`📅 Sana: ${dateLabel(d.date, todayIso)}`);
  if (d.description) lines.push(`🗒 Izoh: ${escHtml(d.description)}`);
  const missing: string[] = [];
  if (!d.kind) missing.push("yo'nalish (kirim/chiqim)");
  if (!d.accountId) missing.push("hisob");
  if (!d.currencyStated && d.amount > 0) lines.push(`💱 <i>Valyuta aytilmadi, ${d.currency === "UZS" ? "so'm" : d.currency} deb oldim. Noto'g'ri bo'lsa «💰 Summa» tugmasi orqali ayting.</i>`);
  lines.push("");
  lines.push(missing.length ? `❗ Tasdiqlashdan oldin tanlang: ${missing.join(", ")}` : "Tasdiqlaysizmi?");
  return lines.join("\n");
}

export type Button = { text: string; callback_data: string; style?: "primary" | "success" | "danger" };

/** Callback ma'lumoti: Telegram chegarasi 64 bayt. */
export const cb = {
  ok: (id: string) => `fd:${id}:ok`,
  no: (id: string) => `fd:${id}:no`,
  kind: (id: string, k: Kind) => `fd:${id}:k:${k === "IN" ? "i" : "o"}`,
  list: (id: string, f: "a" | "c" | "p") => `fd:${id}:L:${f}`,
  pick: (id: string, f: "a" | "c" | "p", i: number) => `fd:${id}:s:${f}:${i}`,
  clear: (id: string, f: "c" | "p") => `fd:${id}:x:${f}`,
  back: (id: string) => `fd:${id}:b`,
  /** qiymatni yozib/aytib yuborish so'raladi */
  edit: (id: string, f: DraftInput) => `fd:${id}:e:${f}`,
  dates: (id: string) => `fd:${id}:D`,
  date: (id: string, ago: number) => `fd:${id}:d:${ago}`,
};

export function draftKeyboard(id: string, d: Draft): { inline_keyboard: Button[][] } {
  const rows: Button[][] = [];
  if (!d.kind) {
    rows.push([
      { text: "📥 Kirim", callback_data: cb.kind(id, "IN"), style: "primary" },
      { text: "📤 Chiqim", callback_data: cb.kind(id, "OUT"), style: "primary" },
    ]);
  }
  // Majburiy maydon yetishmasa - avval o'sha tanlanadi, "Tasdiqlash" hali chiqmaydi
  if (d.kind && !d.accountId) rows.push([{ text: "🏦 Hisobni tanlash", callback_data: cb.list(id, "a"), style: "primary" }]);
  const cancel: Button = { text: "❌ Bekor", callback_data: cb.no(id), style: "danger" };
  rows.push(d.kind && d.accountId ? [{ text: "✅ Tasdiqlash", callback_data: cb.ok(id), style: "success" }, cancel] : [cancel]);
  rows.push([
    { text: "💰 Summa", callback_data: cb.edit(id, "amount") },
    { text: "🏦 Hisob", callback_data: cb.list(id, "a") },
    { text: "📅 Sana", callback_data: cb.dates(id) },
  ]);
  rows.push([
    ...(d.lists.c.length ? [{ text: "📂 Kategoriya", callback_data: cb.list(id, "c") }] : []),
    { text: "👤 Kontragent", callback_data: d.lists.p.length ? cb.list(id, "p") : cb.edit(id, "party") },
    { text: "🗒 Izoh", callback_data: cb.edit(id, "note") },
  ]);
  if (d.kind) {
    const other: Kind = d.kind === "IN" ? "OUT" : "IN";
    rows.push([{ text: `🔄 Bu ${other === "IN" ? "kirim" : "chiqim"} edi`, callback_data: cb.kind(id, other) }]);
  }
  return { inline_keyboard: rows };
}

/** Sana: oxirgi 7 kun bir bosishda. Undan eskisi - xabarda aytiladi ("5 dekabr"). */
export function dateKeyboard(id: string, todayIso: string): { inline_keyboard: Button[][] } {
  const short = (iso: string) => iso.slice(8) + "." + iso.slice(5, 7);
  const b = (ago: number): Button => {
    const iso = addDays(todayIso, -ago);
    return { text: ago === 0 ? "Bugun" : ago === 1 ? "Kecha" : short(iso), callback_data: cb.date(id, ago) };
  };
  return { inline_keyboard: [[b(0), b(1), b(2)], [b(3), b(4), b(5), b(6)], [{ text: "⬅️ Orqaga", callback_data: cb.back(id) }]] };
}

export { addDays, dateLabel };

export function listKeyboard(id: string, f: "a" | "c" | "p", d: Draft): { inline_keyboard: Button[][] } {
  const rows: Button[][] = d.lists[f].map((c, i) => [{ text: c.label.slice(0, 60), callback_data: cb.pick(id, f, i) }]);
  const tail: Button[] = [{ text: "⬅️ Orqaga", callback_data: cb.back(id) }];
  if (f === "c" || f === "p") tail.unshift({ text: "🧹 Tozalash", callback_data: cb.clear(id, f) });
  if (f === "p") rows.push([{ text: "🔎 Boshqa ism yozish", callback_data: cb.edit(id, "party") }]);
  rows.push(tail);
  return { inline_keyboard: rows };
}

export const LIST_TITLE = { a: "🏦 Hisobni tanlang", c: "📂 Kategoriyani tanlang", p: "👤 Kontragentni tanlang" } as const;

export const INPUT_PROMPT: Record<DraftInput, string> = {
  amount: "💰 To'g'ri summani yozing yoki ayting (masalan: <i>600 ming</i> yoki <i>150 dollar</i>).",
  party: "👤 Kimga yoki kimdan? Ismini yozing yoki ayting.",
  note: "🗒 Izohni yozing yoki ayting.",
};

export const HELP_TEXT =
  "🎙 <b>Kirim-chiqim yozish</b>\n\n" +
  "Ovozli yoki matnli xabar yuboring. Men qoralama tayyorlayman, siz tekshirib tasdiqlaysiz.\n\n" +
  "Namunalar:\n" +
  "• <i>Kassadan 500 ming so'm ta'minotchi Karimga to'ladim</i>\n" +
  "• <i>Chiqim 200000 transport</i>\n" +
  "• <i>Kecha mijozdan 3 million so'm kirim bo'ldi, bankka tushdi</i>\n" +
  "• <i>Dollar kassadan 150 dollar xarajat qildim</i>\n\n" +
  "Tasdiqlamaguncha hech narsa yozilmaydi. Summa, sana, hisob - hammasini qoralama tagidagi tugmalar bilan to'g'rilash mumkin.";
