"use client";
import type { ReactNode } from "react";
import { RequiredMark } from "@/components/field";

import { useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Pencil, Trash2, ArrowUp, ArrowDown, Search } from "lucide-react";
import { useDialog } from "@/components/use-dialog";
import { toast } from "@/components/toast";
import Modal from "@/components/modal";
import Select from "@/components/select";

interface CatRow {
  id: string;
  name: string;
  sortOrder: number;
  parentId?: string | null;
  /** Kategoriyadagi mahsulotlar soni */
  productCount?: number;
}

interface Draft {
  id?: string;
  name: string;
  sortOrder: number;
  parentId: string;
}

export default function CategoriesManager({
  categories: serverCategories,
  header,
  extra,
  canWrite = true,
}: {
  categories: CatRow[];
  header?: ReactNode;
  extra?: ReactNode;
  canWrite?: boolean;
}) {
  const router = useRouter();
  // Tartib o'zgarganda ro'yxat darhol yangilanadi (optimistik); server javobi kelgach props almashadi
  // (`base` - qaysi server ro'yxatiga nisbatan; server yangilangach optimistik ro'yxat o'z-o'zidan e'tiborsiz qoladi)
  const [optimistic, setOptimistic] = useState<{ base: CatRow[]; list: CatRow[] } | null>(null);
  const categories = optimistic && optimistic.base === serverCategories ? optimistic.list : serverCategories;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [q, setQ] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const { confirm, Dialog } = useDialog();
  const uid = useId();
  const savingRef = useRef(false);
  const [initialDraft, setInitialDraft] = useState("");

  const byId = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return [...categories]
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "uz"))
      .filter((c) => !t || c.name.toLowerCase().includes(t));
  }, [categories, q]);

  function openDraft(d: Draft | null) {
    setInitialDraft(JSON.stringify(d));
    setErr(null);
    setDraft(d);
  }

  async function call(url: string, method: string, body?: unknown) {
    try {
      const res = await fetch(url, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      return (await res.json()) as { ok: boolean; error?: { message?: string } };
    } catch {
      return { ok: false, error: { message: "Tarmoq xatosi - qaytadan urinib ko'ring" } };
    }
  }

  async function save() {
    if (!draft || savingRef.current) return;
    if (!draft.name.trim()) return setErr("Kategoriya nomini kiriting");
    savingRef.current = true;
    setSaving(true);
    setErr(null);
    const payload = { name: draft.name.trim(), sortOrder: draft.sortOrder, parentId: draft.parentId || null };
    const data = draft.id ? await call(`/api/product-categories/${draft.id}`, "PATCH", payload) : await call("/api/product-categories", "POST", payload);
    savingRef.current = false;
    setSaving(false);
    if (!data.ok) return setErr(data.error?.message ?? "Saqlab bo'lmadi");
    toast.success(draft.id ? `"${draft.name.trim()}" saqlandi` : `"${draft.name.trim()}" kategoriyasi qo'shildi`);
    setDraft(null);
    router.refresh();
  }

  async function remove(c: CatRow) {
    const ok = await confirm(
      `"${c.name}" kategoriyasi o'chiriladi.${c.productCount ? ` Unda ${c.productCount} ta mahsulot bor - avval ularni boshqa kategoriyaga ko'chiring, aks holda o'chmaydi.` : ""}`,
      { title: "Kategoriyani o'chirish", confirmLabel: "O'chirish" }
    );
    if (!ok) return;
    setBusyId(c.id);
    const d = await call(`/api/product-categories/${c.id}`, "DELETE");
    setBusyId(null);
    if (!d.ok) return toast.error(d.error?.message ?? "O'chirib bo'lmadi");
    toast.success(`"${c.name}" o'chirildi`);
    router.refresh();
  }

  // Tartibni bitta qadamga siljitish: ro'yxat darhol o'zgaradi, server esa bitta so'rov bilan saqlaydi
  async function move(c: CatRow, dir: -1 | 1) {
    const sorted = [...categories].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "uz"));
    const i = sorted.findIndex((x) => x.id === c.id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= sorted.length) return;
    [sorted[i], sorted[j]] = [sorted[j]!, sorted[i]!];
    setOptimistic({ base: serverCategories, list: sorted.map((x, k) => ({ ...x, sortOrder: k })) });
    setBusyId(c.id);
    const d = await call("/api/product-categories/reorder", "POST", { orderedIds: sorted.map((x) => x.id) });
    setBusyId(null);
    if (!d.ok) {
      setOptimistic(null);
      toast.error(d.error?.message ?? "Tartibni o'zgartirib bo'lmadi");
      return;
    }
    router.refresh();
  }

  return (
    <div>
      <header className="flex items-center gap-2 mb-4 flex-wrap">
        {header}
        <div className="ml-auto flex items-center gap-2">
          {extra}
          {canWrite && (
            <button type="button" onClick={() => openDraft({ name: "", sortOrder: categories.length, parentId: "" })} className="btn-soft h-8 px-3 text-xs">
              <Plus size={14} aria-hidden /> Yangi kategoriya
            </button>
          )}
        </div>
      </header>

      {categories.length > 6 && (
        <div className="relative mb-2">
          <Search size={14} aria-hidden className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-soft" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Kategoriya qidirish…"
            aria-label="Kategoriya qidirish"
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-border bg-panel text-[13px]"
          />
        </div>
      )}

      <ul className="divide-y divide-border">
        {shown.map((c) => {
          const idx = categories.findIndex((x) => x.id === c.id);
          return (
            <li key={c.id} className="py-2 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold text-sm">
                  {c.parentId && byId.get(c.parentId) ? <span className="text-ink-soft font-normal">{byId.get(c.parentId)!.name} / </span> : null}
                  {c.name}
                  {c.productCount !== undefined && (
                    <span className="chip bg-slate-100 text-slate-700 border border-slate-200 ml-2">{c.productCount} ta mahsulot</span>
                  )}
                </p>
                <p className="text-xs text-ink-soft">Tartib: {c.sortOrder}</p>
              </div>
              {canWrite && (
                <div className="flex items-center shrink-0">
                  <button type="button" disabled={busyId === c.id || idx <= 0 || !!q} onClick={() => move(c, -1)} className="size-8 grid place-items-center rounded-lg hover:bg-panel-2 text-ink-soft disabled:opacity-30" title="Yuqoriga" aria-label={`${c.name}: yuqoriga`}>
                    <ArrowUp size={14} aria-hidden />
                  </button>
                  <button type="button" disabled={busyId === c.id || idx >= categories.length - 1 || !!q} onClick={() => move(c, 1)} className="size-8 grid place-items-center rounded-lg hover:bg-panel-2 text-ink-soft disabled:opacity-30" title="Pastga" aria-label={`${c.name}: pastga`}>
                    <ArrowDown size={14} aria-hidden />
                  </button>
                  <button
                    type="button"
                    onClick={() => openDraft({ id: c.id, name: c.name, sortOrder: c.sortOrder, parentId: c.parentId ?? "" })}
                    className="size-8 grid place-items-center rounded-lg hover:bg-panel-2 text-primary"
                    title="Tahrirlash"
                    aria-label={`${c.name}: tahrirlash`}
                  >
                    <Pencil size={14} aria-hidden />
                  </button>
                  <button type="button" disabled={busyId === c.id} aria-busy={busyId === c.id} onClick={() => remove(c)} className="size-8 grid place-items-center rounded-lg hover:bg-panel-2 text-danger disabled:opacity-50 ml-1" title="O'chirish" aria-label={`${c.name}: o'chirish`}>
                    <Trash2 size={14} aria-hidden />
                  </button>
                </div>
              )}
            </li>
          );
        })}
        {shown.length === 0 && (
          <li className="py-6 text-center text-ink-soft text-sm">{q ? "Hech narsa topilmadi" : "Hali kategoriya yo'q - \"Yangi kategoriya\" tugmasini bosing"}</li>
        )}
      </ul>

      <Modal
        open={draft !== null}
        onClose={() => setDraft(null)}
        size="sm"
        title={draft?.id ? "Kategoriyani tahrirlash" : "Yangi kategoriya"}
        onSubmit={save}
        busy={saving}
        dirty={!!draft && JSON.stringify(draft) !== initialDraft}
        footer={
          <>
            {err && (
              <p role="alert" className="mr-auto self-center text-sm text-danger">
                {err}
              </p>
            )}
            <button type="button" onClick={() => setDraft(null)} disabled={saving} className="btn-soft">
              Bekor qilish
            </button>
            <button type="submit" disabled={saving} aria-busy={saving} className="btn-primary">
              Saqlash
            </button>
          </>
        }
      >
        {draft && (
          <div className="space-y-3">
            <div>
              <label htmlFor={`${uid}-name`} className="block text-xs text-ink-soft mb-1">
                Nomi<RequiredMark />
              </label>
              <input
                id={`${uid}-name`}
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                placeholder="Masalan: Generatorlar"
                className="w-full px-3 py-2 rounded-xl border border-border bg-panel"
                autoFocus
                autoComplete="off"
              />
            </div>
            <div>
              <label htmlFor={`${uid}-parent`} className="block text-xs text-ink-soft mb-1">Ota kategoriya (ixtiyoriy)</label>
              <Select
                id={`${uid}-parent`}
                value={draft.parentId}
                onChange={(v) => setDraft({ ...draft, parentId: v })}
                options={[
                  { value: "", label: "Yo'q (asosiy kategoriya)" },
                  ...categories.filter((c) => c.id !== draft.id).map((c) => ({ value: c.id, label: c.name })),
                ]}
              />
            </div>
            <div>
              <label htmlFor={`${uid}-order`} className="block text-xs text-ink-soft mb-1">Tartib raqami</label>
              <input
                id={`${uid}-order`}
                type="number"
                inputMode="numeric"
                onFocus={(e) => e.currentTarget.select()}
                value={draft.sortOrder}
                onChange={(e) => setDraft({ ...draft, sortOrder: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-border bg-panel"
              />
            </div>
          </div>
        )}
      </Modal>
      {Dialog}
    </div>
  );
}
