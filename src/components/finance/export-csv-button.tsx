"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { Download } from "lucide-react";
import { toast } from "@/components/toast";
import { downloadTransactionsCsv, useTxSelection } from "./tx-selection";

// Sahifa tepasidagi CSV: jadvalda qator tanlangan bo'lsa - faqat shular,
// tanlanmagan bo'lsa - joriy filtr bo'yicha hamma qatorlar.
export default function ExportCsvButton() {
  const ids = useTxSelection((s) => s.ids);
  const params = useSearchParams();
  const [busy, setBusy] = useState(false);

  async function run() {
    if (busy) return;
    setBusy(true);
    try {
      const q = new URLSearchParams(params.toString());
      for (const k of ["page", "size", "sort", "open"]) q.delete(k);
      await downloadTransactionsCsv(ids, q.toString());
      toast.success(ids.length ? `${ids.length} ta tranzaksiya CSV ga yuklandi` : "CSV yuklab olindi");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "CSV yuklab bo'lmadi");
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      onClick={run}
      aria-busy={busy}
      disabled={busy}
      title={ids.length ? `Tanlangan ${ids.length} ta tranzaksiyani CSV (Excel) faylga yuklab olish` : "Joriy filtr bo'yicha hamma tranzaksiyalarni CSV (Excel) faylga yuklab olish"}
      className="btn-soft shrink-0"
    >
      <Download size={15} aria-hidden />
      <span className="hidden sm:inline">{ids.length > 0 ? `CSV (${ids.length})` : "CSV"}</span>
      <span className="sm:hidden sr-only">CSV</span>
    </button>
  );
}
