"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { RotateCcw, Trash2, Eraser } from "lucide-react";
import { formatDateTime, formatMoney, cn } from "@/lib/utils";
import { useDialog } from "@/components/use-dialog";
import type { PaymentRow } from "@/lib/finance";
import { DirBadge, postJson } from "./ui";

// Korzina: "Tiklash" - yozuv ro'yxatga va ta'siri balansga qaytadi.
// "Butunlay o'chirish" va "Korzinani tozalash" - faqat finance.manage.
export default function TrashTable({
  rows,
  canWrite,
  canManage,
}: {
  rows: PaymentRow[];
  canWrite: boolean;
  canManage: boolean;
}) {
  const router = useRouter();
  const { confirm, alert, Dialog } = useDialog();
  const [busy, setBusy] = useState<string | null>(null);

  async function run(id: string, fn: () => Promise<unknown>) {
    setBusy(id);
    try {
      await fn();
      router.refresh();
    } catch (e) {
      alert(e instanceof Error ? e.message : "Xatolik");
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      {Dialog}
      {canManage && rows.length > 0 && (
        <div className="flex justify-end px-4 pt-3">
          <button
            type="button"
            disabled={busy !== null}
            onClick={async () => {
              if (!(await confirm("Korzinadagi hamma operatsiya butunlay o'chirilsinmi? Ularni qaytarib bo'lmaydi."))) return;
              await run("all", () => postJson("/api/moliya/korzina", undefined, "DELETE"));
            }}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-danger/30 text-danger text-xs font-semibold hover:bg-danger/5 disabled:opacity-50"
          >
            <Eraser size={14} /> Korzinani tozalash
          </button>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
              <th className="text-left px-4 py-3">Raqam</th>
              <th className="text-left px-4 py-3">Tur</th>
              <th className="text-left px-4 py-3">Sana</th>
              <th className="text-left px-4 py-3">Hisob</th>
              <th className="text-left px-4 py-3">Kontragent / izoh</th>
              <th className="text-right px-4 py-3">Summa</th>
              <th className="text-left px-4 py-3">O&apos;chirilgan</th>
              <th className="text-right px-4 py-3">Amallar</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-border/50">
                <td className="px-4 py-3 font-mono text-xs text-ink-soft">{r.number}</td>
                <td className="px-4 py-3">
                  <DirBadge dir={r.dir} />
                </td>
                <td className="px-4 py-3 whitespace-nowrap text-ink-soft">
                  {r.dateOnly.split("-").reverse().join(".")} {r.time}
                </td>
                <td className="px-4 py-3">{r.dir === "TRANSFER" ? `${r.accountName} → ${r.targetAccountName}` : (r.accountName ?? "-")}</td>
                <td className="px-4 py-3 max-w-[260px]">
                  <p className="font-medium truncate">{r.counterpartyName ?? r.categoryName ?? "-"}</p>
                  {r.description && <p className="text-xs text-ink-soft truncate">{r.description}</p>}
                </td>
                <td className={cn("px-4 py-3 text-right font-bold whitespace-nowrap", r.dir === "IN" ? "text-success" : r.dir === "OUT" ? "text-danger" : "text-blue-600")}>
                  {r.dir === "IN" ? "+" : r.dir === "OUT" ? "-" : ""}
                  {formatMoney(r.amount, r.currency)}
                </td>
                <td className="px-4 py-3 text-xs">
                  <p className="text-ink">{formatDateTime(r.deletedAt)}</p>
                  <p className="text-ink-soft">{r.deletedByName ?? "-"}</p>
                  {r.deletedReason && <p className="text-ink-soft italic truncate max-w-[220px]" title={r.deletedReason}>{r.deletedReason}</p>}
                </td>
                <td className="px-4 py-3 text-right whitespace-nowrap">
                  {canWrite && (
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => run(r.id, () => postJson(`/api/moliya/tranzaksiya/${r.id}/restore`))}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-border text-xs font-semibold hover:bg-gray-50 disabled:opacity-50"
                    >
                      <RotateCcw size={13} /> Tiklash
                    </button>
                  )}
                  {canManage && (
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={async () => {
                        if (!(await confirm(`${r.number} butunlay o'chirilsinmi? Uni qaytarib bo'lmaydi.`))) return;
                        await run(r.id, () => postJson(`/api/moliya/tranzaksiya/${r.id}`, undefined, "DELETE"));
                      }}
                      aria-label={`Butunlay o'chirish: ${r.number}`}
                      className="ml-1 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-danger text-xs font-semibold hover:bg-danger/5 disabled:opacity-50"
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
