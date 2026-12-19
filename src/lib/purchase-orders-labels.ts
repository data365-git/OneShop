// Zakaz yorliqlari va manbalari (server va mijoz uchun umumiy, bazasiz)

export const PO_SOURCES = ["CHINA", "DUBAI", "LOCAL", "OTHER"] as const;
export type POSource = (typeof PO_SOURCES)[number];

export const PO_SOURCE_LABEL: Record<POSource, string> = {
  CHINA: "Xitoy",
  DUBAI: "Dubay",
  LOCAL: "Mahalliy do'kon",
  OTHER: "Boshqa",
};

export function poSourceLabel(s: string | null | undefined): string {
  return s && s in PO_SOURCE_LABEL ? PO_SOURCE_LABEL[s as POSource] : "";
}

/** Zakaz holati yorlig'i: ORDERED = "Buyurtma berildi" (mijoz qarori) */
export const PO_STATUS_LABEL = {
  ORDERED: "Buyurtma berildi",
  PARTIAL: "Qisman keldi",
  RECEIVED: "Keldi",
  CANCELLED: "Bekor",
} as const;
