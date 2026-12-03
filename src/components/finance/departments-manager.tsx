"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Pencil, Archive, ArchiveRestore, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { useDialog } from "@/components/use-dialog";
import { Overlay } from "./modals";
import { Field, inputClass, postJson, COLOR_NAMES, COLOR_DOT, ColorDot } from "./ui";

export interface ManagedDepartment {
  id: string;
  name: string;
  description: string | null;
  color: string | null;
  isActive: boolean;
  usage: number;
}

// Moliya bo'limlari (xarajat/daromad markazlari): nom o'zgarsa operatsiyalar
// ham yangilanadi; ishlatilgani faqat arxivlanadi
export default function DepartmentsManager({ departments }: { departments: ManagedDepartment[] }) {
  const router = useRouter();
  const { confirm, alert, Dialog } = useDialog();
  const [draft, setDraft] = useState<{ id?: string; name: string; description: string; color: string } | null>(null);
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);

  async function act(fn: () => Promise<unknown>) {
    try {
      await fn();
      router.refresh();
    } catch (e) {
      alert(e instanceof Error ? e.message : "Xatolik");
    }
  }

  async function save() {
    if (!draft) return;
    if (!draft.name.trim()) return setErr("Nomini kiriting");
    setSaving(true);
    setErr("");
    try {
      const body = { name: draft.name.trim(), description: draft.description.trim() || null, color: draft.color || null };
      if (draft.id) await postJson(`/api/moliya/bolimlar/${draft.id}`, body, "PATCH");
      else await postJson("/api/moliya/bolimlar", body);
      setDraft(null);
      router.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Xatolik");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      {Dialog}
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-bold">Bo&apos;limlar ro&apos;yxati</h3>
        <button
          onClick={() => {
            setErr("");
            setDraft({ name: "", description: "", color: "" });
          }}
          className="inline-flex items-center gap-1.5 h-9 px-3.5 text-sm font-semibold rounded-xl bg-primary text-white hover:bg-primary-dark"
        >
          <Plus size={15} /> Bo&apos;lim
        </button>
      </div>
      {departments.length === 0 && (
        <p className="text-sm text-ink-soft py-4">
          Hali bo&apos;lim yo&apos;q. Masalan: Ishlab chiqarish, Savdo, Logistika, Ma&apos;muriyat.
        </p>
      )}
      <div className="space-y-1.5">
        {departments.map((d) => (
          <div key={d.id} className={cn("flex items-center gap-2 rounded-xl border border-border px-3 py-2.5", !d.isActive && "opacity-60")}>
            <ColorDot color={d.color} className="w-2.5 h-2.5" />
            <div className="flex-1 min-w-0">
              <p className="font-semibold truncate">
                {d.name}
                {!d.isActive && <span className="ml-2 text-[10px] font-bold uppercase text-ink-soft">arxiv</span>}
              </p>
              {d.description && <p className="text-xs text-ink-soft truncate">{d.description}</p>}
            </div>
            <span className="text-xs text-ink-soft">{d.usage} ta</span>
            <button
              onClick={() => {
                setErr("");
                setDraft({ id: d.id, name: d.name, description: d.description ?? "", color: d.color ?? "" });
              }}
              aria-label={`Tahrirlash: ${d.name}`}
              className="p-1.5 rounded-lg hover:bg-gray-100 text-ink-soft"
            >
              <Pencil size={14} />
            </button>
            <button
              onClick={() => act(() => postJson(`/api/moliya/bolimlar/${d.id}`, { isActive: !d.isActive }, "PATCH"))}
              aria-label={`${d.isActive ? "Arxivlash" : "Arxivdan qaytarish"}: ${d.name}`}
              className="p-1.5 rounded-lg hover:bg-gray-100 text-ink-soft"
            >
              {d.isActive ? <Archive size={14} /> : <ArchiveRestore size={14} />}
            </button>
            <button
              onClick={async () => {
                if (d.usage > 0) {
                  alert(`"${d.name}" bo'limida ${d.usage} ta operatsiya bor - uni faqat arxivlash mumkin.`);
                  return;
                }
                if (!(await confirm(`"${d.name}" bo'limi o'chirilsinmi?`))) return;
                await act(() => postJson(`/api/moliya/bolimlar/${d.id}`, undefined, "DELETE"));
              }}
              aria-label={`O'chirish: ${d.name}`}
              className="p-1.5 rounded-lg hover:bg-danger/5 text-danger"
            >
              <Trash2 size={14} />
            </button>
          </div>
        ))}
      </div>

      {draft && (
        <Overlay
          title={draft.id ? "Bo'limni tahrirlash" : "Yangi bo'lim"}
          onClose={() => setDraft(null)}
          size="max-w-md"
          footer={
            <div className="flex justify-end gap-2">
              <button onClick={() => setDraft(null)} className="px-4 py-2 rounded-xl border border-border text-sm font-semibold">
                Bekor qilish
              </button>
              <button onClick={save} disabled={saving} className="px-5 py-2 rounded-xl bg-primary text-white text-sm font-semibold disabled:opacity-50">
                {saving ? "Saqlanmoqda..." : "Saqlash"}
              </button>
            </div>
          }
        >
          <div className="space-y-3">
            <Field label="Nomi" hint={draft.id ? "Nom o'zgarsa, shu bo'limdagi operatsiyalar ham yangi nomga o'tadi" : undefined}>
              <input autoFocus value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className={inputClass} />
            </Field>
            <Field label="Izoh">
              <input value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} className={inputClass} />
            </Field>
            <Field label="Rang">
              <div className="flex flex-wrap gap-1.5">
                {COLOR_NAMES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={c}
                    onClick={() => setDraft({ ...draft, color: draft.color === c ? "" : c })}
                    className={cn("w-7 h-7 rounded-lg", COLOR_DOT[c], draft.color === c && "ring-2 ring-offset-2 ring-primary")}
                  />
                ))}
              </div>
            </Field>
            {err && <p className="text-sm text-danger">{err}</p>}
          </div>
        </Overlay>
      )}
    </div>
  );
}
