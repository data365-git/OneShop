"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Columns3,
  GripVertical,
  ArrowUp,
  ArrowDown,
  RotateCcw,
  Edit2,
  Trash2,
  ReceiptText,
  Download,
  Paperclip,
  Repeat,
  ArrowLeftRight,
  AlertTriangle,
  Eye,
  X,
} from "lucide-react";
import { cn, formatMoney } from "@/lib/utils";
import { downloadTransactionsCsv, useTxSelection } from "./tx-selection";
import { useDialog } from "@/components/use-dialog";
import { paymentMethodLabel, paymentSourceLabel } from "@/lib/labels";
import type { FinanceOptions } from "@/lib/finance-options";
import type { PaymentRow } from "@/lib/finance";
import { DirBadge, StatusBadge, ColorDot, postJson } from "./ui";
import { EditPaymentModal, BatchEditModal, ReceiptModal } from "./modals";

// ── Ustunlar ────────────────────────────────────────────────────

export const COLUMN_KEYS = [
  "number",
  "receipt",
  "date",
  "dir",
  "category",
  "description",
  "account",
  "counterparty",
  "department",
  "responsible",
  "source",
  "project",
  "method",
  "amount",
  "usd",
  "currency",
  "status",
  "actions",
] as const;
export type ColumnKey = (typeof COLUMN_KEYS)[number];

export const COLUMN_LABEL: Record<ColumnKey, string> = {
  number: "Raqam",
  receipt: "Chek",
  date: "Sana va vaqt",
  dir: "Tur",
  category: "Kategoriya",
  description: "Izoh",
  account: "Hisob",
  counterparty: "Kontragent",
  department: "Bo'lim",
  responsible: "Kim (mas'ul)",
  source: "Manba",
  project: "Loyiha",
  method: "To'lov usuli",
  amount: "Summa",
  usd: "Dollar ekv.",
  currency: "Valyuta",
  status: "Holat",
  actions: "Amallar",
};

const DEFAULT_VISIBLE: Record<ColumnKey, boolean> = {
  number: true,
  receipt: false,
  date: true,
  dir: true,
  category: true,
  description: true,
  account: true,
  counterparty: true,
  department: true,
  responsible: false,
  source: true,
  project: false,
  method: false,
  amount: true,
  usd: false,
  currency: false,
  status: true,
  actions: true,
};

const RIGHT: ColumnKey[] = ["amount", "usd", "actions"];
const VISIBLE_KEY = "oneshop_finance_columns_v1";
const ORDER_KEY = "oneshop_finance_column_order_v1";

function isKey(v: unknown): v is ColumnKey {
  return typeof v === "string" && (COLUMN_KEYS as readonly string[]).includes(v);
}

function readVisible(): Record<ColumnKey, boolean> {
  try {
    const raw = localStorage.getItem(VISIBLE_KEY);
    if (!raw) return DEFAULT_VISIBLE;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out = { ...DEFAULT_VISIBLE };
    for (const k of COLUMN_KEYS) if (typeof parsed[k] === "boolean") out[k] = parsed[k] as boolean;
    return out;
  } catch {
    return DEFAULT_VISIBLE;
  }
}

function readOrder(): ColumnKey[] {
  try {
    const raw = localStorage.getItem(ORDER_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    const stored = Array.isArray(parsed) ? parsed.filter(isKey) : [];
    const unique = [...new Set(stored)];
    for (const k of COLUMN_KEYS) if (!unique.includes(k)) unique.push(k);
    return unique;
  } catch {
    return [...COLUMN_KEYS];
  }
}

function store(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // saqlanmasa ham joriy oynada ishlayveradi
  }
}

function useColumns() {
  const [visible, setVisible] = useState<Record<ColumnKey, boolean>>(DEFAULT_VISIBLE);
  const [order, setOrder] = useState<ColumnKey[]>([...COLUMN_KEYS]);
  // localStorage faqat brauzerda - birinchi chizilgandan keyin o'qiladi
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- brauzer xotirasidan bir marta tiklash
    setVisible(readVisible());
    setOrder(readOrder());
  }, []);
  return {
    visible,
    order,
    toggle(key: ColumnKey) {
      setVisible((prev) => {
        const next = { ...prev, [key]: !prev[key] };
        store(VISIBLE_KEY, next);
        return next;
      });
    },
    reorder(next: ColumnKey[]) {
      setOrder(next);
      store(ORDER_KEY, next);
    },
    reset() {
      setVisible(DEFAULT_VISIBLE);
      setOrder([...COLUMN_KEYS]);
      store(VISIBLE_KEY, DEFAULT_VISIBLE);
      store(ORDER_KEY, [...COLUMN_KEYS]);
    },
  };
}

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
  const cols = useColumns();
  const { confirm, alert, Dialog } = useDialog();
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [dragged, setDragged] = useState<ColumnKey | null>(null);
  const [dragOver, setDragOver] = useState<ColumnKey | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [editing, setEditing] = useState<PaymentRow | null>(null);
  const [receipt, setReceipt] = useState<PaymentRow | null>(null);
  const [batchOpen, setBatchOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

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
    if (!columnsOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setColumnsOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [columnsOpen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && selected.length > 0 && !editing && !batchOpen && !receipt) setSelected([]);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected.length, editing, batchOpen, receipt]);

  const columns = cols.order.filter((k) => cols.visible[k]);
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

  function moveColumn(key: ColumnKey, dir: -1 | 1) {
    const i = cols.order.indexOf(key);
    const j = i + dir;
    if (j < 0 || j >= cols.order.length) return;
    const next = [...cols.order];
    [next[i], next[j]] = [next[j], next[i]];
    cols.reorder(next);
  }

  function dropColumn(target: ColumnKey) {
    if (!dragged || dragged === target) return;
    const next = cols.order.filter((k) => k !== dragged);
    next.splice(next.indexOf(target), 0, dragged);
    cols.reorder(next);
  }

  const [exporting, setExporting] = useState(false);
  async function exportSelected() {
    setExporting(true);
    try {
      await downloadTransactionsCsv(selected);
    } catch (e) {
      window.alert(e instanceof Error ? e.message : "Xatolik");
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
    if (!(await confirm(`${selected.length} ta operatsiya korzinaga yuborilsinmi? Ularning ta'siri balansdan olib tashlanadi.`))) return;
    setBusy(true);
    try {
      await postJson("/api/moliya/tranzaksiya/batch-trash", { ids: selected });
      setSelected([]);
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
            <span className="text-ink">{r.dateOnly.split("-").reverse().join(".")}</span>
            <span className="text-ink-soft ml-1.5">{r.time}</span>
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
            {r.accountName ?? "-"} <ArrowLeftRight size={11} className="text-ink-soft" /> {r.targetAccountName ?? "-"}
          </span>
        ) : (
          <span className="whitespace-nowrap">{r.accountName ?? "-"}</span>
        );
      case "counterparty":
        return <span className="font-medium">{r.counterpartyName ?? "-"}</span>;
      case "department":
        return <span className="text-ink-soft">{r.department ?? "-"}</span>;
      case "responsible":
        return <span className="text-ink-soft">{r.responsibleName ?? "-"}</span>;
      case "source":
        return (
          <span className="chip bg-gray-100 text-gray-600 text-[10.5px] whitespace-nowrap" title={r.orderNumber ?? r.sourceLabel ?? ""}>
            {paymentSourceLabel[r.sourceType as keyof typeof paymentSourceLabel] ?? r.sourceType}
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
              r.dir === "IN" ? "text-success" : r.dir === "OUT" ? "text-danger" : "text-blue-600",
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
              className="p-1.5 rounded-lg text-ink-soft hover:bg-gray-100 hover:text-ink"
            >
              <ReceiptText size={15} />
            </button>
            <button
              type="button"
              onClick={() => setEditing(r)}
              title={canWrite ? "Tahrirlash" : "Ko'rish"}
              aria-label={`${canWrite ? "Tahrirlash" : "Ko'rish"}: ${r.number}`}
              className="p-1.5 rounded-lg text-ink-soft hover:bg-gray-100 hover:text-ink"
            >
              {canWrite ? <Edit2 size={14} /> : <Eye size={14} />}
            </button>
          </span>
        );
    }
  }

  return (
    <>
      {Dialog}
      <div className="flex justify-end px-3 pt-3">
        <div ref={menuRef} className="relative">
          <button
            type="button"
            onClick={() => setColumnsOpen((o) => !o)}
            aria-expanded={columnsOpen}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-border text-xs font-semibold text-ink-soft hover:bg-gray-50"
          >
            <Columns3 size={14} /> Ustunlar
          </button>
          {columnsOpen && (
            <div className="absolute right-0 z-30 mt-1.5 w-64 rounded-xl border border-border bg-panel shadow-lg p-2 animate-fadeIn" role="menu" aria-label="Ustunlar">
              <div className="flex items-center justify-between px-1 pb-2 mb-1 border-b border-border">
                <span className="text-xs font-bold text-ink-soft uppercase tracking-wider">Ustunlar</span>
                <button type="button" onClick={cols.reset} className="inline-flex items-center gap-1 text-xs text-primary font-semibold">
                  <RotateCcw size={12} /> Standart tartib
                </button>
              </div>
              <div className="max-h-80 overflow-auto">
                {cols.order.map((key, i) => (
                  <div
                    key={key}
                    draggable
                    onDragStart={() => setDragged(key)}
                    onDragEnd={() => {
                      setDragged(null);
                      setDragOver(null);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOver(key);
                    }}
                    onDrop={() => {
                      dropColumn(key);
                      setDragged(null);
                      setDragOver(null);
                    }}
                    className={cn(
                      "flex items-center gap-1.5 px-1 py-1 rounded-lg text-sm",
                      dragOver === key && dragged !== key && "bg-primary/10",
                      dragged === key && "opacity-50"
                    )}
                  >
                    <GripVertical size={14} className="text-ink-soft cursor-grab shrink-0" aria-hidden />
                    <label className="flex-1 flex items-center gap-2 cursor-pointer">
                      <input type="checkbox" checked={cols.visible[key]} onChange={() => cols.toggle(key)} />
                      {COLUMN_LABEL[key]}
                    </label>
                    <button
                      type="button"
                      disabled={i === 0}
                      onClick={() => moveColumn(key, -1)}
                      aria-label={`Yuqoriga: ${COLUMN_LABEL[key]}`}
                      className="p-0.5 rounded hover:bg-gray-100 disabled:opacity-30"
                    >
                      <ArrowUp size={13} />
                    </button>
                    <button
                      type="button"
                      disabled={i === cols.order.length - 1}
                      onClick={() => moveColumn(key, 1)}
                      aria-label={`Pastga: ${COLUMN_LABEL[key]}`}
                      className="p-0.5 rounded hover:bg-gray-100 disabled:opacity-30"
                    >
                      <ArrowDown size={13} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="text-[11px] tracking-wider font-bold text-ink-soft uppercase border-b border-border bg-panel-2">
              <th className="w-12 px-3 py-3">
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
              {columns.map((k) => (
                <th key={k} className={cn("px-3 py-3 whitespace-nowrap", RIGHT.includes(k) ? "text-right" : "text-left")}>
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
                  <td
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
                  {columns.map((k) => (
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
                title="Tanlanganlarni CSV (Excel) faylga yuklab olish"
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-border bg-panel text-sm font-semibold text-ink hover:border-primary/40 hover:bg-accent-soft transition-colors disabled:opacity-50"
              >
                <Download size={14} className="text-primary" />
                CSV
              </button>
              {canWrite && (
                <>
                  <button
                    type="button"
                    onClick={() => (selected.length === 1 ? setEditing(selectedRows[0] ?? null) : setBatchOpen(true))}
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-border bg-panel text-sm font-semibold text-ink hover:border-primary/40 hover:bg-accent-soft transition-colors"
                  >
                    <Edit2 size={14} className="text-primary" />
                    Tahrirlash
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={trashSelected}
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl bg-danger/10 text-danger text-sm font-semibold hover:bg-danger hover:text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Trash2 size={14} /> O&apos;chirish
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setSelected([])}
                title="Tanlovni bekor qilish (Esc)"
                aria-label="Tanlovni bekor qilish"
                className="grid place-items-center h-9 w-9 rounded-xl text-ink-soft hover:text-ink hover:bg-gray-100 transition-colors"
              >
                <X size={16} />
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
