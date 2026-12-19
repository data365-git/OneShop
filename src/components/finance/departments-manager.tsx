"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import ArchiveButton from "@/components/finance/archive-button";
import { Plus, Pencil, Trash2, ArrowDownAZ, ArrowUpAZ, Search, Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { useDialog } from "@/components/use-dialog";
import { toast } from "@/components/toast";
import { Overlay } from "./modals";
import { Field, inputClass, postJson, COLOR_NAMES, COLOR_DOT, COLOR_LABEL, ColorDot } from "./ui";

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
export default function DepartmentsManager({ departments, canWrite }: { departments: ManagedDepartment[]; canWrite: boolean }) {
  const router = useRouter();
  const { confirm, Dialog } = useDialog();
  const saveRef = useRef(false);
  const [draft, setDraft] = useState<{ id?: string; name: string; description: string; color: string } | null>(null);
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<"order" | "az" | "za" | "usage">("order");
  const [showArchived, setShowArchived] = useState(true);

  const list = departments
    .filter((d) => (showArchived || d.isActive) && (!q.trim() || `${d.name} ${d.description ?? ""}`.toLowerCase().includes(q.trim().toLowerCase())))
    .sort((a, b) =>
      sort === "az" ? a.name.localeCompare(b.name) : sort === "za" ? b.name.localeCompare(a.name) : sort === "usage" ? b.usage - a.usage : 0
    );

  async function act(fn: () => Promise<unknown>, done?: string) {
    try {
      await fn();
      if (done) toast.success(done);
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Xatolik");
    }
  }

  async function save() {
    if (!draft || saveRef.current) return;
    if (!draft.name.trim()) return setErr("Nomini kiriting");
    saveRef.current = true;
    setSaving(true);
    setErr("");
    try {
      const body = { name: draft.name.trim(), description: draft.description.trim() || null, color: draft.color || null };
      if (draft.id) await postJson(`/api/moliya/bolimlar/${draft.id}`, body, "PATCH");
      else await postJson("/api/moliya/bolimlar", body);
      toast.success(draft.id ? `"${body.name}" bo'limi saqlandi` : `"${body.name}" bo'limi qo'shildi`);
      setDraft(null);
      router.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Xatolik");
    } finally {
      saveRef.current = false;
      setSaving(false);
    }
  }

  return (
    <div>
      {Dialog}
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-bold text-[15px]">Bo&apos;limlar ro&apos;yxati</h3>
        {canWrite ? (
          <button
            type="button"
            onClick={() => {
              setErr("");
              setDraft({ name: "", description: "", color: "" });
            }}
            className="btn-soft h-8 px-3 text-xs"
          >
            <Plus size={14} aria-hidden /> Yangi bo&apos;lim
          </button>
        ) : (
          <span className="chip bg-slate-100 text-slate-700">Faqat ko&apos;rish</span>
        )}
      </div>
      {departments.length > 1 && (
        <div className="flex flex-wrap items-center gap-2 mb-3">
          <label className="relative flex-1 min-w-[140px]">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-soft" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Bo'lim qidirish..." aria-label="Bo'lim qidirish" className={cn(inputClass, "pl-8 py-1.5")} />
          </label>
          <button type="button" onClick={() => setSort((s) => (s === "az" ? "za" : "az"))} title="Nom bo'yicha tartiblash" aria-label="Nom bo'yicha tartiblash" className={cn("w-9 h-9 grid place-items-center rounded-xl border border-border hover:bg-panel-2", (sort === "az" || sort === "za") && "text-primary border-primary/40")}>
            {sort === "za" ? <ArrowUpAZ size={15} aria-hidden /> : <ArrowDownAZ size={15} aria-hidden />}
          </button>
          <button type="button" onClick={() => setSort((s) => (s === "usage" ? "order" : "usage"))} className={cn("px-3 py-2 rounded-xl border border-border text-xs font-semibold hover:bg-panel-2", sort === "usage" && "text-primary border-primary/40")}>
            Ko&apos;p ishlatilgan
          </button>
          <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-soft">
            <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Arxiv bilan
          </label>
        </div>
      )}
      {departments.length > 0 && list.length === 0 && (
        <p className="text-[13px] text-ink-soft py-4">Filtr bo&apos;yicha hech narsa topilmadi</p>
      )}
      {departments.length === 0 && (
        <p className="text-[13px] text-ink-soft py-4">
          Hali bo&apos;lim yo&apos;q. Masalan: Ishlab chiqarish, Savdo, Logistika, Ma&apos;muriyat.
        </p>
      )}
      <div className="space-y-1.5">
        {list.map((d) => (
          <div key={d.id} className={cn("flex items-center gap-2 rounded-xl border border-border px-3 py-2 hover:bg-panel-2", !d.isActive && "opacity-60")}>
            <ColorDot color={d.color} className="w-2.5 h-2.5" />
            <div className="flex-1 min-w-0">
              <p className="text-[13px] font-semibold truncate">
                {d.name}
                {!d.isActive && <span className="ml-2 text-[10px] font-bold uppercase text-ink-soft">arxiv</span>}
              </p>
              {d.description && <p className="text-xs text-ink-soft truncate">{d.description}</p>}
            </div>
            <Link href={`/moliya/tranzaksiyalar?department=${encodeURIComponent(d.name)}`} className="text-xs text-ink-soft whitespace-nowrap hover:text-primary hover:underline" title="Shu bo'limdagi operatsiyalar">
              {d.usage} ta
            </Link>
            {canWrite && (<>
            <button
              type="button"
              onClick={() => {
                setErr("");
                setDraft({ id: d.id, name: d.name, description: d.description ?? "", color: d.color ?? "" });
              }}
              title="Tahrirlash"
              aria-label={`Tahrirlash: ${d.name}`}
              className="w-8 h-8 grid place-items-center rounded-lg hover:bg-panel-2 text-ink-soft"
            >
              <Pencil size={14} aria-hidden />
            </button>
            <ArchiveButton
              archived={!d.isActive}
              name={d.name}
              onClick={() => act(() => postJson(`/api/moliya/bolimlar/${d.id}`, { isActive: !d.isActive }, "PATCH"), d.isActive ? `"${d.name}" arxivlandi` : `"${d.name}" arxivdan qaytarildi`)}
            />
            <button
              type="button"
              disabled={d.usage > 0}
              onClick={async () => {
                if (!(await confirm(`"${d.name}" bo'limi o'chirilsinmi?`, { title: "Bo'limni o'chirish", confirmLabel: "O'chirish" }))) return;
                await act(() => postJson(`/api/moliya/bolimlar/${d.id}`, undefined, "DELETE"), `"${d.name}" bo'limi o'chirildi`);
              }}
              title={d.usage > 0 ? `${d.usage} ta operatsiya bor - faqat arxivlash mumkin` : "O'chirish"}
              aria-label={`O'chirish: ${d.name}`}
              className="w-8 h-8 grid place-items-center rounded-lg hover:bg-danger/5 text-ink-soft hover:text-danger disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-ink-soft"
            >
              <Trash2 size={14} aria-hidden />
            </button>
            </>)}
          </div>
        ))}
      </div>

      {draft && (
        <Overlay
          title={draft.id ? "Bo'limni tahrirlash" : "Yangi bo'lim"}
          onClose={() => setDraft(null)}
          size="max-w-md"
          busy={saving}
          onSubmit={save}
          error={err}
          footer={
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDraft(null)} disabled={saving} className="btn-soft">
                Bekor qilish
              </button>
              <button type="submit" aria-busy={saving} disabled={saving} className="btn-primary">
                Saqlash
              </button>
            </div>
          }
        >
          <div className="space-y-3">
            <Field label="Nomi" required hint={draft.id ? "Nom o'zgarsa, shu bo'limdagi operatsiyalar ham yangi nomga o'tadi" : undefined}>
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
                    aria-label={COLOR_LABEL[c] ?? c}
                    title={COLOR_LABEL[c] ?? c}
                    aria-pressed={draft.color === c}
                    onClick={() => setDraft({ ...draft, color: draft.color === c ? "" : c })}
                    className={cn("w-8 h-8 rounded-lg grid place-items-center text-white", COLOR_DOT[c], draft.color === c && "ring-2 ring-offset-2 ring-primary")}
                  >
                    {draft.color === c && <Check size={14} aria-hidden />}
                  </button>
                ))}
              </div>
            </Field>
          </div>
        </Overlay>
      )}
    </div>
  );
}
