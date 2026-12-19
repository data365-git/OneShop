"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Edit2,
  Archive,
  ReceiptText,
  Download,
  Paperclip,
  Repeat,
  ArrowLeftRight,
  AlertTriangle,
  Eye,
  X,
} from "lucide-react";
import { cn, formatDate, formatMoney } from "@/lib/utils";
import { toast } from "@/components/toast";
import { downloadTransactionsCsv, useTxSelection } from "./tx-selection";
import { useDialog } from "@/components/use-dialog";
import { paymentMethodLabel, paymentSourceLabel } from "@/lib/labels";
import type { FinanceOptions } from "@/lib/finance-options";
import type { PaymentRow } from "@/lib/finance";
import { DirBadge, StatusBadge, ColorDot, EntityLink, CounterpartyLink, postJson } from "./ui";
import { EditPaymentModal, BatchEditModal, ReceiptModal } from "./modals";
import { usePageColumns } from "@/lib/page-settings";
import { COLUMN_LABEL, TX_COLUMNS, type ColumnKey } from "@/lib/finance-columns";

const RIGHT: ColumnKey[] = ["amount", "usd", "actions"];

// ── Jadval ──────────────────────────────────────────────────────

export default function TransactionsTable({
  rows,
  options,
  canWrite,
  openId,
}: {
  rows: PaymentRow[];
  options: FinanceOptions;
  canWrite: boolean;
  /** Ogohlantirishdan: shu operatsiya o'zi ochiladi */
  openId?: string | null;
}) {
  const router = useRouter();
  const { visible: columns } = usePageColumns("tranzaksiyalar", TX_COLUMNS);
  const { confirm, alert, Dialog } = useDialog();
  const [selected, setSelected] = useState<string[]>([]);
  const [editing, setEditing] = useState<PaymentRow | null>(null);
  const [receipt, setReceipt] = useState<PaymentRow | null>(null);
  const [batchOpen, setBatchOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  // Korzinaga yuborilgandan keyin toastda qisqa vaqt "Qaytarish" taklif qilinadi
  function offerUndo(ids: string[], label: string) {
    toast.success(label, {
      duration: 10000,
      action: {
        label: "Qaytarish",
        onClick: () => {
          void postJson("/api/moliya/tranzaksiya/restore-batch", { ids })
            .then(() => {
              toast.success(`${ids.length} ta operatsiya qaytarildi`);
              router.refresh();
            })
            .catch((e) => toast.error(e instanceof Error ? e.message : "Qaytarib bo'lmadi"));
        },
      },
    });
  }

  useEffect(() => {
    if (!openId) return;
    const row = rows.find((r) => r.id === openId);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- havoladan kelgan operatsiyani bir marta ochish
    if (row) setEditing(row);
  }, [openId, rows]);

  // Tanlov sahifa tepasidagi CSV tugmasiga ham ko'rinsin
  useEffect(() => {
    useTxSelection.getState().setIds(selected);
  }, [selected]);
  useEffect(() => () => useTxSelection.getState().setIds([]), []);

  // Sahifa (filtr) o'zgarsa - endi ko'rinmaydigan qatorlar tanlovdan chiqadi
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- ro'yxat almashganda tanlovni moslash
    setSelected((s) => s.filter((id) => rows.some((r) => r.id === id)));
  }, [rows]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && selected.length > 0 && !editing && !batchOpen && !receipt) setSelected([]);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected.length, editing, batchOpen, receipt]);

  // "Holat" jadvalning o'ng chetida kesilib qolmasin: Summadan oldin ko'rsatiladi
  const shownColumns = useMemo(() => {
    const si = columns.indexOf("status");
    const ai = columns.indexOf("amount");
    if (si < 0 || ai < 0 || si < ai) return columns;
    const next: ColumnKey[] = columns.filter((k) => k !== "status");
    next.splice(next.indexOf("amount"), 0, "status");
    return next;
  }, [columns]);

  const selectedRows = useMemo(() => rows.filter((r) => selected.includes(r.id)), [rows, selected]);
  const totals = useMemo(() => {
    const byCur = new Map<string, { in: number; out: number }>();
    for (const r of selectedRows) {
      if (r.dir === "TRANSFER" || r.status !== "CONFIRMED") continue;
      const t = byCur.get(r.currency) ?? { in: 0, out: 0 };
      if (r.dir === "IN") t.in += r.amount;
      else t.out += r.amount;
      byCur.set(r.currency, t);
    }
    return [...byCur.entries()];
  }, [selectedRows]);
  const allSelected = rows.length > 0 && rows.every((r) => selected.includes(r.id));
  const someSelected = selected.length > 0 && !allSelected;

  function toggleRow(id: string) {
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  }

  const [exporting, setExporting] = useState(false);
  async function exportSelected() {
    setExporting(true);
    try {
      await downloadTransactionsCsv(selected);
      toast.success(`${selected.length} ta tranzaksiya CSV ga yuklandi`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "CSV yuklab bo'lmadi");
    } finally {
      setExporting(false);
    }
  }

  async function trashSelected() {
    const locked = selectedRows.filter((r) => r.lockReason);
    if (locked.length > 0) {
      alert(`${locked.map((r) => r.number).join(", ")} - oylik to'lovlari. Ular "Xodimlar -> Oylik" sahifasidan o'chiriladi.`);
      return;
    }
    if (
      !(await confirm(`${selected.length} ta operatsiya korzinaga yuborilsinmi? Ularning ta'siri balansdan olib tashlanadi. Korzinadan tiklash mumkin.`, {
        title: "Korzinaga yuborish",
        confirmLabel: "Korzinaga yuborish",
        danger: false,
      }))
    )
      return;
    setBusy(true);
    try {
      const ids = selected;
      await postJson("/api/moliya/tranzaksiya/batch-trash", { ids });
      setSelected([]);
      offerUndo(ids, `${ids.length} ta operatsiya korzinaga yuborildi`);
      router.refresh();
    } catch (e) {
      alert(e instanceof Error ? e.message : "Xatolik");
    } finally {
      setBusy(false);
    }
  }

  function cell(key: ColumnKey, r: PaymentRow) {
    switch (key) {
      case "number":
        return <span className="font-mono text-xs text-ink-soft">{r.number}</span>;
      case "receipt":
        return <span className="font-mono text-xs">{r.receipt}</span>;
      case "date":
        return (
          <span className="whitespace-nowrap">
            <span className="text-ink">{formatDate(r.dateOnly)}</span>{" "}
            <span className="text-ink-soft ml-1">{r.time}</span>
          </span>
        );
      case "dir":
        return <DirBadge dir={r.dir} />;
      case "category":
        if (r.dir === "TRANSFER") return <span className="text-ink-soft">-</span>;
        return r.categoryName ? (
          <span className="inline-flex items-center gap-1.5 max-w-[200px]">
            <ColorDot color={r.categoryColor} />
            <span className="truncate">
              {r.categoryIcon && `${r.categoryIcon} `}
              {r.categoryName}
              {r.subcategoryName && <span className="text-ink-soft"> / {r.subcategoryName}</span>}
            </span>
          </span>
        ) : (
          <span className="text-ink-soft">-</span>
        );
      case "description":
        return (
          <span className="inline-flex items-center gap-1 max-w-[240px]" title={r.description ?? ""}>
            {r.attachment && <Paperclip size={12} className="shrink-0 text-ink-soft" />}
            {r.recurrence && <Repeat size={12} className="shrink-0 text-ink-soft" />}
            <span className="truncate text-ink-soft">{r.description ?? "-"}</span>
          </span>
        );
      case "account":
        return r.dir === "TRANSFER" ? (
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            {r.accountId ? <EntityLink href={`/moliya/hisoblar/${r.accountId}`}>{r.accountName ?? "-"}</EntityLink> : (r.accountName ?? "-")}
            <ArrowLeftRight size={11} className="text-ink-soft" />
            {r.targetAccountId ? <EntityLink href={`/moliya/hisoblar/${r.targetAccountId}`}>{r.targetAccountName ?? "-"}</EntityLink> : (r.targetAccountName ?? "-")}
          </span>
        ) : (
          <span className="whitespace-nowrap">
            {r.accountId ? <EntityLink href={`/moliya/hisoblar/${r.accountId}`}>{r.accountName ?? "-"}</EntityLink> : (r.accountName ?? "-")}
          </span>
        );
      case "counterparty":
        return (
          <span className="inline-flex flex-col min-w-[160px] max-w-[240px]">
            <span className="truncate" title={r.counterpartyName ?? undefined}>
              <CounterpartyLink id={r.counterpartyId} type={r.counterpartyType} name={r.counterpartyName} className="font-medium" />
            </span>
            {r.orderId && r.orderNumber && !columns.includes("source") && (
              <EntityLink href={`/buyurtmalar/${r.orderId}`} className="text-[11px] font-semibold text-primary" title="Buyurtmani ochish">
                {r.orderNumber}
              </EntityLink>
            )}
          </span>
        );
      case "department":
        return <span className="text-ink-soft">{r.department ?? "-"}</span>;
      case "responsible":
        return <span className="text-ink-soft">{r.responsibleName ?? "-"}</span>;
      case "source":
        return (
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className="chip bg-gray-100 text-gray-600 text-[10.5px]" title={r.sourceLabel ?? ""}>
              {paymentSourceLabel[r.sourceType as keyof typeof paymentSourceLabel] ?? r.sourceType}
            </span>
            {r.orderId && r.orderNumber && (
              <EntityLink href={`/buyurtmalar/${r.orderId}`} className="text-xs font-semibold text-primary" title="Buyurtmani ochish">
                {r.orderNumber}
              </EntityLink>
            )}
          </span>
        );
      case "project":
        return <span className="text-ink-soft">{r.project ?? "-"}</span>;
      case "method":
        return <span className="text-ink-soft whitespace-nowrap">{paymentMethodLabel[r.paymentMethod]}</span>;
      case "amount":
        return (
          <span
            className={cn(
              "font-bold whitespace-nowrap tabular-nums",
              r.dir === "IN" ? "text-success" : r.dir === "OUT" ? "text-danger" : "text-ink",
              r.status !== "CONFIRMED" && "opacity-60"
            )}
          >
            {r.dir === "IN" ? "+" : r.dir === "OUT" ? "-" : ""}
            {formatMoney(r.amount, r.currency)}
            {r.targetAmount !== null && r.targetCurrency && (
              <span className="block text-[11px] font-semibold text-ink-soft">→ {formatMoney(r.targetAmount, r.targetCurrency)}</span>
            )}
          </span>
        );
      case "usd":
        return r.missingRate ? (
          <span className="inline-flex items-center gap-1 text-amber-600 text-xs font-semibold" title="Kurs kiritilmagan">
            <AlertTriangle size={12} /> kurs yo&apos;q
          </span>
        ) : (
          <span className="tabular-nums text-ink-soft whitespace-nowrap">{r.usdAmount !== null ? formatMoney(r.usdAmount, "USD") : "-"}</span>
        );
      case "currency":
        return <span className="text-ink-soft">{r.currency}</span>;
      case "status":
        return <StatusBadge status={r.status} />;
      case "actions":
        return (
          <span className="inline-flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setReceipt(r)}
              title="Chek"
              aria-label={`Chek: ${r.number}`}
              className="p-2 rounded-lg text-ink-soft hover:bg-panel-2 hover:text-ink"
            >
              <ReceiptText size={15} aria-hidden />
            </button>
            <button
              type="button"
              onClick={() => setEditing(r)}
              title={canWrite ? "Tahrirlash" : "Ko'rish"}
              aria-label={`${canWrite ? "Tahrirlash" : "Ko'rish"}: ${r.number}`}
              className="p-2 rounded-lg text-ink-soft hover:bg-panel-2 hover:text-ink"
            >
              {canWrite ? <Edit2 size={14} aria-hidden /> : <Eye size={14} aria-hidden />}
            </button>
          </span>
        );
    }
  }

  return (
    <>
      {Dialog}
      <div className={cn("overflow-x-auto", selected.length > 0 && "pb-20")}>
        <table className="w-full text-[13px]" data-page-table="tranzaksiyalar">
          <thead>
            <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
              <th className="w-12 px-3 py-3" data-noexport>
                <input
                  type="checkbox"
                  className="size-[18px] align-middle cursor-pointer accent-[var(--color-primary)]"
                  aria-label="Hammasini tanlash"
                  checked={allSelected}
                  ref={(el) => {
                    if (el) el.indeterminate = someSelected;
                  }}
                  onChange={() => setSelected(allSelected ? [] : rows.map((r) => r.id))}
                />
              </th>
              {shownColumns.map((k) => (
                <th key={k} scope="col" className={cn("px-3 py-3 whitespace-nowrap", RIGHT.includes(k) ? "text-right" : "text-left")}>
                  {COLUMN_LABEL[k]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const isSel = selected.includes(r.id);
              return (
                <tr
                  key={r.id}
                  onClick={() => setEditing(r)}
                  className={cn(
                    "border-b border-border/50 cursor-pointer transition-colors",
                    isSel ? "bg-primary/5" : "hover:bg-gray-50/70",
                    (r.voided || r.status === "CANCELLED") && "opacity-50",
                    r.voided && "line-through"
                  )}
                >
                  {/* Katak atrofini bosish ham tanlaydi (kichik katakka tegish oson bo'lsin) */}
                  <td data-noexport
                    className="px-3 py-2.5 cursor-pointer"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (e.target === e.currentTarget) toggleRow(r.id);
                    }}
                  >
                    <input
                      type="checkbox"
                      className="size-[18px] align-middle cursor-pointer accent-[var(--color-primary)]"
                      aria-label={`Tanlash: ${r.number}`}
                      checked={isSel}
                      onChange={() => toggleRow(r.id)}
                    />
                  </td>
                  {shownColumns.map((k) => (
                    <td key={k} className={cn("px-3 py-2.5", RIGHT.includes(k) ? "text-right" : "text-left")}>
                      {cell(k, r)}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {selected.length > 0 && (
        <div
          role="toolbar"
          aria-label="Tanlangan operatsiyalar"
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 w-max max-w-[calc(100vw-2rem)] animate-fadeIn"
        >
          {/* Jadval ustida "suzib" turadi: yashil chegara + halo, yashilga moyil
              fon va chuqur soya - orqadagi qatorlar bilan qo'shilib ketmasin */}
          <div className="flex flex-wrap items-center gap-x-1 gap-y-2 p-2 rounded-2xl border-2 border-primary/45 bg-[color-mix(in_oklab,var(--color-panel)_90%,var(--color-primary))] shadow-[0_0_0_6px_color-mix(in_oklab,var(--color-primary)_14%,transparent),0_24px_56px_-12px_rgb(var(--c-shadow)/0.5)] dark:shadow-[0_0_0_6px_color-mix(in_oklab,var(--color-primary)_22%,transparent),0_24px_56px_-8px_rgb(0_0_0/0.85)]">
            <span className="inline-flex items-center gap-2 h-9 pl-1.5 pr-3 rounded-xl bg-accent-soft text-primary text-sm font-semibold">
              <span className="grid place-items-center min-w-6 h-6 px-1.5 rounded-lg bg-primary text-white text-xs font-bold tabular-nums">
                {selected.length}
              </span>
              ta tanlandi
            </span>

            {totals.map(([cur, t]) => {
              const net = t.in - t.out;
              return (
                <div key={cur} className="flex items-center gap-1 px-1">
                  {t.in > 0 && (
                    <div className="px-2.5 leading-tight">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-ink-soft">Kirim</div>
                      <div className="text-sm font-bold tabular-nums text-success whitespace-nowrap">+{formatMoney(t.in, cur)}</div>
                    </div>
                  )}
                  {t.out > 0 && (
                    <div className="px-2.5 leading-tight">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-ink-soft">Chiqim</div>
                      <div className="text-sm font-bold tabular-nums text-danger whitespace-nowrap">-{formatMoney(t.out, cur)}</div>
                    </div>
                  )}
                  {t.in > 0 && t.out > 0 && (
                    <div className="px-2.5 leading-tight border-l border-border">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-ink-soft">Sof</div>
                      <div className={cn("text-sm font-bold tabular-nums whitespace-nowrap", net >= 0 ? "text-ink" : "text-warning")}>
                        {net >= 0 ? "+" : "-"}
                        {formatMoney(Math.abs(net), cur)}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            <span className="hidden sm:block w-px h-7 bg-border mx-1" />

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={exporting}
                onClick={exportSelected}
                aria-busy={exporting}
                title="Tanlanganlarni CSV (Excel) faylga yuklab olish"
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-border bg-panel text-sm font-semibold text-ink hover:border-primary/40 hover:bg-accent-soft transition-colors disabled:opacity-50"
              >
                <Download size={14} className="text-primary" aria-hidden />
                CSV
              </button>
              {canWrite && (
                <>
                  <button
                    type="button"
                    onClick={() => (selected.length === 1 ? setEditing(selectedRows[0] ?? null) : setBatchOpen(true))}
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-border bg-panel text-sm font-semibold text-ink hover:border-primary/40 hover:bg-accent-soft transition-colors"
                  >
                    <Edit2 size={14} className="text-primary" aria-hidden />
                    Tahrirlash
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    aria-busy={busy}
                    onClick={trashSelected}
                    title="Korzinaga yuborish (keyin tiklash mumkin)"
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-border bg-panel text-sm font-semibold text-ink hover:border-warning/60 hover:bg-warning/10 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Archive size={14} className="text-warning" aria-hidden /> Korzinaga
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setSelected([])}
                title="Tanlovni bekor qilish (Esc)"
                aria-label="Tanlovni bekor qilish"
                className="grid place-items-center h-9 w-9 rounded-xl text-ink-soft hover:text-ink hover:bg-panel-2 transition-colors"
              >
                <X size={16} aria-hidden />
              </button>
            </div>
          </div>
        </div>
      )}

      {editing && (
        <EditPaymentModal
          key={editing.id}
          payment={editing}
          options={options}
          canWrite={canWrite}
          onClose={() => setEditing(null)}
          onTrashed={(p) => offerUndo([p.id], `${p.number} korzinaga yuborildi`)}
          onReceipt={(p) => {
            setEditing(null);
            setReceipt(p);
          }}
        />
      )}
      {batchOpen && <BatchEditModal ids={selected} options={options} onClose={() => setBatchOpen(false)} onDone={() => setSelected([])} />}
      {receipt && <ReceiptModal payment={receipt} onClose={() => setReceipt(null)} />}
    </>
  );
}
