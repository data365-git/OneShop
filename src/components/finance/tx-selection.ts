"use client";

import { create } from "zustand";

// Tranzaksiyalar jadvalida tanlangan qatorlar - jadvaldan tashqaridagi
// tugmalar (masalan sahifa tepasidagi CSV) ham bilishi uchun.
export const useTxSelection = create<{ ids: string[]; setIds: (ids: string[]) => void }>((set) => ({
  ids: [],
  setIds: (ids) => set({ ids }),
}));

/** Tanlangan tranzaksiyalarni CSV faylga yuklab olish */
export async function downloadTransactionsCsv(ids: string[]) {
  const res = await fetch("/api/moliya/tranzaksiyalar/export", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new Error(data?.error?.message ?? "CSV yuklab bo'lmadi");
  }
  const blob = await res.blob();
  const name =
    /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ??
    `tranzaksiyalar-${new Date().toISOString().slice(0, 10)}.csv`;
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
