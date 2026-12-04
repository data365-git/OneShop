"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import ArchiveButton from "@/components/finance/archive-button";
import { Plus, Pencil, Trash2, GripVertical, ChevronRight, Lock, CornerDownRight } from "lucide-react";
import { cn } from "@/lib/utils";
import Select from "@/components/select";
import { useDialog } from "@/components/use-dialog";
import { Overlay } from "./modals";
import PageHeader from "@/components/page-header";
import { Field, inputClass, postJson, COLOR_NAMES, COLOR_DOT, ColorDot } from "./ui";

export interface ManagedCategory {
  id: string;
  name: string;
  type: "income" | "expense";
  color: string | null;
  icon: string | null;
  isSystem: boolean;
  archived: boolean;
  usage: number;
  subcategories: { id: string; name: string; archived: boolean; usage: number }[];
}

const ICONS = ["💰", "🛒", "🏠", "⚡", "📢", "👥", "🚚", "🏭", "🧾", "💳", "📦", "🔧", "🍽️", "📱", "🎓", "💼"];

type Draft =
  | { mode: "category"; id?: string; name: string; type: "income" | "expense"; color: string; icon: string }
  | { mode: "sub"; id?: string; parentId: string; name: string };

// Kirim va chiqim kategoriyalari: ikki daraja, rang, emoji, sudrab
// tartiblash, arxiv. Ishlatilgan kategoriya - arxivlanadi yoki yozuvlari
// boshqa kategoriyaga ko'chirib o'chiriladi.
export default function CategoriesManager({ categories }: { categories: ManagedCategory[] }) {
  const router = useRouter();
  const { confirm, alert, Dialog } = useDialog();
  const [tab, setTab] = useState<"income" | "expense">("expense");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [dragged, setDragged] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [deleting, setDeleting] = useState<ManagedCategory | null>(null);
  const [reassignTo, setReassignTo] = useState("");

  const list = categories.filter((c) => c.type === tab && (showArchived || !c.archived));

  async function act(fn: () => Promise<unknown>) {
    try {
      await fn();
      router.refresh();
      return true;
    } catch (e) {
      alert(e instanceof Error ? e.message : "Xatolik");
      return false;
    }
  }

  async function save() {
    if (!draft) return;
    if (!draft.name.trim()) return setErr("Nomini kiriting");
    setSaving(true);
    setErr("");
    try {
      if (draft.mode === "category") {
        const body = { name: draft.name.trim(), color: draft.color || null, icon: draft.icon || null };
        if (draft.id) await postJson(`/api/moliya/kategoriyalar/${draft.id}`, body, "PATCH");
        else await postJson("/api/moliya/kategoriyalar", { ...body, type: draft.type });
      } else if (draft.id) {
        await postJson(`/api/moliya/kategoriyalar/sub/${draft.id}`, { name: draft.name.trim() }, "PATCH");
      } else {
        await postJson("/api/moliya/kategoriyalar", { name: draft.name.trim(), parentId: draft.parentId });
        setExpanded((s) => new Set(s).add(draft.parentId));
      }
      setDraft(null);
      router.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Xatolik");
    } finally {
      setSaving(false);
    }
  }

  async function drop(targetId: string) {
    if (!dragged || dragged === targetId) return;
    const ids = categories.filter((c) => c.type === tab).map((c) => c.id).filter((id) => id !== dragged);
    ids.splice(ids.indexOf(targetId), 0, dragged);
    await act(() => postJson("/api/moliya/kategoriyalar/order", { ids }));
  }

  async function removeCategory(c: ManagedCategory) {
    if (c.usage === 0) {
      if (!(await confirm(`"${c.name}" kategoriyasi o'chirilsinmi?`))) return;
      await act(() => postJson(`/api/moliya/kategoriyalar/${c.id}`, undefined, "DELETE"));
      return;
    }
    setReassignTo("");
    setDeleting(c);
  }

  const slot = "w-[30px] h-[30px] grid place-items-center rounded-lg";

  return (
    <div>
      {Dialog}
      <PageHeader
        title="Kategoriyalar"
        subtitle="Kirim va chiqim moddalari: asosiy va subkategoriyalar"
        actions={
          <button
            onClick={() => {
              setErr("");
              setDraft({ mode: "category", name: "", type: tab, color: "", icon: "" });
            }}
            className="btn-primary"
          >
            <Plus size={15} /> Kategoriya
          </button>
        }
      />
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-1">
          {(["expense", "income"] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={cn(
                "px-3 py-1.5 rounded-lg text-[13px] font-semibold transition-colors",
                tab === t ? "bg-[#0f172a] text-white dark:bg-slate-800 dark:text-[#0f172a]" : "text-slate-600 hover:text-ink hover:bg-slate-100"
              )}
            >
              {t === "income" ? "Kirim" : "Chiqim"} ({categories.filter((c) => c.type === t && !c.archived).length})
            </button>
          ))}
        </div>
        <label className="flex items-center gap-1.5 text-[13px] text-ink-soft cursor-pointer">
          <input type="checkbox" className="accent-primary" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Arxivdagilarni
          ko&apos;rsatish
        </label>
      </div>

      <section className="panel p-3">
      <p className="text-xs text-ink-soft mb-2 px-1">Tartibni o&apos;zgartirish uchun qatorni chapdagi belgidan ushlab sudrang.</p>
      <div className="space-y-1.5">
        {list.map((c) => {
          const open = expanded.has(c.id);
          return (
            <div
              key={c.id}
              draggable={!c.isSystem}
              onDragStart={() => setDragged(c.id)}
              onDragEnd={() => setDragged(null)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => drop(c.id)}
              className={cn("rounded-xl border border-border bg-panel", dragged === c.id && "opacity-50", c.archived && "opacity-60")}
            >
              <div className="flex items-center gap-2 px-3 py-2">
                <GripVertical size={15} className="text-ink-soft cursor-grab shrink-0" aria-hidden />
                <button
                  onClick={() => setExpanded((s) => {
                    const n = new Set(s);
                    if (n.has(c.id)) n.delete(c.id);
                    else n.add(c.id);
                    return n;
                  })}
                  aria-label={open ? "Yopish" : "Subkategoriyalarni ko'rsatish"}
                  className="p-0.5 rounded hover:bg-gray-100"
                >
                  <ChevronRight size={15} className={cn("transition-transform", open && "rotate-90")} />
                </button>
                <ColorDot color={c.color} className="w-2.5 h-2.5" />
                <span className="text-[13px] font-semibold flex-1 min-w-0 truncate">
                  {c.icon && `${c.icon} `}
                  {c.name}
                  {c.isSystem && (
                    <span className="ml-2 inline-flex items-center gap-0.5 text-[10px] font-bold uppercase text-ink-soft">
                      <Lock size={10} /> tizim
                    </span>
                  )}
                  {c.archived && <span className="ml-2 text-[10px] font-bold uppercase text-ink-soft">arxiv</span>}
                </span>
                <span className="text-xs text-ink-soft whitespace-nowrap">
                  {c.subcategories.length > 0 && `${c.subcategories.length} sub · `}
                  {c.usage} ta yozuv
                </span>
                <div className="flex items-center gap-0.5 shrink-0">
                  {c.isSystem ? (
                    <span className={slot} />
                  ) : (
                    <button
                      onClick={() => {
                        setErr("");
                        setDraft({ mode: "sub", parentId: c.id, name: "" });
                      }}
                      title="Subkategoriya qo'shish"
                      aria-label={`Subkategoriya qo'shish: ${c.name}`}
                      className={cn(slot, "hover:bg-slate-100 text-ink-soft hover:text-ink")}
                    >
                      <Plus size={14} />
                    </button>
                  )}
                  <button
                    onClick={() => {
                      setErr("");
                      setDraft({ mode: "category", id: c.id, name: c.name, type: c.type, color: c.color ?? "", icon: c.icon ?? "" });
                    }}
                    title="Tahrirlash"
                    aria-label={`Tahrirlash: ${c.name}`}
                    className={cn(slot, "hover:bg-slate-100 text-ink-soft hover:text-ink")}
                  >
                    <Pencil size={14} />
                  </button>
                  {c.isSystem ? (
                    <>
                      <span className={slot} />
                      <span className={slot} />
                    </>
                  ) : (
                    <>
                      <ArchiveButton
                        archived={c.archived}
                        name={c.name}
                        onClick={() => act(() => postJson(`/api/moliya/kategoriyalar/${c.id}`, { archived: !c.archived }, "PATCH"))}
                      />
                      <button
                        onClick={() => removeCategory(c)}
                        title="O'chirish"
                        aria-label={`O'chirish: ${c.name}`}
                        className={cn(slot, "hover:bg-rose-50 text-ink-soft hover:text-danger")}
                      >
                        <Trash2 size={14} />
                      </button>
                    </>
                  )}
                </div>
              </div>
              {open && (
                <div className="border-t border-border/60 px-3 py-1.5">
                  {c.subcategories.filter((s) => showArchived || !s.archived).length === 0 && (
                    <p className="text-xs text-ink-soft py-1.5 pl-8">Subkategoriya yo&apos;q</p>
                  )}
                  {c.subcategories
                    .filter((s) => showArchived || !s.archived)
                    .map((s) => (
                      <div key={s.id} className={cn("flex items-center gap-2 py-1.5 pl-8", s.archived && "opacity-60")}>
                        <CornerDownRight size={13} className="text-ink-soft" />
                        <span className="flex-1 text-[13px]">{s.name}</span>
                        <span className="text-xs text-ink-soft">{s.usage} ta</span>
                        <button
                          onClick={() => {
                            setErr("");
                            setDraft({ mode: "sub", id: s.id, parentId: c.id, name: s.name });
                          }}
                          aria-label={`Tahrirlash: ${s.name}`}
                          className="p-1 rounded hover:bg-gray-100 text-ink-soft"
                        >
                          <Pencil size={13} />
                        </button>
                        <ArchiveButton
                          compact
                          archived={s.archived}
                          name={s.name}
                          onClick={() => act(() => postJson(`/api/moliya/kategoriyalar/sub/${s.id}`, { archived: !s.archived }, "PATCH"))}
                        />
                        <button
                          onClick={async () => {
                            if (!(await confirm(`"${s.name}" o'chirilsinmi? Uning ${s.usage} ta yozuvi "${c.name}" da qoladi.`))) return;
                            await act(() => postJson(`/api/moliya/kategoriyalar/sub/${s.id}`, undefined, "DELETE"));
                          }}
                          aria-label={`O'chirish: ${s.name}`}
                          className="p-1 rounded hover:bg-danger/5 text-danger"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))}
                </div>
              )}
            </div>
          );
        })}
        {list.length === 0 && <p className="text-[13px] text-ink-soft py-6 text-center">Kategoriya yo&apos;q</p>}
      </div>
      </section>

      {draft && (
        <Overlay
          title={draft.mode === "sub" ? (draft.id ? "Subkategoriyani tahrirlash" : "Yangi subkategoriya") : draft.id ? "Kategoriyani tahrirlash" : "Yangi kategoriya"}
          onClose={() => setDraft(null)}
          size="max-w-md"
          footer={
            <div className="flex justify-end gap-2">
              <button onClick={() => setDraft(null)} className="px-4 py-2 rounded-xl border border-border text-sm font-semibold">
                Bekor qilish
              </button>
              <button onClick={save} disabled={saving} className="btn-primary">
                {saving ? "Saqlanmoqda..." : "Saqlash"}
              </button>
            </div>
          }
        >
          <div className="space-y-3">
            <Field label="Nomi">
              <input autoFocus value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className={inputClass} />
            </Field>
            {draft.mode === "category" && (
              <>
                {!draft.id && (
                  <Field label="Turi">
                    <Select
                      value={draft.type}
                      onChange={(v) => setDraft({ ...draft, type: v as "income" | "expense" })}
                      options={[
                        { value: "expense", label: "Chiqim" },
                        { value: "income", label: "Kirim" },
                      ]}
                    />
                  </Field>
                )}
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
                <Field label="Belgi (emoji)">
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      onClick={() => setDraft({ ...draft, icon: "" })}
                      className={cn("px-2 h-8 rounded-lg border text-xs", !draft.icon ? "border-primary text-primary" : "border-border text-ink-soft")}
                    >
                      Yo&apos;q
                    </button>
                    {ICONS.map((i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => setDraft({ ...draft, icon: i })}
                        className={cn("w-8 h-8 rounded-lg border text-base", draft.icon === i ? "border-primary bg-primary/10" : "border-border")}
                      >
                        {i}
                      </button>
                    ))}
                  </div>
                </Field>
              </>
            )}
            {err && <p className="text-sm text-danger">{err}</p>}
          </div>
        </Overlay>
      )}

      {deleting && (
        <Overlay
          title={`"${deleting.name}" ni o'chirish`}
          onClose={() => setDeleting(null)}
          size="max-w-md"
          footer={
            <div className="flex flex-wrap justify-end gap-2">
              <button
                onClick={async () => {
                  if (await act(() => postJson(`/api/moliya/kategoriyalar/${deleting.id}`, { archived: true }, "PATCH"))) setDeleting(null);
                }}
                className="px-4 py-2 rounded-xl border border-border text-sm font-semibold"
              >
                Faqat arxivlash
              </button>
              <button
                disabled={!reassignTo}
                onClick={async () => {
                  if (await act(() => postJson(`/api/moliya/kategoriyalar/${deleting.id}?reassignTo=${reassignTo}`, undefined, "DELETE"))) setDeleting(null);
                }}
                className="px-4 py-2 rounded-xl bg-danger text-white text-sm font-semibold disabled:opacity-40"
              >
                Ko&apos;chirib o&apos;chirish
              </button>
            </div>
          }
        >
          <div className="space-y-3 text-sm">
            <p>
              Bu kategoriyada <b>{deleting.usage}</b> ta yozuv bor. Arxivlang (tarixda qoladi) yoki yozuvlarini shu turdagi boshqa
              kategoriyaga ko&apos;chirib o&apos;chiring.
            </p>
            <Field label="Qaysi kategoriyaga">
              <Select
                value={reassignTo}
                onChange={setReassignTo}
                placeholder="Kategoriyani tanlang"
                options={categories
                  .filter((x) => x.type === deleting.type && x.id !== deleting.id && !x.archived)
                  .map((x) => ({ value: x.id, label: x.name }))}
              />
            </Field>
          </div>
        </Overlay>
      )}
    </div>
  );
}
