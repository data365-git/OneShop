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
      aria-label={ids.length > 0 ? `CSV (${ids.length})` : "CSV"}
      className="btn-soft shrink-0 relative !px-0 w-10 grid place-items-center"
    >
      <Download size={16} aria-hidden />
      {ids.length > 0 && (
        <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-primary text-white text-[10px] font-extrabold grid place-items-center tabular-nums">
          {ids.length}
        </span>
      )}
    </button>
  );
}
