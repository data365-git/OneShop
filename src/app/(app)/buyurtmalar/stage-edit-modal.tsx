"use client";

import { useId, useRef, useState } from "react";
import { Check, Trash2 } from "lucide-react";
import Modal from "@/components/modal";
import { toast } from "@/components/toast";
import { cn } from "@/lib/utils";
import { ORDER_STAGE_COLORS, ORDER_STAGE_COLOR_STYLE, stageColor } from "@/lib/order-stage-palette";

export interface EditableStage {
  id: string;
  name: string;
  color: string;
  description: string | null;
  isSystem: boolean;
}

/**
 * OS-164: kanban ustunidagi qalamcha - nom, rang, tavsif va o'chirish (Bitrix kabi).
 * Tizim bosqichini o'chirib bo'lmaydi (yashirish mumkin); ichida buyurtma bor
 * bosqichni server o'chirmaydi va sababini aytadi.
 */
export default function StageEditModal({
  stage,
  onClose,
  onSaved,
}: {
  stage: EditableStage | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const uid = useId();
  if (!stage) return null;
  return <Inner key={stage.id} uid={uid} stage={stage} onClose={onClose} onSaved={onSaved} />;
}

function Inner({ uid, stage, onClose, onSaved }: { uid: string; stage: EditableStage; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(stage.name);
  const [color, setColor] = useState(stageColor(stage.color));
  const [description, setDescription] = useState(stage.description ?? "");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const busyRef = useRef(false);
  const dirty = name !== stage.name || color !== stageColor(stage.color) || description !== (stage.description ?? "");

  async function run(method: "PATCH" | "DELETE") {
    if (busyRef.current) return;
    if (method === "PATCH" && !name.trim()) return setErr("Bosqich nomini kiriting");
    busyRef.current = true;
    setBusy(true);
    setErr("");
    try {
      const res = await fetch(`/api/order-stages/${stage.id}`, {
        method,
        headers: method === "PATCH" ? { "Content-Type": "application/json" } : undefined,
        body: method === "PATCH" ? JSON.stringify({ name: name.trim(), color, description: description.trim() || null }) : undefined,
      });
      const d = await res.json().catch(() => null);
      if (!d?.ok) {
        setErr(d?.error?.message ?? "Saqlab bo'lmadi");
        setConfirmDel(false);
        return;
      }
      toast.success(method === "DELETE" ? `"${stage.name}" bosqichi o'chirildi` : `"${name.trim()}" saqlandi`);
      onSaved();
    } catch {
      setErr("Server bilan ulanib bo'lmadi");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title="Bosqichni tahrirlash"
      subtitle={stage.name}
      busy={busy}
      dirty={dirty}
      onSubmit={() => void run("PATCH")}
      footer={
        <>
          {!stage.isSystem && (
            <button
              type="button"
              className="btn-danger mr-auto"
              disabled={busy}
              onClick={() => (confirmDel ? void run("DELETE") : setConfirmDel(true))}
            >
              <Trash2 size={14} aria-hidden /> {confirmDel ? "Ha, o'chirish" : "O'chirish"}
            </button>
          )}
          <button type="button" className="btn-soft" disabled={busy} onClick={onClose}>
            Bekor qilish
          </button>
          <button type="submit" className="btn-primary" disabled={busy} aria-busy={busy}>
            Saqlash
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {err && (
          <p role="alert" className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-sm text-danger">
            {err}
          </p>
        )}
        <div>
          <label htmlFor={`${uid}-n`} className="block text-xs text-ink-soft mb-1">Nomi</label>
          <input id={`${uid}-n`} value={name} maxLength={60} autoFocus onChange={(e) => setName(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-border bg-panel" />
        </div>
        <div>
          <label htmlFor={`${uid}-d`} className="block text-xs text-ink-soft mb-1">Tavsif (ixtiyoriy)</label>
          <textarea id={`${uid}-d`} value={description} maxLength={200} rows={2} onChange={(e) => setDescription(e.target.value)} placeholder="Bu bosqichda nima bo'ladi" className="w-full px-3 py-2 rounded-xl border border-border bg-panel text-sm" />
        </div>
        <div>
          <span id={`${uid}-c`} className="block text-xs text-ink-soft mb-1">Rang</span>
          <div className="flex gap-2 flex-wrap" role="group" aria-labelledby={`${uid}-c`}>
            {ORDER_STAGE_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                title={ORDER_STAGE_COLOR_STYLE[c].name}
                aria-label={ORDER_STAGE_COLOR_STYLE[c].name}
                aria-pressed={color === c}
                onClick={() => setColor(c)}
                className={cn("w-8 h-8 rounded-full border-2 grid place-items-center", ORDER_STAGE_COLOR_STYLE[c].dot, color === c ? "border-ink" : "border-transparent")}
              >
                {color === c && <Check size={14} className="text-white" />}
              </button>
            ))}
          </div>
        </div>
        {stage.isSystem && <p className="text-xs text-ink-soft">Tizim bosqichini o&apos;chirib bo&apos;lmaydi - Sozlamalarda yashirish yoki arxivlash mumkin.</p>}
      </div>
    </Modal>
  );
}
