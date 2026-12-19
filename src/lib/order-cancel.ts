// Buyurtmani bekor qilish: sabab ro'yxatdan tanlanadi, izoh alohida (ixtiyoriy).
// Sof funksiyalar - server (transition route) va testlar bir xil qoidadan foydalanadi.

/** Bekor qilishda qaytarilgan pul yozuvi shu matn bilan boshlanadi */
export const REFUND_PREFIX = "Bekor qilindi - qaytarildi";
/** Tahrirdan keyin ortiqcha to'lov qaytarilganda */
export const OVERPAY_REFUND_PREFIX = "Ortiqcha to'lov qaytarildi";

/** Qaytarish yozuvimi (bekor qilish yoki ortiqcha to'lovni qaytarish) */
export function isRefundDescription(description: string | null | undefined): boolean {
  const d = description ?? "";
  return d.startsWith(REFUND_PREFIX) || d.startsWith(OVERPAY_REFUND_PREFIX);
}

export const CANCEL_REASON_OTHER = "OTHER";

export interface CancelReasonOpt {
  code: string;
  label: string;
  isActive: boolean;
}

export interface CancelReasonInput {
  reasonCode?: string | null;
  reasonNote?: string | null;
  /** Eski mijozlar (bot, eski oyna): bitta erkin matn */
  legacyReason?: string | null;
}

export type CancelReasonResult =
  | { ok: true; code: string; label: string; note: string | null; text: string }
  | { ok: false; message: string; code: "REASON_REQUIRED" | "REASON_INVALID" | "NOTE_REQUIRED" };

const MIN_NOTE = 3;

/**
 * Sababni tekshiradi. Kod katalogdagi faol sabab bo'lishi shart; "Boshqa" tanlansa izoh majburiy.
 * Kod berilmasa, faqat eski erkin matn qabul qilinadi (u "Boshqa" + izoh sifatida yoziladi).
 */
export function resolveCancelReason(input: CancelReasonInput, catalog: CancelReasonOpt[]): CancelReasonResult {
  const note = input.reasonNote?.trim() || null;
  let code = input.reasonCode?.trim() || "";
  let effNote = note;
  if (!code) {
    const legacy = input.legacyReason?.trim() ?? "";
    if (legacy.length < MIN_NOTE) {
      return { ok: false, message: "Bekor qilish sababini ro'yxatdan tanlang", code: "REASON_REQUIRED" };
    }
    code = CANCEL_REASON_OTHER;
    effNote = legacy;
  }
  const found = catalog.find((r) => r.code === code && r.isActive);
  if (!found) {
    return { ok: false, message: "Bunday bekor qilish sababi yo'q. Ro'yxatdan tanlang", code: "REASON_INVALID" };
  }
  if (code === CANCEL_REASON_OTHER && (effNote ?? "").length < MIN_NOTE) {
    return { ok: false, message: "\"Boshqa\" sababni tanlasangiz, izohda sababni yozing", code: "NOTE_REQUIRED" };
  }
  return {
    ok: true,
    code,
    label: found.label,
    note: effNote,
    text: effNote ? `${found.label}: ${effNote}` : found.label,
  };
}

/** Sabab statistikasi: tarix qatorlaridan sabab bo'yicha son */
export function countCancelReasons(
  rows: { reasonCode: string | null }[],
  catalog: { code: string; label: string }[]
): { code: string; label: string; count: number }[] {
  const labels = new Map(catalog.map((c) => [c.code, c.label]));
  const counts = new Map<string, number>();
  for (const r of rows) {
    const k = r.reasonCode ?? "UNKNOWN";
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([code, count]) => ({ code, label: labels.get(code) ?? "Sabab ko'rsatilmagan", count }))
    .sort((a, b) => b.count - a.count);
}
