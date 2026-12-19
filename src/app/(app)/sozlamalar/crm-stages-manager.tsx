"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Check, Pencil, Workflow, Plus, Trash2, X } from "lucide-react";
import { useDialog } from "@/components/use-dialog";
import { toast } from "@/components/toast";
import { Bone } from "@/components/skeletons";
import Modal from "@/components/modal";
import { cn } from "@/lib/utils";

type Funnel = "LEAD" | "BUYER";

interface Stage {
  id: string;
  funnel: Funnel;
  stageKey: string;
  label: string;
  order: number;
  color: string | null;
  isTerminal: boolean;
  requiresReason: boolean;
  requiresResaleDate: boolean;
  triggersOrderCreation: boolean;
  reasons: string[];
  leadCount: number;
}

interface Draft {
  id?: string;
  label: string;
  color: string;
  isTerminal: boolean;
  requiresReason: boolean;
  requiresResaleDate: boolean;
  reasons: string[];
}

// Standart bosqichlarda ishlatilgan ranglar
const COLORS: { value: string; name: string }[] = [
  { value: "#94a3b8", name: "Kulrang" },
  { value: "#3b82f6", name: "Ko'k" },
  { value: "#f59e0b", name: "Sariq" },
  { value: "#8b5cf6", name: "Binafsha" },
  { value: "#10b981", name: "Yashil" },
  { value: "#ef4444", name: "Qizil" },
];

const TABS: { key: Funnel; label: string; who: string }[] = [
  { key: "LEAD", label: "Lidlar", who: "lid" },
  { key: "BUYER", label: "Xaridorlar", who: "xaridor" },
];

type Resp = { ok: boolean; data?: { stages?: Stage[] }; error?: { message?: string } };

async function call(url: string, method: string, body?: unknown): Promise<Resp> {
  try {
    const res = await fetch(url, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    return (await res.json()) as Resp;
  } catch {
    return { ok: false, error: { message: "Tarmoq xatosi - qaytadan urinib ko'ring" } };
  }
}

export default function CrmStagesManager({ canWrite = true }: { canWrite?: boolean }) {
  const [funnel, setFunnel] = useState<Funnel>("LEAD");
  const [stages, setStages] = useState<Stage[] | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [newReason, setNewReason] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const { confirm, Dialog } = useDialog();
  const uid = useId();
  const savingRef = useRef(false);
  const [initialDraft, setInitialDraft] = useState("");

  const load = useCallback(async (f: Funnel) => {
    const d = await call(`/api/crm/stages?funnel=${f}`, "GET");
    if (!d.ok) return setLoadErr(d.error?.message ?? "Bosqichlarni yuklab bo'lmadi");
    setLoadErr(null);
    setStages(d.data?.stages ?? []);
  }, []);

  useEffect(() => {
    let live = true;
    call(`/api/crm/stages?funnel=${funnel}`, "GET").then((d) => {
      if (!live) return;
      if (!d.ok) return setLoadErr(d.error?.message ?? "Bosqichlarni yuklab bo'lmadi");
      setLoadErr(null);
      setStages(d.data?.stages ?? []);
    });
    return () => {
      live = false;
    };
  }, [funnel]);

  const who = TABS.find((t) => t.key === funnel)!.who;

  function openDraft(s?: Stage) {
    setErr(null);
    setNewReason("");
    const d: Draft = s
      ? { id: s.id, label: s.label, color: s.color ?? COLORS[1].value, isTerminal: s.isTerminal, requiresReason: s.requiresReason, requiresResaleDate: s.requiresResaleDate, reasons: [...s.reasons] }
      : { label: "", color: COLORS[1].value, isTerminal: false, requiresReason: false, requiresResaleDate: false, reasons: [] };
    setInitialDraft(JSON.stringify(d));
    setDraft(d);
  }

  function addReason() {
    if (!draft) return;
    const r = newReason.trim();
    if (!r) return;
    if (!draft.reasons.some((x) => x.toLowerCase() === r.toLowerCase())) setDraft({ ...draft, reasons: [...draft.reasons, r] });
    setNewReason("");
  }

  async function save() {
    if (!draft || savingRef.current) return;
    if (!draft.label.trim()) return setErr("Bosqich nomini kiriting");
    savingRef.current = true;
    setSaving(true);
    setErr(null);
    const reasons = draft.requiresReason ? [...draft.reasons, ...(newReason.trim() && !draft.reasons.includes(newReason.trim()) ? [newReason.trim()] : [])] : draft.reasons;
    const payload = {
      label: draft.label.trim(),
      color: draft.color,
      isTerminal: draft.isTerminal,
      requiresReason: draft.requiresReason,
      requiresResaleDate: funnel === "BUYER" ? draft.requiresResaleDate : false,
      reasons,
    };
    const d = draft.id ? await call(`/api/crm/stages/${draft.id}`, "PATCH", payload) : await call("/api/crm/stages", "POST", { funnel, ...payload });
    savingRef.current = false;
    setSaving(false);
    if (!d.ok) return setErr(d.error?.message ?? "Saqlab bo'lmadi");
    toast.success(draft.id ? `"${draft.label.trim()}" saqlandi` : `"${draft.label.trim()}" bosqichi qo'shildi`);
    setDraft(null);
    await load(funnel);
  }

  async function move(s: Stage, dir: "up" | "down") {
    setBusyId(s.id);
    // Darrov ko'rsatamiz (optimistik), server javobidan keyin tekshiramiz
    setStages((list) => {
      if (!list) return list;
      const i = list.findIndex((x) => x.id === s.id);
      const j = dir === "up" ? i - 1 : i + 1;
      if (i < 0 || j < 0 || j >= list.length) return list;
      const next = [...list];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
    const d = await call(`/api/crm/stages/${s.id}`, "PATCH", { move: dir });
    setBusyId(null);
    if (!d.ok) toast.error(d.error?.message ?? "Tartibni o'zgartirib bo'lmadi");
    await load(funnel);
  }

  async function remove(s: Stage) {
    if (s.leadCount > 0) {
      return void toast.error(`"${s.label}" bosqichida ${s.leadCount} ta ${who} bor, shuning uchun o'chirib bo'lmaydi. Avval ularni boshqa bosqichga o'tkazing.`);
    }
    const ok = await confirm(
      `"${s.label}" bosqichi o'chiriladi va u /crm sahifasidagi ustunlardan yo'qoladi. Oldingi o'tishlar tarixi saqlanib qoladi. Bu amalni qaytarib bo'lmaydi.`,
      { title: "Bosqichni o'chirish", confirmLabel: "O'chirish" }
    );
    if (!ok) return;
    setBusyId(s.id);
    const d = await call(`/api/crm/stages/${s.id}`, "DELETE");
    setBusyId(null);
    if (!d.ok) return toast.error(d.error?.message ?? "O'chirib bo'lmadi");
    toast.success(`"${s.label}" bosqichi o'chirildi`);
    await load(funnel);
  }

  return (
    <div>
      <header className="flex items-center gap-2 mb-4 flex-wrap">
        <span className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 grid place-items-center">
          <Workflow size={16} aria-hidden />
        </span>
        <h2 className="text-[15px] font-bold">CRM bosqichlari</h2>
        {stages && <span className="chip bg-slate-100 text-slate-700">{stages.length}</span>}
        {canWrite && (
          <button type="button" onClick={() => openDraft()} className="btn-soft h-8 px-3 text-xs ml-auto">
            <Plus size={14} aria-hidden /> Yangi bosqich
          </button>
        )}
      </header>

      <div className="flex gap-1 mb-3 p-1 rounded-xl bg-panel-2 w-fit">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            aria-pressed={funnel === t.key}
            onClick={() => {
              setStages(null);
              setFunnel(t.key);
            }}
            className={cn(
              "px-3.5 h-8 rounded-lg text-[13px] font-semibold transition-colors",
              funnel === t.key ? "bg-panel text-primary shadow-sm" : "text-ink-soft hover:text-ink"
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loadErr && (
        <div role="alert" className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-danger text-sm mb-2">
          {loadErr}
        </div>
      )}

      <ul className="divide-y divide-border">
        {stages === null && !loadErr && (
          <li className="py-2 space-y-2" role="status" aria-busy="true">
            <span className="sr-only">Yuklanmoqda</span>
            {Array.from({ length: 6 }, (_, i) => (
              <Bone key={i} className="h-9 w-full rounded-xl" />
            ))}
          </li>
        )}
        {stages?.map((s, i) => (
          <li key={s.id} className="py-2 flex items-center justify-between gap-2">
            <div className="min-w-0 flex items-center gap-3 flex-wrap">
              <span className="w-3.5 h-3.5 rounded-full shrink-0 border border-black/10" style={{ background: s.color ?? "#94a3b8" }} />
              <span className="font-semibold text-sm">{s.label}</span>
              <span className="chip bg-slate-100 text-slate-700 border border-slate-200 tabular-nums">{s.leadCount} ta {who}</span>
              {s.isTerminal && <span className="chip bg-slate-100 text-slate-700 border border-slate-200">Yakuniy</span>}
              {s.requiresReason && (
                <span className="chip bg-amber-50 text-amber-700 border border-amber-200">
                  Sabab majburiy{s.reasons.length ? ` (${s.reasons.length})` : ""}
                </span>
              )}
              {s.requiresResaleDate && <span className="chip bg-blue-50 text-blue-700 border border-blue-200">Qayta sotuv sanasi</span>}
              {s.triggersOrderCreation && <span className="chip bg-emerald-50 text-emerald-700 border border-emerald-200">Buyurtma yaratadi</span>}
            </div>
            {canWrite && (
              <div className="flex items-center shrink-0">
                <button type="button" disabled={busyId === s.id || i === 0} onClick={() => move(s, "up")} className="size-8 grid place-items-center rounded-lg hover:bg-panel-2 text-ink-soft disabled:opacity-30" title="Yuqoriga" aria-label={`${s.label}: yuqoriga`}>
                  <ArrowUp size={14} aria-hidden />
                </button>
                <button type="button" disabled={busyId === s.id || i === (stages?.length ?? 0) - 1} onClick={() => move(s, "down")} className="size-8 grid place-items-center rounded-lg hover:bg-panel-2 text-ink-soft disabled:opacity-30" title="Pastga" aria-label={`${s.label}: pastga`}>
                  <ArrowDown size={14} aria-hidden />
                </button>
                <button type="button" disabled={busyId === s.id} onClick={() => openDraft(s)} className="size-8 grid place-items-center rounded-lg hover:bg-panel-2 text-primary disabled:opacity-50" title="Tahrirlash" aria-label={`${s.label}: tahrirlash`}>
                  <Pencil size={14} aria-hidden />
                </button>
                <button
                  type="button"
                  disabled={busyId === s.id || s.leadCount > 0}
                  aria-busy={busyId === s.id}
                  onClick={() => remove(s)}
                  className="size-8 grid place-items-center rounded-lg hover:bg-panel-2 text-danger disabled:opacity-40 ml-1"
                  title={s.leadCount > 0 ? `Bosqichda ${s.leadCount} ta ${who} bor - o'chirib bo'lmaydi` : "O'chirish"}
                  aria-label={`${s.label}: o'chirish`}
                >
                  <Trash2 size={14} aria-hidden />
                </button>
              </div>
            )}
          </li>
        ))}
        {stages?.length === 0 && <li className="py-6 text-center text-ink-soft text-sm">Hali bosqich yo&apos;q - &quot;Yangi bosqich&quot; tugmasini bosing</li>}
      </ul>

      <Modal
        open={draft !== null}
        onClose={() => setDraft(null)}
        size="sm"
        title={draft?.id ? "Bosqichni tahrirlash" : "Yangi bosqich"}
        subtitle={funnel === "LEAD" ? "Lidlar voronkasi" : "Xaridorlar voronkasi"}
        onSubmit={save}
        busy={saving}
        dirty={!!draft && (JSON.stringify(draft) !== initialDraft || newReason.trim() !== "")}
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
          <div className="space-y-4">
            <div>
              <label htmlFor={`${uid}-label`} className="block text-xs text-ink-soft mb-1">Nomi</label>
              <input
                id={`${uid}-label`}
                value={draft.label}
                onChange={(e) => setDraft({ ...draft, label: e.target.value })}
                placeholder="Masalan: Shartnoma tuzildi"
                className="w-full px-3 py-2 rounded-xl border border-border bg-panel"
                autoFocus
              />
            </div>
            <div>
              <span id={`${uid}-color`} className="block text-xs text-ink-soft mb-1">Rang</span>
              <div className="flex gap-2 flex-wrap" role="group" aria-labelledby={`${uid}-color`}>
                {COLORS.map((c) => (
                  <button
                    key={c.value}
                    type="button"
                    title={c.name}
                    aria-label={c.name}
                    aria-pressed={draft.color === c.value}
                    onClick={() => setDraft({ ...draft, color: c.value })}
                    className={cn("w-8 h-8 rounded-full border-2 grid place-items-center", draft.color === c.value ? "border-ink" : "border-transparent")}
                    style={{ background: c.value }}
                  >
                    {draft.color === c.value && <Check size={14} className="text-white" />}
                  </button>
                ))}
              </div>
            </div>

            <label className="flex items-start gap-2 text-sm cursor-pointer">
              <input type="checkbox" className="mt-1" checked={draft.isTerminal} onChange={(e) => setDraft({ ...draft, isTerminal: e.target.checked })} />
              <span>
                <span className="font-semibold">Yakuniy bosqich</span>
                <span className="block text-xs text-ink-soft">Jarayon shu yerda tugaydi (masalan, xaridor bo&apos;ldi yoki yo&apos;qotildi).</span>
              </span>
            </label>

            {funnel === "BUYER" && (
              <label className="flex items-start gap-2 text-sm cursor-pointer">
                <input type="checkbox" className="mt-1" checked={draft.requiresResaleDate} onChange={(e) => setDraft({ ...draft, requiresResaleDate: e.target.checked })} />
                <span>
                  <span className="font-semibold">Qayta sotuv sanasi kerak</span>
                  <span className="block text-xs text-ink-soft">Bosqichga o&apos;tkazishda qayta sotuv sanasi so&apos;raladi.</span>
                </span>
              </label>
            )}

            <div className="space-y-2">
              <label className="flex items-start gap-2 text-sm cursor-pointer">
                <input type="checkbox" className="mt-1" checked={draft.requiresReason} onChange={(e) => setDraft({ ...draft, requiresReason: e.target.checked })} />
                <span>
                  <span className="font-semibold">Sabab majburiy</span>
                  <span className="block text-xs text-ink-soft">Bosqichga o&apos;tkazishda sabab yozilishi shart.</span>
                </span>
              </label>
              {draft.requiresReason && (
                <div className="pl-6 space-y-2">
                  <p className="text-xs text-ink-soft">Tayyor sabablar ro&apos;yxati</p>
                  {draft.reasons.length === 0 && <p className="text-xs text-ink-soft">Hozircha sabab yo&apos;q</p>}
                  <ul className="space-y-1">
                    {draft.reasons.map((r, i) => (
                      <li key={`${r}-${i}`} className="flex items-center gap-2 text-sm px-2.5 py-1.5 rounded-lg bg-panel-2">
                        <span className="flex-1 min-w-0 truncate">{r}</span>
                        <button type="button" title="Olib tashlash" aria-label={`"${r}" sababini olib tashlash`} onClick={() => setDraft({ ...draft, reasons: draft.reasons.filter((_, k) => k !== i) })} className="size-8 -mr-1.5 grid place-items-center text-ink-soft hover:text-danger">
                          <X size={14} aria-hidden />
                        </button>
                      </li>
                    ))}
                  </ul>
                  <div className="flex gap-2">
                    <input
                      value={newReason}
                      onChange={(e) => setNewReason(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addReason();
                        }
                      }}
                      placeholder="Yangi sabab, masalan: Narx qimmat"
                      aria-label="Yangi sabab"
                      className="flex-1 min-w-0 px-3 py-1.5 rounded-xl border border-border bg-panel text-sm"
                    />
                    <button type="button" onClick={addReason} className="btn-soft h-9 px-3 text-xs">
                      <Plus size={14} /> Qo&apos;shish
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>
      {Dialog}
    </div>
  );
}
