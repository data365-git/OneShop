"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { cn } from "@/lib/utils";
import { downloadTransactionsCsv, useTxSelection } from "./tx-selection";

// Sahifa tepasidagi CSV: faqat tanlangan tranzaksiyalarni yuklaydi;
// hech narsa tanlanmagan bo'lsa o'chiq turadi.
export default function ExportCsvButton() {
  const ids = useTxSelection((s) => s.ids);
  const [busy, setBusy] = useState(false);
  const disabled = ids.length === 0 || busy;

  async function run() {
    if (disabled) return;
    setBusy(true);
    try {
      await downloadTransactionsCsv(ids);
    } catch (e) {
      window.alert(e instanceof Error ? e.message : "Xatolik");
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      onClick={run}
      disabled={disabled}
      title={ids.length ? `Tanlangan ${ids.length} ta tranzaksiyani CSV (Excel) faylga yuklab olish` : "Yuklab olish uchun avval jadvaldan tranzaksiyalarni tanlang"}
      className={cn(
        "group inline-flex items-center gap-1.5 h-[42px] px-3.5 rounded-xl border text-sm font-semibold shrink-0 transition-colors",
        ids.length
          ? "border-primary/40 bg-accent-soft text-primary hover:bg-primary hover:text-white"
          : "border-border bg-panel text-ink-soft opacity-50 cursor-not-allowed"
      )}
    >
      <Download size={15} />
      <span className="hidden sm:inline">CSV</span>
      {ids.length > 0 && (
        <span className="min-w-5 h-5 px-1 rounded-md bg-primary text-white group-hover:bg-white group-hover:text-primary text-[11px] font-bold grid place-items-center tabular-nums">{ids.length}</span>
      )}
    </button>
  );
}
