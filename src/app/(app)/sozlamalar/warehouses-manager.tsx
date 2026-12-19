"use client";
import type { ReactNode } from "react";
import { RequiredMark } from "@/components/field";

import { useId, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, Pencil, Trash2 } from "lucide-react";
import { useDialog } from "@/components/use-dialog";
import { toast } from "@/components/toast";
import Modal from "@/components/modal";

interface Row {
  id: string;
  name: string;
  address: string | null;
  isActive: boolean;
}
interface Draft {
  id?: string;
  name: string;
  address: string;
  isActive: boolean;
}

/** Ombor formasi (yangi / tahrirlash) - Sozlamalar va Filiallar sahifalarida bir xil */
export function WarehouseFormModal(props: { open: boolean; onClose: () => void; warehouse?: Row | null }) {
  // Yopilganda o'chadi - har ochilganda forma toza boshlanadi
  if (!props.open) return null;
  return <WarehouseForm key={props.warehouse?.id ?? "new"} {...props} />;
}

function WarehouseForm({
  open,
  onClose,
  warehouse,
}: {
  open: boolean;
  onClose: () => void;
  warehouse?: Row | null;
}) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft>(
    warehouse
      ? { id: warehouse.id, name: warehouse.name, address: warehouse.address ?? "", isActive: warehouse.isActive }
      : { name: "", address: "", isActive: true }
  );
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const uid = useId();
  const [initial] = useState(() => JSON.stringify(draft));

  async function save() {
    if (savingRef.current) return;
    if (!draft.name.trim()) return setErr("Ombor nomini kiriting");
    savingRef.current = true;
    setSaving(true);
    setErr(null);
    try {
      const res = await fetch(draft.id ? `/api/warehouses/${draft.id}` : "/api/warehouses", {
        method: draft.id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: draft.name.trim(), address: draft.address, isActive: draft.isActive }),
      });
      const data = await res.json();
      if (!data.ok) return setErr(data.error?.message ?? "Saqlab bo'lmadi");
      toast.success(draft.id ? `"${draft.name.trim()}" saqlandi` : `"${draft.name.trim()}" ombori qo'shildi`);
      onClose();
      router.refresh();
    } catch {
      setErr("Tarmoq xatosi - qaytadan urinib ko'ring");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      title={draft.id ? "Omborni tahrirlash" : "Yangi ombor"}
      onSubmit={save}
      busy={saving}
      dirty={JSON.stringify(draft) !== initial}
      footer={
        <>
          {err && (
            <p role="alert" className="mr-auto self-center text-sm text-danger">
              {err}
            </p>
          )}
          <button type="button" onClick={onClose} disabled={saving} className="btn-soft">
            Bekor qilish
          </button>
          <button type="submit" disabled={saving} aria-busy={saving} className="btn-primary">
            Saqlash
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div>
          <label htmlFor={`${uid}-name`} className="block text-xs text-ink-soft mb-1">
            Nomi<RequiredMark />
          </label>
          <input
            id={`${uid}-name`}
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            placeholder="Masalan: Asosiy ombor"
            className="w-full px-3 py-2 rounded-xl border border-border bg-panel"
            autoFocus
            autoComplete="off"
          />
        </div>
        <div>
          <label htmlFor={`${uid}-addr`} className="block text-xs text-ink-soft mb-1">
            Manzil (ixtiyoriy)
          </label>
          <input
            id={`${uid}-addr`}
            value={draft.address}
            onChange={(e) => setDraft({ ...draft, address: e.target.value })}
            placeholder="Masalan: Toshkent, Chilonzor"
            className="w-full px-3 py-2 rounded-xl border border-border bg-panel"
          />
        </div>
        <label className="inline-flex items-center gap-2">
          <input type="checkbox" checked={draft.isActive} onChange={(e) => setDraft({ ...draft, isActive: e.target.checked })} className="accent-primary size-4" />
          <span className="text-sm">Faol</span>
        </label>
        {!draft.isActive && <p className="text-xs text-ink-soft">Yopiq omborga kirim va o&apos;tkazma qilib bo&apos;lmaydi. Omborda qoldiq bo&apos;lsa, yopib bo&apos;lmaydi.</p>}
      </div>
    </Modal>
  );
}

export default function WarehousesManager({
  warehouses,
  header,
  extra,
  canWrite = true,
}: {
  warehouses: Row[];
  header?: ReactNode;
  extra?: ReactNode;
  canWrite?: boolean;
}) {
  const router = useRouter();
  const [modal, setModal] = useState<{ warehouse: Row | null } | null>(null);
  const { confirm, Dialog } = useDialog();

  async function remove(id: string, name: string) {
    const ok = await confirm(
      `"${name}" ombori o'chiriladi. Faqat hech qanday partiya, harakat yoki o'tkazma bog'lanmagan ombor o'chadi; aks holda omborni yopish (Faol belgisini olib tashlash) taklif qilinadi.`,
      { title: "Omborni o'chirish", confirmLabel: "O'chirish" }
    );
    if (!ok) return;
    try {
      const res = await fetch(`/api/warehouses/${id}`, { method: "DELETE" });
      const d = await res.json();
      if (!d.ok) return toast.error(d.error?.message ?? "O'chirib bo'lmadi");
      toast.success(`"${name}" ombori o'chirildi`);
      router.refresh();
    } catch {
      toast.error("Tarmoq xatosi - qaytadan urinib ko'ring");
    }
  }

  return (
    <div>
      <header className="flex items-center gap-2 mb-4 flex-wrap">
        {header}
        <div className="ml-auto flex items-center gap-2">
          {extra}
          {canWrite && (
            <button type="button" onClick={() => setModal({ warehouse: null })} className="btn-soft h-8 px-3 text-xs">
              <Plus size={14} aria-hidden /> Yangi ombor
            </button>
          )}
        </div>
      </header>

      <ul className="divide-y divide-border">
        {warehouses.map((w) => (
          <li key={w.id} className="py-2 flex items-center justify-between">
            <Link href={`/filiallar/${w.id}`} className="min-w-0 hover:text-primary">
              <p className="font-semibold text-sm">
                {w.name}
                {!w.isActive && <span className="chip bg-slate-100 text-slate-700 border border-slate-200 ml-2">Yopiq</span>}
              </p>
              {w.address && <p className="text-xs text-ink-soft">{w.address}</p>}
            </Link>
            {canWrite && (
              <div className="flex items-center gap-1">
                <button type="button" onClick={() => setModal({ warehouse: w })} className="size-8 grid place-items-center rounded-lg hover:bg-panel-2 text-primary" title="Tahrirlash" aria-label={`${w.name}: tahrirlash`}>
                  <Pencil size={14} aria-hidden />
                </button>
                <button type="button" onClick={() => remove(w.id, w.name)} className="size-8 grid place-items-center rounded-lg hover:bg-panel-2 text-danger" title="O'chirish" aria-label={`${w.name}: o'chirish`}>
                  <Trash2 size={14} aria-hidden />
                </button>
              </div>
            )}
          </li>
        ))}
        {warehouses.length === 0 && <li className="py-6 text-center text-ink-soft text-sm">Hali ombor yo&apos;q - &quot;Yangi ombor&quot; tugmasini bosing</li>}
      </ul>

      <WarehouseFormModal open={modal !== null} onClose={() => setModal(null)} warehouse={modal?.warehouse} />
      {Dialog}
    </div>
  );
}
