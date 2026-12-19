"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ExternalLink, Pencil, Trash2 } from "lucide-react";
import ClickableRow from "@/components/clickable-row";
import { useDialog } from "@/components/use-dialog";
import { callApi } from "@/components/staff/api-call";
import { toast } from "@/components/toast";
import { formatMoney } from "@/lib/utils";
import { fmtMonth } from "@/lib/date-format";
import { PayrollModal, type AccountOpt, type EmployeeOpt } from "./pay-salary-button";

export interface PayrollRowData {
  id: string;
  employeeId: string;
  employeeName: string;
  position: string | null;
  period: string;
  amount: number;
  currency: string;
  note: string;
  accountId: string;
  accountName: string | null;
  /** To'lov sanasi YYYY-MM-DD (ko'rsatish uchun DD.MM.YYYY ham) */
  date: string;
  dateLabel: string;
  /** Moliya operatsiyasi havolasi (bog'liq tranzaksiya bo'lsa) */
  txHref: string | null;
}

/** Oylik yozuvlari qatorlari: bitta tahrirlash oynasi hamma qator uchun */
export default function PayrollRows({
  rows,
  employees,
  accounts,
  canWrite,
  footer,
}: {
  rows: PayrollRowData[];
  employees: EmployeeOpt[];
  accounts: AccountOpt[];
  canWrite: boolean;
  /** `<tfoot>` (jami summa) - serverda tayyorlanadi */
  footer?: ReactNode;
}) {
  const router = useRouter();
  const { confirm, Dialog } = useDialog();
  const [editing, setEditing] = useState<PayrollRowData | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function remove(r: PayrollRowData) {
    const ok = await confirm(
      `${r.employeeName} - ${fmtMonth(r.period)}: ${formatMoney(r.amount, r.currency)} oylik yozuvi o'chirilsinmi?\n\nBog'liq moliya operatsiyasi korzinaga o'tadi va summa hisobga qaytariladi.`,
      { title: "Oylik yozuvini o'chirish", confirmLabel: "O'chirish" }
    );
    if (!ok) return;
    setBusy(r.id);
    const res = await callApi(`/api/xodimlar/oylik/${encodeURIComponent(r.id)}`, "DELETE");
    setBusy(null);
    if (!res.ok) return toast.error(res.message);
    toast.success("Oylik yozuvi o'chirildi");
    router.refresh();
  }

  return (
    <>
      <div className="overflow-x-auto">
      <table className="w-full text-[13px]" data-page-table="xodimlar-oylik">
        <thead>
          <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
            <th className="text-left px-5 py-3">Oy</th>
            <th className="text-left px-5 py-3">Xodim</th>
            <th className="text-left px-5 py-3">Sana</th>
            <th className="text-left px-5 py-3">Hisob</th>
            <th className="text-right px-5 py-3">Summa</th>
            <th className="text-left px-5 py-3">Izoh</th>
            <th className="text-right px-5 py-3">Amal</th>
          </tr>
        </thead>
        <tbody>
      {rows.map((a) => {
        const cells = (
          <>
            <td className="px-5 py-3 font-semibold whitespace-nowrap">{fmtMonth(a.period)}</td>
            <td className="px-5 py-3">
              <Link href={`/xodimlar/${encodeURIComponent(a.employeeId)}`} className="font-semibold text-primary hover:underline">
                {a.employeeName}
              </Link>
              {a.position && <div className="text-xs text-ink-soft">{a.position}</div>}
            </td>
            <td className="px-5 py-3 text-ink-soft whitespace-nowrap">{a.dateLabel}</td>
            <td className="px-5 py-3 text-ink-soft">{a.accountName ?? "-"}</td>
            <td className="px-5 py-3 text-right font-semibold whitespace-nowrap tabular-nums">{formatMoney(a.amount, a.currency)}</td>
            <td className="px-5 py-3 text-ink-soft">{a.note || "-"}</td>
            <td className="px-5 py-3">
              <div className="flex items-center justify-end gap-1">
                {a.txHref && (
                  <Link href={a.txHref} className="size-8 grid place-items-center rounded-lg text-ink-soft hover:text-primary hover:bg-panel-2" title="Moliya operatsiyasi" aria-label="Moliya operatsiyasi">
                    <ExternalLink size={14} aria-hidden />
                  </Link>
                )}
                {canWrite && (
                  <>
                    <button type="button" onClick={() => setEditing(a)} className="size-8 grid place-items-center rounded-lg hover:bg-panel-2 text-ink-soft hover:text-primary" title="Tahrirlash" aria-label="Tahrirlash">
                      <Pencil size={14} aria-hidden />
                    </button>
                    <button
                      type="button"
                      onClick={() => remove(a)}
                      disabled={busy === a.id}
                      className="size-8 grid place-items-center rounded-lg hover:bg-panel-2 text-ink-soft hover:text-danger disabled:opacity-50"
                      title="O'chirish"
                      aria-label="O'chirish"
                      aria-busy={busy === a.id}
                    >
                      <Trash2 size={14} aria-hidden />
                    </button>
                  </>
                )}
              </div>
            </td>
          </>
        );
        return a.txHref ? (
          <ClickableRow key={a.id} href={a.txHref} className="border-b border-border/50 hover:bg-panel-2">
            {cells}
          </ClickableRow>
        ) : (
          <tr key={a.id} className="border-b border-border/50">
            {cells}
          </tr>
        );
      })}
        </tbody>
        {footer}
      </table>
      </div>
      {editing && (
        <PayrollModal
          employees={employees}
          accounts={accounts}
          editing={{
            id: editing.id,
            employeeId: editing.employeeId,
            accountId: editing.accountId,
            period: editing.period,
            amount: editing.amount,
            note: editing.note,
            date: editing.date,
          }}
          onClose={() => setEditing(null)}
        />
      )}
      {Dialog}
    </>
  );
}
