// Xodimlar bo'limining sof qismi (bazaga murojaat yo'q - testlanadi):
// vaqtinchalik parol, parol qoidasi, ish jadvali, Telegram username.

// ── Vaqtinchalik parol ─────────────────────────────────────────

/**
 * Parolni rahbar emas, server o'ylab topadi: qo'lda qo'yilgani deyarli har
 * doim bir xil va zaif bo'ladi. Alifboda chalkashadigan belgilar yo'q
 * (i l o 0 1) - parol og'zaki aytiladi va qog'ozga yoziladi. 12 belgi,
 * ~59 bit; bir martalik (birinchi kirishda almashtiriladi).
 */
export const TEMP_PASSWORD_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
export const TEMP_PASSWORD_LENGTH = 12;

/** `randomInt` - kriptografik tasodif (Math.random emas) */
export function generateTemporaryPassword(
  randomInt: (max: number) => number,
  length = TEMP_PASSWORD_LENGTH
): string {
  let out = "";
  for (let i = 0; i < length; i += 1) out += TEMP_PASSWORD_ALPHABET[randomInt(TEMP_PASSWORD_ALPHABET.length)];
  return out;
}

/** O'qishga qulay: "abcd-efgh-jkmn" */
export function groupPassword(p: string): string {
  return p.match(/.{1,4}/g)?.join("-") ?? p;
}

/** Yangi parol qoidasi. Xato bo'lsa - matni, aks holda null */
export function passwordProblem(password: string, username: string): string | null {
  if (password.length < 8) return "Parol kamida 8 belgi bo'lsin";
  if (password.length > 128) return "Parol juda uzun";
  if (!/[A-Za-zЀ-ӿ]/.test(password) || !/\d/.test(password)) return "Parolda harf ham, raqam ham bo'lsin";
  if (password.toLowerCase().includes(username.toLowerCase()) && username.length >= 3) return "Parolda login bo'lmasin";
  return null;
}

// ── Ish jadvali ────────────────────────────────────────────────

/** 1 = dushanba ... 7 = yakshanba (ISO) */
export interface WorkDay {
  weekday: number;
  startsAt: string;
  endsAt: string;
}

export const WEEKDAY_SHORT = ["", "Du", "Se", "Ch", "Pa", "Ju", "Sh", "Ya"];
export const WEEKDAY_NAME = ["", "Dushanba", "Seshanba", "Chorshanba", "Payshanba", "Juma", "Shanba", "Yakshanba"];
export const DEFAULT_WORK_HOURS = { startsAt: "09:00", endsAt: "18:00" };

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export function isWorkDayValid(d: WorkDay): boolean {
  return Number.isInteger(d.weekday) && d.weekday >= 1 && d.weekday <= 7 && TIME.test(d.startsAt) && TIME.test(d.endsAt) && d.startsAt !== d.endsAt;
}

/** Bazadan kelgan qiymatni tekshirib, hafta tartibida qaytaradi (yaroqsizi tashlanadi) */
export function parseWorkSchedule(raw: unknown): WorkDay[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<number>();
  const out: WorkDay[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const d = { weekday: Number((r as WorkDay).weekday), startsAt: String((r as WorkDay).startsAt), endsAt: String((r as WorkDay).endsAt) };
    if (!isWorkDayValid(d) || seen.has(d.weekday)) continue;
    seen.add(d.weekday);
    out.push(d);
  }
  return sortWorkSchedule(out);
}

export function sortWorkSchedule(s: readonly WorkDay[]): WorkDay[] {
  return [...s].sort((a, b) => a.weekday - b.weekday);
}

/**
 * Kunni yoqadi yoki o'chiradi. Yangi kun o'zidan oldingi eng yaqin ish
 * kunining soatini oladi (oldinda bo'lmasa - keyingisining, umuman
 * bo'lmasa - 09:00-18:00).
 */
export function toggleWorkDay(s: readonly WorkDay[], weekday: number): WorkDay[] {
  if (s.some((d) => d.weekday === weekday)) return s.filter((d) => d.weekday !== weekday);
  const sorted = sortWorkSchedule(s);
  const earlier = sorted.filter((d) => d.weekday < weekday);
  const before = earlier[earlier.length - 1];
  const src = before ?? sorted[0] ?? DEFAULT_WORK_HOURS;
  return sortWorkSchedule([...s, { weekday, startsAt: src.startsAt, endsAt: src.endsAt }]);
}

export function setWorkDayTime(s: readonly WorkDay[], weekday: number, field: "startsAt" | "endsAt", value: string): WorkDay[] {
  return s.map((d) => (d.weekday === weekday ? { ...d, [field]: value } : d));
}

/** Shu kunning soatlarini barcha ish kunlariga qo'yadi */
export function applyHoursToAll(s: readonly WorkDay[], weekday: number): WorkDay[] {
  const src = s.find((d) => d.weekday === weekday);
  if (!src) return [...s];
  return s.map((d) => ({ ...d, startsAt: src.startsAt, endsAt: src.endsAt }));
}

/**
 * Qisqa ko'rinish: bir xil soatli kunlar bitta qatorda, ketma-ket uch va
 * undan ko'p kun - oraliq bilan. "Du-Ju 09:00-18:00", "Sh 10:00-15:00"
 */
export function summarizeWorkSchedule(s: readonly WorkDay[], names: readonly string[] = WEEKDAY_SHORT): string[] {
  const hours = (d: WorkDay) => `${d.startsAt}-${d.endsAt}`;
  const groups = new Map<string, number[][]>();
  const sorted = sortWorkSchedule(s);
  sorted.forEach((d, i) => {
    const h = hours(d);
    const runs = groups.get(h) ?? [];
    const prev = sorted[i - 1];
    const last = runs[runs.length - 1];
    if (prev && hours(prev) === h && prev.weekday === d.weekday - 1 && last) last.push(d.weekday);
    else runs.push([d.weekday]);
    groups.set(h, runs);
  });
  return [...groups].map(([h, runs]) => {
    const days = runs.map((run) =>
      run.length >= 3 ? `${names[run[0]]}-${names[run[run.length - 1]]}` : run.map((w) => names[w]).join(", ")
    );
    return `${days.join(", ")} ${h}`;
  });
}

/** Haftalik ish soati (tungi smena - ertasi kuni tugaydi) */
export function weeklyHours(s: readonly WorkDay[]): number {
  const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const total = s.reduce((sum, d) => {
    let diff = mins(d.endsAt) - mins(d.startsAt);
    if (diff < 0) diff += 24 * 60;
    return sum + diff;
  }, 0);
  return Math.round((total / 60) * 10) / 10;
}

/**
 * Kechikish (daqiqa): kelgan vaqt (Toshkent, "HH:MM") ish boshlanishidan
 * keyin bo'lsa. Shu kun ish kuni bo'lmasa yoki o'z vaqtida kelgan bo'lsa - 0.
 * `grace` - kechirimli daqiqalar.
 */
export function lateMinutes(s: readonly WorkDay[], weekday: number, arrivedAt: string, grace = 5): number {
  const day = s.find((d) => d.weekday === weekday);
  if (!day) return 0;
  const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const late = mins(arrivedAt) - mins(day.startsAt);
  return late > grace ? late : 0;
}

// ── Telegram username ──────────────────────────────────────────

/**
 * "@user", "t.me/user", "https://t.me/user" -> "user". Bo'sh - null.
 * Telegram qoidasi: 5-32 belgi, harf bilan boshlanadi, a-z 0-9 _.
 * Yaroqsiz bo'lsa - `false`.
 */
export function normalizeTelegram(raw: string | null | undefined): string | null | false {
  const v = (raw ?? "").trim().replace(/^(https?:\/\/)?(t\.me\/|telegram\.me\/)?@?/i, "");
  if (!v) return null;
  return /^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(v) ? v : false;
}

/** Tug'ilgan kunga necha kun qoldi (bugun - 0); 29-fevral kabisa bo'lmagan yilda 28-fevral */
export function daysToBirthday(birthDate: string, today: string): number {
  const [ty, tm, td] = today.split("-").map(Number);
  const [, bm, bd] = birthDate.split("-").map(Number);
  const at = (y: number) => {
    const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    const day = bm === 2 && bd === 29 && !leap ? 28 : bd;
    return Date.UTC(y, bm - 1, day);
  };
  const now = Date.UTC(ty, tm - 1, td);
  let next = at(ty);
  if (next < now) next = at(ty + 1);
  return Math.round((next - now) / 86_400_000);
}

// ── Davomat xulosasi ───────────────────────────────────────────

/** UTC vaqtni Toshkent (UTC+5, yozgi vaqt yo'q) kuni, hafta kuni va soatiga */
export function tashkentClock(at: Date | string): { date: string; weekday: number; time: string } {
  const d = new Date(new Date(at).getTime() + 5 * 3_600_000);
  const iso = d.toISOString();
  const wd = d.getUTCDay();
  return { date: iso.slice(0, 10), weekday: wd === 0 ? 7 : wd, time: iso.slice(11, 16) };
}

export interface AttendanceRow {
  clockIn: Date | string;
  clockOut: Date | string | null;
  totalHours: number | null;
}

/**
 * Davr bo'yicha davomat: kelgan kunlar, jami soat, kechikishlar (ish
 * jadvaliga ko'ra; birinchi kelishi hisobga olinadi).
 */
export function attendanceSummary(rows: readonly AttendanceRow[], schedule: readonly WorkDay[], grace = 5) {
  const firstByDay = new Map<string, { weekday: number; time: string }>();
  let minutes = 0;
  for (const r of rows) {
    const c = tashkentClock(r.clockIn);
    const prev = firstByDay.get(c.date);
    if (!prev || c.time < prev.time) firstByDay.set(c.date, { weekday: c.weekday, time: c.time });
    minutes += hoursToMinutes(r.totalHours);
  }
  let lateDays = 0;
  let lateTotal = 0;
  for (const d of firstByDay.values()) {
    const m = lateMinutes(schedule, d.weekday, d.time, grace);
    if (m > 0) {
      lateDays += 1;
      lateTotal += m;
    }
  }
  return { days: firstByDay.size, hours: Math.round((minutes / 60) * 10) / 10, minutes, lateDays, lateMinutes: lateTotal };
}

// ── Davomat: kelish / tanaffus / ketish ────────────────────────

export interface PauseSpan {
  pauseStart: Date | string;
  pauseEnd: Date | string | null;
}

/**
 * Ishlagan daqiqalar: kelishdan `until` gacha, tanaffuslar ayirilgan
 * (ochiq tanaffus `until` gacha hisoblanadi). Manfiy bo'lmaydi.
 */
export function workedMinutes(clockIn: Date | string, until: Date | string, pauses: readonly PauseSpan[] = []): number {
  const start = new Date(clockIn).getTime();
  const end = new Date(until).getTime();
  if (!(end > start)) return 0;
  let paused = 0;
  for (const p of pauses) {
    const ps = Math.max(new Date(p.pauseStart).getTime(), start);
    const pe = Math.min(p.pauseEnd ? new Date(p.pauseEnd).getTime() : end, end);
    if (pe > ps) paused += pe - ps;
  }
  return Math.max(0, Math.floor((end - start - paused) / 60_000));
}

/**
 * "Ketdim" bosilmay qolgan (kechagi) yozuvni qaysi vaqtda yopish: o'sha
 * kungi ish jadvalidagi tugash vaqti (kelishdan keyin bo'lsa), aks holda
 * kelish vaqtining o'zi (0 soat) - taxmin bilan soat qo'shib yubormaymiz.
 */
export function autoCloseAt(clockIn: Date | string, schedule: readonly WorkDay[]): Date {
  const inAt = new Date(clockIn);
  const c = tashkentClock(inAt);
  const day = schedule.find((d) => d.weekday === c.weekday);
  if (day) {
    const end = new Date(`${c.date}T${day.endsAt}:00+05:00`);
    if (end > inAt) return end;
  }
  return inAt;
}

/** Bazadagi o'nlik soat (0.43) -> butun daqiqa (26) */
export function hoursToMinutes(hours: number | null | undefined): number {
  return hours ? Math.round(hours * 60) : 0;
}

/** Ishlagan vaqt odam o'qiydigan ko'rinishda: "26 daq", "7 soat", "7 soat 05 daq" */
export function fmtDuration(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h === 0) return `${r} daq`;
  return r === 0 ? `${h} soat` : `${h} soat ${String(r).padStart(2, "0")} daq`;
}

// ── Oylik: bir oy bo'yicha hisob-kitob ─────────────────────────

export interface PayrollPaid {
  amount: number;
  currency: string;
}

/**
 * Xodimning bir oydagi oyligi: belgilangan oylik (asos), to'langani va
 * qoldiq. Qoldiq faqat xodim oyligi valyutasidagi to'lovlardan hisoblanadi;
 * boshqa valyutadagi to'lovlar `paidOther`da alohida ko'rsatiladi (kurs bilan
 * aralashtirmaymiz). Qoldiq manfiy bo'lmaydi - ortiqcha to'langani `over`da.
 */
export function payrollRemaining(base: number, salaryCurrency: string, payments: readonly PayrollPaid[]) {
  let paid = 0;
  const paidOther: Record<string, number> = {};
  for (const p of payments) {
    if (p.currency === salaryCurrency) paid += p.amount;
    else paidOther[p.currency] = (paidOther[p.currency] ?? 0) + p.amount;
  }
  const diff = Math.round((base - paid) * 100) / 100;
  return {
    base,
    paid: Math.round(paid * 100) / 100,
    paidOther,
    remaining: diff > 0 ? diff : 0,
    over: diff < 0 ? -diff : 0,
  };
}
