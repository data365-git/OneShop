"use client";

import { useMemo, useRef, useState } from "react";
import { RequiredMark } from "@/components/field";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import Modal from "@/components/modal";
import Select from "@/components/select";
import SearchSelect from "@/components/search-select";
import { toast } from "@/components/toast";
import { useDialog } from "@/components/use-dialog";
import { DecimalInput, FormFooter } from "../omborxona/fields";
import { unitTypeLabel } from "@/lib/labels";
import { formatNumber } from "@/lib/utils";
import type { UnitType } from "@prisma/client";

interface Warehouse {
  id: string;
  name: string;
}
export interface StockRow {
  warehouseId: string;
  productId: string;
  productName: string;
  sku: string;
  unitType: UnitType;
  qty: number;
}

interface Line {
  productId: string;
  qty: string;
}

// Ichki o'tkazma: manba ombor -> qabul qiluvchi ombor, mahsulotlar va miqdor.
// Server yana tekshiradi (ombor bir xil emas, qoldiq yetarli) va hammasini
// bitta tranzaksiyada ko'chiradi.
export default function TransferButton({
  warehouses,
  stock,
  defaultFromId,
  defaultProductId,
  label = "Yangi o'tkazma",
  className = "btn-primary",
}: {
  warehouses: Warehouse[];
  stock: StockRow[];
  defaultFromId?: string;
  /** Mahsulot sahifasidan: birinchi qatorda shu mahsulot tanlangan bo'ladi */
  defaultProductId?: string;
  label?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {/* O'tkazma uchun kamida 2 ta ombor kerak */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        disabled={warehouses.length < 2}
        className={`${className} disabled:opacity-50 disabled:cursor-not-allowed`}
      >
        <Plus size={16} aria-hidden /> {label}
      </button>
      {/* Sabab sichqoncha ustiga borishsiz ham ko'rinsin (telefonda title yo'q) */}
      {warehouses.length < 2 && <span className="text-xs text-ink-soft">Kamida 2 ta ombor kerak</span>}

      {open && (
        <TransferForm warehouses={warehouses} stock={stock} defaultFromId={defaultFromId} defaultProductId={defaultProductId} onClose={() => setOpen(false)} />
      )}
    </>
  );
}

function TransferForm({
  warehouses,
  stock,
  defaultFromId,
  defaultProductId,
  onClose,
}: {
  warehouses: Warehouse[];
  stock: StockRow[];
  defaultFromId?: string;
  defaultProductId?: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const { confirm, Dialog } = useDialog();
  const inflight = useRef(false);
  const [fromId, setFromId] = useState(defaultFromId ?? "");
  const [toId, setToId] = useState("");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<Line[]>([{ productId: defaultProductId ?? "", qty: "" }]);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const avail = useMemo(() => {
    const m = new Map<string, StockRow>();
    for (const s of stock) if (s.warehouseId === fromId && s.qty > 0) m.set(s.productId, s);
    return m;
  }, [stock, fromId]);
  const options = [...avail.values()].map((s) => ({
    value: s.productId,
    label: s.productName,
    hint: `${s.sku} - mavjud ${formatNumber(s.qty)} ${unitTypeLabel[s.unitType]}`,
  }));

  function setLine(i: number, patch: Partial<Line>) {
    setLines((ls) => ls.map((l, k) => (k === i ? { ...l, ...patch } : l)));
  }

  const dirty = toId !== "" || note !== "" || lines.some((l) => (l.productId && l.productId !== defaultProductId) || l.qty) || fromId !== (defaultFromId ?? "");

  // Manba o'zgarsa tanlangan qatorlar o'chadi - avval so'raymiz
  async function changeFrom(v: string) {
    if (v === fromId) return;
    if (lines.some((l) => l.productId || l.qty)) {
      const ok = await confirm("Manba ombor o'zgarsa, tanlangan mahsulotlar ro'yxati tozalanadi. Davom etasizmi?", {
        title: "Manba ombor o'zgaradi",
        confirmLabel: "O'zgartirish",
        cancelLabel: "Qoldirish",
        danger: false,
      });
      if (!ok) return;
    }
    setFromId(v);
    if (v === toId) setToId("");
    setLines([{ productId: "", qty: "" }]);
  }

  async function submit() {
    if (inflight.current) return;
    setErr(null);
    if (!fromId || !toId) return setErr("Qayerdan va qayerga omborni tanlang");
    if (fromId === toId) return setErr("Qayerdan va qayerga ombor bir xil bo'lishi mumkin emas");
    const items: { catalogProductId: string; quantity: number }[] = [];
    for (const l of lines) {
      if (!l.productId && !l.qty) continue;
      const q = Number(l.qty.replace(",", "."));
      const a = avail.get(l.productId);
      if (!l.productId) return setErr("Mahsulotni tanlang");
      if (!(q > 0)) return setErr("Miqdor 0 dan katta bo'lsin");
      if (a && q > a.qty + 1e-9) return setErr(`"${a.productName}": omborda faqat ${formatNumber(a.qty)} ${unitTypeLabel[a.unitType]} bor`);
      items.push({ catalogProductId: l.productId, quantity: q });
    }
    if (items.length === 0) return setErr("Kamida bitta mahsulot qo'shing");
    inflight.current = true;
    setSaving(true);
    try {
      const res = await fetch("/api/stock-transfers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fromWarehouseId: fromId, toWarehouseId: toId, note: note.trim() || undefined, items }),
      });
      const d = await res.json();
      if (!d.ok) return setErr(d.error?.message ?? "O'tkazma bajarilmadi");
      const from = warehouses.find((w) => w.id === fromId)?.name ?? "";
      const to = warehouses.find((w) => w.id === toId)?.name ?? "";
      toast.success(`O'tkazma bajarildi: ${items.length} ta mahsulot, ${from} → ${to}`);
      onClose();
      router.refresh();
    } catch {
      setErr("Tarmoq xatosi - qaytadan urinib ko'ring");
    } finally {
      inflight.current = false;
      setSaving(false);
    }
  }

  return (
    <>
      <Modal
        open
        onClose={() => onClose()}
        onSubmit={() => void submit()}
        busy={saving}
        dirty={dirty}
        size="lg"
        title="Yangi ichki o'tkazma"
        subtitle="Mahsulotlar manba ombordan chiqib, qabul qiluvchi omborga kiradi (tannarx saqlanadi)"
        footer={
          <FormFooter error={err}>
            <button type="button" onClick={() => onClose()} className="btn-soft" disabled={saving}>
              Bekor qilish
            </button>
            <button type="submit" className="btn-primary" aria-busy={saving} disabled={saving}>
              O&apos;tkazish
            </button>
          </FormFooter>
        }
      >
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-ink-soft mb-1">Qayerdan<RequiredMark /></label>
              <Select
                value={fromId}
                onChange={(v) => void changeFrom(v)}
                placeholder="Tanlang"
                aria-label="Qayerdan"
                options={warehouses.map((w) => ({ value: w.id, label: w.name }))}
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-ink-soft mb-1">Qayerga<RequiredMark /></label>
              <Select
                value={toId}
                onChange={setToId}
                placeholder="Tanlang"
                aria-label="Qayerga"
                options={warehouses.filter((w) => w.id !== fromId).map((w) => ({ value: w.id, label: w.name }))}
              />
            </div>
          </div>

          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-ink-soft mb-1">Mahsulotlar</p>
            {!fromId ? (
              <p className="text-[13px] text-ink-soft py-2">Avval manba omborni tanlang</p>
            ) : options.length === 0 ? (
              <p className="text-[13px] text-ink-soft py-2">Bu omborda ko&apos;chiriladigan qoldiq yo&apos;q</p>
            ) : (
              <div className="space-y-2">
                {lines.map((l, i) => {
                  const a = avail.get(l.productId);
                  return (
                    <div key={i} className="grid grid-cols-[1fr_auto] sm:grid-cols-[1fr_140px_auto] gap-2 items-start">
                      <div className="min-w-0">
                        <SearchSelect
                          value={l.productId}
                          onChange={(v) => setLine(i, { productId: v })}
                          placeholder="Mahsulot..."
                          ariaLabel={`${i + 1}-mahsulot`}
                          options={options.filter((o) => o.value === l.productId || !lines.some((x) => x.productId === o.value))}
                        />
                      </div>
                      <div className="order-3 sm:order-2 col-span-2 sm:col-span-1">
                        <DecimalInput value={l.qty} onChange={(v) => setLine(i, { qty: v })} placeholder="Miqdor" ariaLabel={`${i + 1}-mahsulot miqdori`} />
                        {a && (
                          <button
                            type="button"
                            className="text-[11px] text-primary font-semibold mt-0.5 min-h-6 text-left"
                            onClick={() => setLine(i, { qty: String(a.qty) })}
                          >
                            Mavjud: {formatNumber(a.qty)} {unitTypeLabel[a.unitType]} (hammasi)
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((_, k) => k !== i) : [{ productId: "", qty: "" }]))}
                        className="order-2 sm:order-3 h-9 w-9 inline-flex items-center justify-center rounded-lg hover:bg-panel-2 text-danger"
                        aria-label={`${i + 1}-mahsulotni olib tashlash`}
                        title="Olib tashlash"
                      >
                        <Trash2 size={16} aria-hidden />
                      </button>
                    </div>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setLines((ls) => [...ls, { productId: "", qty: "" }])}
                  disabled={lines.length >= options.length}
                  className="min-h-8 text-[13px] text-primary font-semibold inline-flex items-center gap-1 disabled:opacity-40"
                >
                  <Plus size={14} aria-hidden /> Mahsulot qo&apos;shish
                </button>
              </div>
            )}
            <p className="text-[11px] text-ink-soft mt-2">Faqat partiyadagi qoldiq o&apos;tkaziladi. Rulonlarni bu yerdan ko&apos;chirib bo&apos;lmaydi.</p>
          </div>

          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            placeholder="Izoh (ixtiyoriy)"
            aria-label="Izoh"
            className="w-full px-3 py-2 rounded-xl border border-border bg-panel text-sm"
          />
        </div>
      </Modal>
      {Dialog}
    </>
  );
}

/** Eski "bo'sh" (mahsulotsiz) o'tkazmani o'chirish */
export function DeleteTransferButton({ id, number }: { id: string; number: string }) {
  const router = useRouter();
  const { confirm, alert, Dialog } = useDialog();
  const [busy, setBusy] = useState(false);
  const inflight = useRef(false);
  async function run() {
    if (inflight.current) return;
    const ok = await confirm(`${number} o'tkazmasi mahsulotsiz yozilgan (hech narsa ko'chirmagan). Ro'yxatdan o'chiriladi.`, {
      title: "O'tkazmani o'chirish",
      confirmLabel: "O'chirish",
      danger: true,
    });
    if (!ok) return;
    inflight.current = true;
    setBusy(true);
    try {
      const res = await fetch(`/api/stock-transfers/${id}`, { method: "DELETE" });
      const d = await res.json();
      if (!d.ok) await alert(d.error?.message ?? "O'chirib bo'lmadi");
      else {
        toast.success(`O'tkazma o'chirildi: ${number}`);
        router.refresh();
      }
    } catch {
      await alert("Tarmoq xatosi - qaytadan urinib ko'ring");
    } finally {
      inflight.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <button
        type="button"
        onClick={run}
        disabled={busy}
        aria-busy={busy || undefined}
        aria-label={`${number} bo'sh o'tkazmasini o'chirish`}
        title="Bo'sh o'tkazmani o'chirish"
        className="h-9 w-9 shrink-0 inline-flex items-center justify-center rounded-lg text-ink-soft hover:bg-panel-2 hover:text-danger disabled:opacity-50"
      >
        <Trash2 size={16} aria-hidden />
      </button>
      {Dialog}
    </>
  );
}
