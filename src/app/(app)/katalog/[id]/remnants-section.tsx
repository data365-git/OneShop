"use client";

// Qoldiq bo'laklar: qo'shish, tahrirlash, "Ishlatildi", "Qaytarish", o'chirish.
// Yengil, mustaqil bo'lim - ombor qoldig'iga (partiya/rulon) ta'sir qilmaydi.

import { useRef, useState } from "react";
import { formatQty } from "@/lib/utils";
import { Label } from "@/components/field";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pencil, Plus, RotateCcw, Trash2, CheckCheck } from "lucide-react";
import Modal from "@/components/modal";
import Select from "@/components/select";
import { toast } from "@/components/toast";
import { useDialog } from "@/components/use-dialog";
import { DecimalInput, FormFooter } from "../../omborxona/fields";
import { ICON_BTN, parseDecimal } from "../../omborxona/helpers";

export interface RemnantRow {
  id: string;
  widthMm: number;
  lengthMm: number;
  areaM2: number;
  status: string;
  usedInOrderId: string | null;
  usedInOrderNumber: string | null;
  sourceRollId: string | null;
  createdAt: string;
}
export interface RollOption {
  id: string;
  label: string;
}

const INPUT = "w-full px-3 py-2 rounded-xl border border-border bg-panel text-[13px] tabular-nums";
const LABEL = "block text-xs text-ink-soft mb-1";

async function send(url: string, method: string, body?: unknown): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    const res = await fetch(url, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const d = await res.json();
    if (!d.ok) return { ok: false, message: d.error?.message ?? "Xato" };
    return { ok: true };
  } catch {
    return { ok: false, message: "Tarmoq xatosi - qaytadan urinib ko'ring" };
  }
}

function num(s: string): number | null {
  const n = parseDecimal(s);
  return typeof n === "number" && n > 0 ? n : null;
}

type ModalState = { kind: "add" } | { kind: "edit"; r: RemnantRow } | { kind: "use"; r: RemnantRow } | null;

export default function RemnantsSection({
  productId,
  remnants,
  rolls,
  canWrite,
}: {
  productId: string;
  remnants: RemnantRow[];
  rolls: RollOption[];
  canWrite: boolean;
}) {
  const router = useRouter();
  const { confirm, Dialog } = useDialog();
  const [modal, setModal] = useState<ModalState>(null);
  const [width, setWidth] = useState("");
  const [length, setLength] = useState("");
  const [rollId, setRollId] = useState("");
  const [orderNo, setOrderNo] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Qaytarish / O'chirish: qaysi bo'lak band va xato xabari o'sha kartochkada
  const [rowBusy, setRowBusy] = useState<string | null>(null);
  const [rowErr, setRowErr] = useState<{ id: string; message: string } | null>(null);
  const inflight = useRef(false);

  const availableArea = remnants.filter((r) => r.status === "available").reduce((s, r) => s + r.areaM2, 0);
  const availableCount = remnants.filter((r) => r.status === "available").length;

  function open(m: ModalState) {
    setErr(null);
    setOrderNo("");
    setRollId("");
    if (m?.kind === "edit") {
      setWidth(String(m.r.widthMm));
      setLength(String(m.r.lengthMm));
    } else {
      setWidth("");
      setLength("");
    }
    setModal(m);
  }

  async function run(p: Promise<{ ok: true } | { ok: false; message: string }>, done: string) {
    if (inflight.current) return;
    inflight.current = true;
    setBusy(true);
    const r = await p;
    inflight.current = false;
    setBusy(false);
    if (!r.ok) return setErr(r.message);
    toast.success(done);
    setModal(null);
    router.refresh();
  }

  function saveForm() {
    if (modal?.kind === "use") {
      setErr(null);
      return run(
        send(`/api/remnants/${modal.r.id}`, "PATCH", {
          status: "used",
          usedInOrderNumber: orderNo.trim() || null,
        }),
        "Qoldiq bo'lak ishlatilgan deb belgilandi"
      );
    }
    const w = num(width);
    const l = num(length);
    if (w == null || l == null) return setErr("Eni va uzunligi (mm) 0 dan katta son bo'lsin");
    setErr(null);
    if (modal?.kind === "add") {
      return run(
        send("/api/remnants", "POST", { catalogProductId: productId, widthMm: w, lengthMm: l, sourceRollId: rollId || null }),
        `Qoldiq bo'lak qo'shildi: ${w} x ${l} mm`
      );
    }
    if (modal?.kind === "edit") return run(send(`/api/remnants/${modal.r.id}`, "PATCH", { widthMm: w, lengthMm: l }), "Qoldiq bo'lak saqlandi");
  }

  async function giveBack(r: RemnantRow) {
    if (rowBusy) return;
    setRowBusy(r.id);
    setRowErr(null);
    const res = await send(`/api/remnants/${r.id}`, "PATCH", { status: "available" });
    setRowBusy(null);
    if (!res.ok) return setRowErr({ id: r.id, message: res.message });
    toast.success("Qoldiq bo'lak qaytarildi");
    router.refresh();
  }

  async function remove(r: RemnantRow) {
    if (rowBusy) return;
    const ok = await confirm(`${r.widthMm} x ${r.lengthMm} mm qoldiq bo'lak o'chiriladi. Davom etasizmi?`, {
      title: "Qoldiq bo'lakni o'chirish",
      confirmLabel: "O'chirish",
      danger: true,
    });
    if (!ok) return;
    setRowBusy(r.id);
    setRowErr(null);
    const res = await send(`/api/remnants/${r.id}`, "DELETE");
    setRowBusy(null);
    if (!res.ok) return setRowErr({ id: r.id, message: res.message });
    toast.success(`Qoldiq bo'lak o'chirildi: ${r.widthMm} x ${r.lengthMm} mm`);
    router.refresh();
  }

  const btn = ICON_BTN;
  const title = modal?.kind === "add" ? "Qoldiq bo'lak qo'shish" : modal?.kind === "edit" ? "Qoldiq bo'lakni tahrirlash" : "Qoldiq bo'lak ishlatildi";

  return (
    <div className="panel p-5 mb-4">
      <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
        <div>
          <h3 className="font-bold text-[15px]">Qoldiq bo&apos;laklar ({remnants.length})</h3>
          <p className="text-xs text-ink-soft mt-0.5">
            Bo&apos;sh: {availableCount} ta - jami {formatQty(availableArea, 2)} m²
          </p>
        </div>
        {canWrite && (
          <button type="button" className="btn-soft" onClick={() => open({ kind: "add" })}>
            <Plus size={14} /> Qoldiq bo&apos;lak qo&apos;shish
          </button>
        )}
      </div>

      {remnants.length === 0 ? (
        <p className="text-[13px] text-ink-soft py-2">Qoldiq bo&apos;lak yo&apos;q.</p>
      ) : (
        <ul className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2 text-[13px]">
          {remnants.map((r) => {
            const used = r.status !== "available";
            return (
              <li key={r.id} className="px-3 py-2 rounded-xl border border-border">
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0">
                    <span className="block font-semibold tabular-nums">
                      {r.widthMm} x {r.lengthMm} mm
                    </span>
                    <span className="block text-xs text-ink-soft tabular-nums">
                      {formatQty(r.areaM2, 2)} m²
                      {r.usedInOrderId && (
                        <>
                          {" - "}
                          <Link href={`/buyurtmalar/${r.usedInOrderId}`} className="text-primary font-semibold">
                            {r.usedInOrderNumber ?? "Buyurtma"}
                          </Link>
                        </>
                      )}
                    </span>
                  </span>
                  <span className="flex flex-wrap items-center justify-end gap-1 shrink-0">
                    <span
                      className={`chip ${
                        used ? "bg-slate-100 text-slate-700 border border-slate-200" : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                      }`}
                    >
                      {used ? "Ishlatilgan" : "Bo'sh"}
                    </span>
                    {canWrite &&
                      (used ? (
                        <button
                          type="button"
                          title="Qaytarish"
                          aria-label="Qaytarish"
                          className={btn}
                          disabled={rowBusy === r.id}
                          aria-busy={rowBusy === r.id || undefined}
                          onClick={() => giveBack(r)}
                        >
                          <RotateCcw size={16} aria-hidden />
                        </button>
                      ) : (
                        <>
                          <button type="button" title="Ishlatildi" aria-label="Ishlatildi deb belgilash" className={btn} onClick={() => open({ kind: "use", r })}>
                            <CheckCheck size={16} aria-hidden />
                          </button>
                          <button type="button" title="Tahrirlash" aria-label="Tahrirlash" className={btn} onClick={() => open({ kind: "edit", r })}>
                            <Pencil size={16} aria-hidden />
                          </button>
                          <span aria-hidden className="mx-0.5 h-5 w-px bg-border" />
                          <button
                            type="button"
                            title="O'chirish"
                            aria-label="O'chirish"
                            className="h-9 w-9 shrink-0 inline-flex items-center justify-center rounded-lg text-danger/80 hover:bg-rose-50 hover:text-danger disabled:opacity-50"
                            disabled={rowBusy === r.id}
                            aria-busy={rowBusy === r.id || undefined}
                            onClick={() => remove(r)}
                          >
                            <Trash2 size={16} aria-hidden />
                          </button>
                        </>
                      ))}
                  </span>
                </div>
                {rowErr?.id === r.id && (
                  <p role="alert" className="mt-2 text-xs text-danger">
                    {rowErr.message}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {modal && (
        <Modal
          open
          onClose={() => setModal(null)}
          onSubmit={saveForm}
          busy={busy}
          dirty={width !== "" || length !== "" || orderNo !== ""}
          size="sm"
          title={title}
          subtitle={modal.kind === "use" ? `${modal.r.widthMm} x ${modal.r.lengthMm} mm` : undefined}
          footer={
            <FormFooter error={err}>
              <button type="button" className="btn-soft" onClick={() => setModal(null)} disabled={busy}>
                Bekor qilish
              </button>
              <button type="submit" className="btn-primary" aria-busy={busy} disabled={busy}>
                {modal.kind === "use" ? "Ishlatildi" : "Saqlash"}
              </button>
            </FormFooter>
          }
        >
          <div className="space-y-4">
            {modal.kind === "use" ? (
              <div>
                <label className={LABEL}>Buyurtma raqami (ixtiyoriy)</label>
                <input value={orderNo} onChange={(e) => setOrderNo(e.target.value)} placeholder="Masalan: ORD-261214-001" className={INPUT} autoFocus />
                <p className="text-[11px] text-ink-soft mt-1">Bo&apos;sh qoldirsangiz, faqat &quot;ishlatildi&quot; deb belgilanadi.</p>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <Label required className={LABEL}>Eni (mm)</Label>
                    <DecimalInput value={width} onChange={setWidth} autoFocus ariaLabel="Eni, millimetr" />
                  </div>
                  <div>
                    <Label required className={LABEL}>Uzunligi (mm)</Label>
                    <DecimalInput value={length} onChange={setLength} ariaLabel="Uzunligi, millimetr" />
                    {num(length) != null && <p className="text-[11px] text-ink-soft mt-1 tabular-nums">= {formatQty(num(length)! / 1000, 2)} m</p>}
                  </div>
                </div>
                {num(width) != null && num(length) != null && (
                  <p className="text-xs text-ink-soft">Yuzasi: {formatQty((num(width)! * num(length)!) / 1e6, 2)} m²</p>
                )}
                {modal.kind === "add" && rolls.length > 0 && (
                  <div>
                    <label className={LABEL}>Qaysi rulondan (ixtiyoriy)</label>
                    <Select
                      value={rollId}
                      onChange={setRollId}
                      aria-label="Rulon"
                      options={[{ value: "", label: "Tanlanmagan" }, ...rolls.map((r) => ({ value: r.id, label: r.label }))]}
                    />
                  </div>
                )}
              </>
            )}
          </div>
        </Modal>
      )}
      {Dialog}
    </div>
  );
}
