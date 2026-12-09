export const EVENT_LABELS: Record<string, string> = {
  login: "Kirdi",
  login_failed: "Kirishda xato",
  code_sent: "Kod yuborildi",
  code_send_failed: "Kod yuborilmadi",
  code_ok: "Kod to'g'ri",
  code_failed: "Xato kod",
  locked: "Bloklandi",
  unlocked: "Blokdan chiqarildi",
  not_me: "«Bu men emasman» bosildi",
  foreign_login: "Chet davlatdan kirish",
  new_location: "Yangi joydan kirish",
  reauth_ok: "Qulf ochildi",
  telegram_linked: "Telegram ulandi",
  telegram_unlinked: "Telegram uzildi",
  settings_changed: "Sozlamalar o'zgardi",
  device_blocked: "Qurilma bloklandi",
};

const REASONS: Record<string, string> = {
  unknown_user: "bunday login yo'q",
  wrong_password: "parol noto'g'ri",
  inactive: "akkaunt faol emas",
  locked: "akkaunt bloklangan",
  device_blocked: "qurilma bloklangan",
  too_many_attempts: "kod ko'p marta xato",
  not_me: "«Bu men emasman»",
};

/** Short human text of an event's `detail` (never contains codes). */
export function describeDetail(detail: Record<string, unknown> | null): string {
  if (!detail) return "";
  const parts: string[] = [];
  if (detail.purpose === "reauth") parts.push("qulf oynasi");
  if (typeof detail.attemptsLeft === "number") parts.push(`urinish qoldi: ${detail.attemptsLeft}`);
  if (typeof detail.reason === "string") parts.push(REASONS[detail.reason] ?? detail.reason);
  if (typeof detail.username === "string") parts.push(`login: ${detail.username}`);
  if (detail.stage === "second_factor") parts.push("kod kutilmoqda");
  if (detail.stage === "failed") parts.push("urinish");
  if (typeof detail.until === "string") {
    const until = new Date(detail.until);
    parts.push(until.getUTCFullYear() >= 2999 ? "rahbar ochmaguncha" : `${fmtDateTime(detail.until)} gacha`);
  }
  if (typeof detail.name === "string") parts.push(detail.name);
  return parts.join(", ");
}

export function fmtDateTime(value: string | null | undefined): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

/** OneShop API javobi: { ok, data } / { ok: false, error: { message } } */
export async function secApi<T>(url: string, init?: RequestInit): Promise<{ ok: true; data: T } | { ok: false; error: string; status: number }> {
  try {
    const res = await fetch(url, { cache: "no-store", ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
    const body = (await res.json().catch(() => null)) as { ok?: boolean; data?: T; error?: { message?: string } } | null;
    if (!res.ok || !body?.ok) return { ok: false, error: body?.error?.message ?? "Xatolik yuz berdi", status: res.status };
    return { ok: true, data: body.data as T };
  } catch {
    return { ok: false, error: "Server bilan ulanib bo'lmadi", status: 0 };
  }
}

export type PillVariant = "ok" | "warn" | "bad" | "neutral";
export const PILL: Record<PillVariant, string> = {
  ok: "chip bg-emerald-50 text-emerald-700",
  warn: "chip bg-amber-50 text-amber-700",
  bad: "chip bg-rose-50 text-rose-700",
  neutral: "chip bg-slate-100 text-slate-700",
};
