"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import ArchiveButton from "@/components/finance/archive-button";
import { Plus, Pencil, Trash2, GripVertical, ChevronRight, Lock, CornerDownRight, Search, ArrowUp, ArrowDown, Check, FolderDown } from "lucide-react";
import { cn } from "@/lib/utils";
import Select from "@/components/select";
import { useDialog } from "@/components/use-dialog";
import { toast } from "@/components/toast";
import { Overlay } from "./modals";
import PageHeader from "@/components/page-header";
import { Field, inputClass, postJson, COLOR_NAMES, COLOR_DOT, COLOR_LABEL, ColorDot } from "./ui";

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
export default function CategoriesManager({ categories, canWrite }: { categories: ManagedCategory[]; canWrite: boolean }) {
  const router = useRouter();
  const { confirm, Dialog } = useDialog();
  const [tab, setTab] = useState<"income" | "expense">("expense");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [dragged, setDragged] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [deleting, setDeleting] = useState<ManagedCategory | null>(null);
  const [reassignTo, setReassignTo] = useState("");
  const [deleteBusy, setDeleteBusy] = useState(false);
  const saveRef = useRef(false);

  const [q, setQ] = useState("");
  const [sort, setSort] = useState<"order" | "az" | "za" | "usage">("order");
  const ql = q.trim().toLowerCase();

  const list = categories
    .filter(
      (c) =>
        c.type === tab &&
        (showArchived || !c.archived) &&
        (!ql || c.name.toLowerCase().includes(ql) || c.subcategories.some((s) => s.name.toLowerCase().includes(ql)))
    )
    .sort((a, b) =>
      sort === "az" ? a.name.localeCompare(b.name) : sort === "za" ? b.name.localeCompare(a.name) : sort === "usage" ? b.usage - a.usage : 0
    );
  const canDrag = canWrite && sort === "order" && !ql;

  async function act(fn: () => Promise<unknown>, done?: string) {
    try {
      await fn();
      if (done) toast.success(done);
      router.refresh();
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Xatolik");
      return false;
    }
  }

  async function save() {
    if (!draft || saveRef.current) return;
    if (!draft.name.trim()) return setErr("Nomini kiriting");
    saveRef.current = true;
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
      toast.success(draft.id ? `"${draft.name.trim()}" saqlandi` : `"${draft.name.trim()}" qo'shildi`);
      setDraft(null);
      router.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Xatolik");
    } finally {
      saveRef.current = false;
      setSaving(false);
    }
  }

  async function drop(targetId: string) {
    if (!dragged || dragged === targetId) return;
    const ids = categories.filter((c) => c.type === tab).map((c) => c.id).filter((id) => id !== dragged);
    ids.splice(ids.indexOf(targetId), 0, dragged);
    await act(() => postJson("/api/moliya/kategoriyalar/order", { ids }));
  }

  async function moveCat(c: ManagedCategory, dir: -1 | 1) {
    const ids = categories.filter((x) => x.type === tab).map((x) => x.id);
    const i = ids.indexOf(c.id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    await act(() => postJson("/api/moliya/kategoriyalar/order", { ids }));
  }

  async function removeCategory(c: ManagedCategory) {
    if (c.usage === 0) {
      if (!(await confirm(`"${c.name}" kategoriyasi o'chirilsinmi? Operatsiyasi yo'q, lekin byudjet yoki rejada ishlatilgan bo'lsa o'chmaydi.`, { title: "Kategoriyani o'chirish", confirmLabel: "O'chirish" }))) return;
      await act(() => postJson(`/api/moliya/kategoriyalar/${c.id}`, undefined, "DELETE"), `"${c.name}" o'chirildi`);
      return;
    }
    setReassignTo("");
    setDeleting(c);
  }

  const slot = "w-8 h-8 grid place-items-center rounded-lg";

  return (
    <div>
      {Dialog}
      <PageHeader
        title="Kategoriyalar"
        subtitle="Kirim va chiqim moddalari: asosiy va subkategoriyalar"
        actions={
          canWrite ? (
            <button
              type="button"
              onClick={() => {
                setErr("");
                setDraft({ mode: "category", name: "", type: tab, color: "", icon: "" });
              }}
              className="btn-primary"
            >
              <Plus size={15} aria-hidden /> Yangi kategoriya
            </button>
          ) : (
            <span className="chip bg-slate-100 text-slate-700">Faqat ko&apos;rish</span>
          )
        }
      />
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-1">
          {(["expense", "income"] as const).map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={tab === t}
              onClick={() => setTab(t)}
              className={cn(
                "px-3 py-1.5 rounded-lg text-[13px] font-semibold transition-colors",
                tab === t ? "bg-ink text-panel" : "text-ink-soft hover:text-ink hover:bg-panel-2"
              )}
            >
              {t === "income" ? "Kirim" : "Chiqim"} ({categories.filter((c) => c.type === t && !c.archived).length})
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative">
            <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-soft" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Kategoriya qidirish..." aria-label="Kategoriya qidirish" className={cn(inputClass, "pl-8 py-1.5 w-52")} />
          </label>
          <div className="w-44">
            <Select
              value={sort}
              onChange={(v) => setSort(v as typeof sort)}
              options={[
                { value: "order", label: "Qo'lda tartib" },
                { value: "az", label: "Nom: A-Z" },
                { value: "za", label: "Nom: Z-A" },
                { value: "usage", label: "Ko'p ishlatilgan" },
              ]}
            />
          </div>
          <label className="flex items-center gap-1.5 text-[13px] text-ink-soft cursor-pointer">
            <input type="checkbox" className="accent-primary" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Arxivdagilarni
            ko&apos;rsatish
          </label>
        </div>
      </div>

      <section className="panel p-3">
      {canDrag && <p className="text-xs text-ink-soft mb-2 px-1">Tartibni o&apos;zgartirish uchun qatorni chapdagi belgidan ushlab sudrang.</p>}
      <div className="space-y-1.5">
        {list.map((c) => {
          const open = expanded.has(c.id);
          return (
            <div
              key={c.id}
              draggable={canDrag && !c.isSystem}
              onDragStart={() => setDragged(c.id)}
              onDragEnd={() => setDragged(null)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => drop(c.id)}
              className={cn("rounded-xl border border-border bg-panel", dragged === c.id && "opacity-50", c.archived && "opacity-60")}
            >
              <div className="flex items-center gap-2 px-3 py-2">
                {canDrag && <GripVertical size={15} className="text-ink-soft cursor-grab shrink-0" aria-hidden />}
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => setExpanded((s) => {
                    const n = new Set(s);
                    if (n.has(c.id)) n.delete(c.id);
                    else n.add(c.id);
                    return n;
                  })}
                  aria-label={open ? "Subkategoriyalarni yopish" : "Subkategoriyalarni ko'rsatish"}
                  className="w-8 h-8 grid place-items-center rounded hover:bg-panel-2"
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
                  <Link href={`/moliya/tranzaksiyalar?category=${c.id}`} className="hover:text-primary hover:underline" title="Shu kategoriyadagi operatsiyalar">
                    {c.usage} ta yozuv
                  </Link>
                </span>
                {canWrite && (
                <div className="flex items-center gap-0.5 shrink-0">
                  {canDrag && (
                    <>
                      <button type="button" onClick={() => moveCat(c, -1)} title="Yuqoriga" aria-label={`Yuqoriga: ${c.name}`} className={cn(slot, "hover:bg-panel-2 text-ink-soft hover:text-ink hidden sm:grid")}>
                        <ArrowUp size={14} aria-hidden />
                      </button>
                      <button type="button" onClick={() => moveCat(c, 1)} title="Pastga" aria-label={`Pastga: ${c.name}`} className={cn(slot, "hover:bg-panel-2 text-ink-soft hover:text-ink hidden sm:grid")}>
                        <ArrowDown size={14} aria-hidden />
                      </button>
                    </>
                  )}
                  {c.isSystem ? (
                    <span className={slot} />
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setErr("");
                        setDraft({ mode: "sub", parentId: c.id, name: "" });
                      }}
                      title="Subkategoriya qo'shish"
                      aria-label={`Subkategoriya qo'shish: ${c.name}`}
                      className={cn(slot, "hover:bg-panel-2 text-ink-soft hover:text-ink")}
                    >
                      <Plus size={14} />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setErr("");
                      setDraft({ mode: "category", id: c.id, name: c.name, type: c.type, color: c.color ?? "", icon: c.icon ?? "" });
                    }}
                    title="Tahrirlash"
                    aria-label={`Tahrirlash: ${c.name}`}
                    className={cn(slot, "hover:bg-panel-2 text-ink-soft hover:text-ink")}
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
                        onClick={() => act(() => postJson(`/api/moliya/kategoriyalar/${c.id}`, { archived: !c.archived }, "PATCH"), c.archived ? `"${c.name}" arxivdan qaytarildi` : `"${c.name}" arxivlandi`)}
                      />
                      <button
                        type="button"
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
                )}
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
                        <CornerDownRight size={13} className="text-ink-soft" aria-hidden />
                        <span className="flex-1 text-[13px]">{s.name}</span>
                        <Link href={`/moliya/tranzaksiyalar?category=sub:${s.id}`} className="text-xs text-ink-soft hover:text-primary hover:underline">
                          {s.usage} ta
                        </Link>
                        {canWrite && (<>
                        <button
                          type="button"
                          onClick={() => {
                            setErr("");
                            setDraft({ mode: "sub", id: s.id, parentId: c.id, name: s.name });
                          }}
                          title="Tahrirlash"
                          aria-label={`Tahrirlash: ${s.name}`}
                          className="w-8 h-8 grid place-items-center rounded hover:bg-panel-2 text-ink-soft"
                        >
                          <Pencil size={13} aria-hidden />
                        </button>
                        <ArchiveButton
                          compact
                          archived={s.archived}
                          name={s.name}
                          onClick={() => act(() => postJson(`/api/moliya/kategoriyalar/sub/${s.id}`, { archived: !s.archived }, "PATCH"))}
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            if (!(await confirm(`"${s.name}" o'chirilsinmi? Uning ${s.usage} ta yozuvi "${c.name}" da qoladi.`, { title: "Subkategoriyani o'chirish", confirmLabel: "O'chirish" }))) return;
                            await act(() => postJson(`/api/moliya/kategoriyalar/sub/${s.id}`, undefined, "DELETE"), `"${s.name}" o'chirildi`);
                          }}
                          title="O'chirish"
                          aria-label={`O'chirish: ${s.name}`}
                          className="w-8 h-8 grid place-items-center rounded hover:bg-danger/5 text-ink-soft hover:text-danger"
                        >
                          <Trash2 size={13} aria-hidden />
                        </button>
                        </>)}
                      </div>
                    ))}
                </div>
              )}
            </div>
          );
        })}
        {list.length === 0 && (
          <p className="text-[13px] text-ink-soft py-6 text-center">{ql ? "Filtr bo'yicha hech narsa topilmadi" : "Kategoriya yo'q"}</p>
        )}
      </div>
      </section>

      {draft && (
        <Overlay
          title={draft.mode === "sub" ? (draft.id ? "Subkategoriyani tahrirlash" : "Yangi subkategoriya") : draft.id ? "Kategoriyani tahrirlash" : "Yangi kategoriya"}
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
            <Field label="Nomi" required>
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
                <Field label="Belgi (emoji)">
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      aria-pressed={!draft.icon}
                      onClick={() => setDraft({ ...draft, icon: "" })}
                      className={cn("px-2 h-8 rounded-lg border text-xs", !draft.icon ? "border-primary text-primary" : "border-border text-ink-soft")}
                    >
                      Yo&apos;q
                    </button>
                    {ICONS.map((i) => (
                      <button
                        key={i}
                        type="button"
                        aria-pressed={draft.icon === i}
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
          </div>
        </Overlay>
      )}

      {deleting && (
        <Overlay
          title={`"${deleting.name}" ni o'chirish`}
          onClose={() => setDeleting(null)}
          size="max-w-md"
          busy={deleteBusy}
          footer={
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => setDeleting(null)} disabled={deleteBusy} className="btn-soft">
                Bekor qilish
              </button>
              <button
                type="button"
                disabled={!reassignTo || deleteBusy}
                aria-busy={deleteBusy}
                onClick={async () => {
                  const to = categories.find((x) => x.id === reassignTo);
                  if (!to) return;
                  const subs = deleting.subcategories.length;
                  const ok = await confirm(
                    `${deleting.usage} ta yozuv${subs ? ` va ${subs} ta subkategoriya` : ""}, shuningdek takroriy, rejalangan to'lovlar va byudjet satrlari "${to.name}" kategoriyasiga ko'chiriladi, "${deleting.name}" o'chiriladi. Bu amalni qaytarib bo'lmaydi.`,
                    { title: "Ko'chirib o'chirish", confirmLabel: "Ko'chirib o'chirish" }
                  );
                  if (!ok) return;
                  setDeleteBusy(true);
                  try {
                    if (await act(() => postJson(`/api/moliya/kategoriyalar/${deleting.id}?reassignTo=${reassignTo}`, undefined, "DELETE"), `${deleting.usage} ta yozuv "${to.name}" kategoriyasiga ko'chirildi, "${deleting.name}" o'chirildi`)) setDeleting(null);
                  } finally {
                    setDeleteBusy(false);
                  }
                }}
                className="btn-soft text-danger"
              >
                <Trash2 size={14} aria-hidden /> Ko&apos;chirib o&apos;chirish
              </button>
              <button
                type="button"
                disabled={deleteBusy}
                onClick={async () => {
                  if (await act(() => postJson(`/api/moliya/kategoriyalar/${deleting.id}`, { archived: true }, "PATCH"), `"${deleting.name}" arxivlandi`)) setDeleting(null);
                }}
                className="btn-primary"
              >
                <FolderDown size={14} aria-hidden /> Faqat arxivlash
              </button>
            </div>
          }
        >
          <div className="space-y-3 text-sm">
            <p>
              Bu kategoriyada <b>{deleting.usage}</b> ta yozuv bor. Arxivlang (tarixda qoladi) yoki yozuvlarini shu turdagi boshqa
              kategoriyaga ko&apos;chirib o&apos;chiring. Ko&apos;chirishda takroriy to&apos;lovlar, rejalangan to&apos;lovlar va
              byudjet satrlari ham yangi kategoriyaga o&apos;tadi - reja va haqiqat mos kelaversin.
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
