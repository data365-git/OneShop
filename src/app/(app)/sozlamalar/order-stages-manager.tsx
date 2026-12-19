"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Archive, ArchiveRestore, ArrowDown, ArrowUp, Check, ChevronDown, ChevronRight, Eye, EyeOff, Kanban, Pencil, Plus, Trash2 } from "lucide-react";
import type { OrderStatus } from "@prisma/client";
import { useDialog } from "@/components/use-dialog";
import { toast } from "@/components/toast";
import { Bone } from "@/components/skeletons";
import Modal from "@/components/modal";
import { cn } from "@/lib/utils";
import { orderStatusLabel } from "@/lib/labels";
import {
  ORDER_STAGE_COLORS,
  ORDER_STAGE_COLOR_STYLE,
  SYSTEM_STAGE_DEFAULTS,
  stageColor,
  stageGroupOf,
  type OrderStageColor,
} from "@/lib/order-stage-palette";

interface Stage {
  id: string;
  status: OrderStatus;
  isSystem: boolean;
  name: string;
  color: string;
  description?: string | null;
  sortOrder: number;
  hidden: boolean;
  archivedAt: string | null;
  orderCount: number;
}

interface Draft {
  id?: string;
  status: OrderStatus;
  name: string;
  color: OrderStageColor;
  description: string;
  isSystem: boolean;
}

type Group = "SAVDO" | "ISHLAB";
const GROUPS: { key: Group; label: string }[] = [
  { key: "SAVDO", label: "Savdo" },
  { key: "ISHLAB", label: "Ishlab chiqarish" },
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

export default function OrderStagesManager({ canWrite = true }: { canWrite?: boolean }) {
  const [stages, setStages] = useState<Stage[] | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [initialDraft, setInitialDraft] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [showArchive, setShowArchive] = useState(false);
  const { confirm, Dialog } = useDialog();
  const uid = useId();
  const savingRef = useRef(false);

  const load = useCallback(async () => {
    const d = await call("/api/order-stages", "GET");
    if (!d.ok) return setLoadErr(d.error?.message ?? "Bosqichlarni yuklab bo'lmadi");
    setLoadErr(null);
    setStages(d.data?.stages ?? []);
  }, []);

  useEffect(() => {
    let live = true;
    call("/api/order-stages", "GET").then((d) => {
      if (!live) return;
      if (!d.ok) return setLoadErr(d.error?.message ?? "Bosqichlarni yuklab bo'lmadi");
      setLoadErr(null);
      setStages(d.data?.stages ?? []);
    });
    return () => {
      live = false;
    };
  }, []);

  const active = (stages ?? []).filter((s) => !s.archivedAt);
  const archived = (stages ?? []).filter((s) => s.archivedAt);
  const inGroup = (g: Group) => active.filter((s) => stageGroupOf(s.status) === g);

  function openDraft(s?: Stage, g?: Group) {
    setErr(null);
    const firstOfGroup = SYSTEM_STAGE_DEFAULTS.find((d) => stageGroupOf(d.status) === (g ?? "SAVDO"))!.status;
    const d: Draft = s
      ? { id: s.id, status: s.status, name: s.name, color: stageColor(s.color), description: s.description ?? "", isSystem: s.isSystem }
      : { status: firstOfGroup, name: "", color: "blue", description: "", isSystem: false };
    setInitialDraft(JSON.stringify(d));
    setDraft(d);
  }

  async function save() {
    if (!draft || savingRef.current) return;
    if (!draft.name.trim()) return setErr("Bosqich nomini kiriting");
    savingRef.current = true;
    setSaving(true);
    setErr(null);
    const d = draft.id
      ? await call(`/api/order-stages/${draft.id}`, "PATCH", { name: draft.name.trim(), color: draft.color, description: draft.description.trim() || null })
      : await call("/api/order-stages", "POST", { status: draft.status, name: draft.name.trim(), color: draft.color, description: draft.description.trim() || undefined });
    savingRef.current = false;
    setSaving(false);
    if (!d.ok) return setErr(d.error?.message ?? "Saqlab bo'lmadi");
    toast.success(draft.id ? `"${draft.name.trim()}" saqlandi` : `"${draft.name.trim()}" bosqichi qo'shildi`);
    setDraft(null);
    await load();
  }

  async function move(g: Group, s: Stage, dir: "up" | "down") {
    const list = inGroup(g);
    const i = list.findIndex((x) => x.id === s.id);
    const j = dir === "up" ? i - 1 : i + 1;
    if (i < 0 || j < 0 || j >= list.length) return;
    const next = [...list];
    [next[i], next[j]] = [next[j], next[i]];
    setBusyId(s.id);
    // Darrov ko'rsatamiz (optimistik): guruhdagi o'rinlar almashadi
    setStages((cur) => {
      if (!cur) return cur;
      const slots = list.map((x) => x.sortOrder).sort((a, b) => a - b);
      const map = new Map(next.map((x, k) => [x.id, slots[k]]));
      return cur.map((x) => (map.has(x.id) ? { ...x, sortOrder: map.get(x.id)! } : x)).sort((a, b) => a.sortOrder - b.sortOrder);
    });
    const d = await call("/api/order-stages/reorder", "POST", { ids: next.map((x) => x.id) });
    setBusyId(null);
    if (!d.ok) toast.error(d.error?.message ?? "Tartibni o'zgartirib bo'lmadi");
    await load();
  }

  async function patch(s: Stage, body: Record<string, unknown>, okMsg: string) {
    setBusyId(s.id);
    const d = await call(`/api/order-stages/${s.id}`, "PATCH", body);
    setBusyId(null);
    if (!d.ok) return toast.error(d.error?.message ?? "Saqlab bo'lmadi");
    toast.success(okMsg);
    await load();
  }

  async function archive(s: Stage) {
    const ok = await confirm(
      `"${s.name}" arxivga olinadi va kanbandan yo'qoladi. Buyurtmalar o'chmaydi - jadvalda va filtrlarda ko'rinaveradi. Arxivdan istalgan vaqt qaytarish mumkin.`,
      { title: "Bosqichni arxivlash", confirmLabel: "Arxivlash", danger: false }
    );
    if (ok) await patch(s, { archived: true }, `"${s.name}" arxivga olindi`);
  }

  async function remove(s: Stage) {
    // ERP 2.3: ichida buyurtma bor bosqichni o'chirib bo'lmaydi
    if (s.orderCount > 0) {
      toast.error(`"${s.name}" ichida ${s.orderCount} ta buyurtma bor. Avval ularni boshqa bosqichga o'tkazing yoki bosqichni arxivlang`);
      return;
    }
    const ok = await confirm(
      `"${s.name}" bosqichi o'chiriladi. Bu amalni qaytarib bo'lmaydi.`,
      { title: "Bosqichni o'chirish", confirmLabel: "O'chirish" }
    );
    if (!ok) return;
    setBusyId(s.id);
    const d = await call(`/api/order-stages/${s.id}`, "DELETE");
    setBusyId(null);
    if (!d.ok) return toast.error(d.error?.message ?? "O'chirib bo'lmadi");
    toast.success(`"${s.name}" bosqichi o'chirildi`);
    await load();
  }

  const btn = "size-8 grid place-items-center rounded-lg hover:bg-panel-2 disabled:opacity-30";

  function Row({ g, s, i, n }: { g: Group; s: Stage; i: number; n: number }) {
    const busy = busyId === s.id;
    return (
      <li className="py-2 flex items-center justify-between gap-2">
        <div className="min-w-0 flex items-center gap-3 flex-wrap">
          <span className={cn("w-3.5 h-3.5 rounded-full shrink-0 border border-black/10", ORDER_STAGE_COLOR_STYLE[stageColor(s.color)].dot)} />
          <span className={cn("font-semibold text-sm", s.hidden && "text-ink-soft")}>{s.name}</span>
          {s.description && <span className="text-xs text-ink-soft truncate max-w-[260px]" title={s.description}>{s.description}</span>}
          <span className="chip bg-slate-100 text-slate-700 border border-slate-200">
            {s.isSystem ? "Tizim bosqichi" : `Holat: ${orderStatusLabel[s.status]}`}
          </span>
          <span className="chip bg-slate-100 text-slate-700 border border-slate-200 tabular-nums">{s.orderCount} ta buyurtma</span>
          {s.hidden && <span className="chip bg-amber-50 text-amber-700 border border-amber-200">Yashirin</span>}
        </div>
        {canWrite && (
          <div className="flex items-center shrink-0">
            <button type="button" disabled={busy || i === 0} onClick={() => move(g, s, "up")} className={cn(btn, "text-ink-soft")} title="Yuqoriga" aria-label={`${s.name}: yuqoriga`}>
              <ArrowUp size={14} aria-hidden />
            </button>
            <button type="button" disabled={busy || i === n - 1} onClick={() => move(g, s, "down")} className={cn(btn, "text-ink-soft")} title="Pastga" aria-label={`${s.name}: pastga`}>
              <ArrowDown size={14} aria-hidden />
            </button>
            <button type="button" disabled={busy} onClick={() => openDraft(s)} className={cn(btn, "text-primary")} title="Tahrirlash" aria-label={`${s.name}: tahrirlash`}>
              <Pencil size={14} aria-hidden />
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => patch(s, { hidden: !s.hidden }, s.hidden ? `"${s.name}" kanbanda ko'rsatiladi` : `"${s.name}" kanbandan yashirildi`)}
              className={cn(btn, "text-ink-soft")}
              title={s.hidden ? "Kanbanda ko'rsatish" : "Kanbandan yashirish"}
              aria-label={`${s.name}: ${s.hidden ? "ko'rsatish" : "yashirish"}`}
            >
              {s.hidden ? <Eye size={14} aria-hidden /> : <EyeOff size={14} aria-hidden />}
            </button>
            <button type="button" disabled={busy} onClick={() => archive(s)} className={cn(btn, "text-ink-soft")} title="Arxivlash" aria-label={`${s.name}: arxivlash`}>
              <Archive size={14} aria-hidden />
            </button>
            {!s.isSystem && (
              <button type="button" disabled={busy} onClick={() => remove(s)} className={cn(btn, "text-danger ml-1")} title="O'chirish" aria-label={`${s.name}: o'chirish`}>
                <Trash2 size={14} aria-hidden />
              </button>
            )}
          </div>
        )}
      </li>
    );
  }

  const draftStatuses = SYSTEM_STAGE_DEFAULTS.filter((d) => draft && stageGroupOf(d.status) === stageGroupOf(draft.status)).map((d) => d.status);

  return (
    <div>
      <header className="flex items-center gap-2 mb-1 flex-wrap">
        <span className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 grid place-items-center">
          <Kanban size={16} aria-hidden />
        </span>
        <h2 className="text-[15px] font-bold">Buyurtma bosqichlari</h2>
        {stages && <span className="chip bg-slate-100 text-slate-700">{active.length}</span>}
      </header>
      <p className="text-xs text-ink-soft mb-4">
        Buyurtmalar kanbanidagi ustunlar. Tizim bosqichlarini o&apos;chirib bo&apos;lmaydi (yashirish yoki arxivlash mumkin). Yangi bosqich tanlangan holatning
        ichki bosqichi bo&apos;ladi: kartani unga o&apos;tkazish shu holatga o&apos;tkazish bilan bir xil (ombor va bildirishnoma qoidalari saqlanadi).
      </p>

      {loadErr && (
        <div role="alert" className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-danger text-sm mb-2">
          {loadErr}
        </div>
      )}
      {stages === null && !loadErr && (
        <div className="space-y-2" role="status" aria-busy="true">
          <span className="sr-only">Yuklanmoqda</span>
          {Array.from({ length: 6 }, (_, i) => (
            <Bone key={i} className="h-9 w-full rounded-xl" />
          ))}
        </div>
      )}

      {stages &&
        GROUPS.map((g) => {
          const list = inGroup(g.key);
          return (
            <section key={g.key} className="mb-5">
              <div className="flex items-center gap-2 mb-1">
                <h3 className="text-[13px] font-bold text-ink-soft uppercase tracking-wide">{g.label}</h3>
                {canWrite && (
                  <button type="button" onClick={() => openDraft(undefined, g.key)} className="btn-soft h-8 px-3 text-xs ml-auto">
                    <Plus size={14} aria-hidden /> Yangi bosqich
                  </button>
                )}
              </div>
              <ul className="divide-y divide-border">
                {list.map((s, i) => (
                  <Row key={s.id} g={g.key} s={s} i={i} n={list.length} />
                ))}
                {list.length === 0 && <li className="py-4 text-center text-ink-soft text-sm">Bu guruhda faol bosqich yo&apos;q</li>}
              </ul>
            </section>
          );
        })}

      {archived.length > 0 && (
        <section className="border-t border-border pt-3">
          <button
            type="button"
            onClick={() => setShowArchive((v) => !v)}
            aria-expanded={showArchive}
            className="flex items-center gap-1.5 text-[13px] font-semibold text-ink-soft hover:text-ink"
          >
            {showArchive ? <ChevronDown size={15} aria-hidden /> : <ChevronRight size={15} aria-hidden />}
            Arxiv
            <span className="chip bg-slate-100 text-slate-700">{archived.length}</span>
          </button>
          {showArchive && (
            <ul className="divide-y divide-border mt-1">
              {archived.map((s) => (
                <li key={s.id} className="py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0 flex items-center gap-3 flex-wrap">
                    <span className={cn("w-3.5 h-3.5 rounded-full shrink-0 border border-black/10", ORDER_STAGE_COLOR_STYLE[stageColor(s.color)].dot)} />
                    <span className="font-semibold text-sm text-ink-soft">{s.name}</span>
                    <span className="chip bg-slate-100 text-slate-700 border border-slate-200">Holat: {orderStatusLabel[s.status]}</span>
                    <span className="chip bg-slate-100 text-slate-700 border border-slate-200 tabular-nums">{s.orderCount} ta buyurtma</span>
                  </div>
                  {canWrite && (
                    <div className="flex items-center shrink-0">
                      <button type="button" disabled={busyId === s.id} onClick={() => patch(s, { archived: false }, `"${s.name}" arxivdan qaytarildi`)} className="btn-soft h-8 px-3 text-xs">
                        <ArchiveRestore size={14} aria-hidden /> Qaytarish
                      </button>
                      {!s.isSystem && (
                        <button type="button" disabled={busyId === s.id} onClick={() => remove(s)} className={cn(btn, "text-danger ml-1")} title="O'chirish" aria-label={`${s.name}: o'chirish`}>
                          <Trash2 size={14} aria-hidden />
                        </button>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <Modal
        open={draft !== null}
        onClose={() => setDraft(null)}
        size="sm"
        title={draft?.id ? "Bosqichni tahrirlash" : "Yangi bosqich"}
        subtitle={draft ? (stageGroupOf(draft.status) === "SAVDO" ? "Savdo" : "Ishlab chiqarish") : undefined}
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
          <div className="space-y-4">
            <div>
              <label htmlFor={`${uid}-name`} className="block text-xs text-ink-soft mb-1">Nomi</label>
              <input
                id={`${uid}-name`}
                value={draft.name}
                maxLength={60}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                placeholder="Masalan: Yig'ilmoqda"
                className="w-full px-3 py-2 rounded-xl border border-border bg-panel"
                autoFocus
              />
            </div>
            {!draft.id && (
              <div>
                <label htmlFor={`${uid}-status`} className="block text-xs text-ink-soft mb-1">Asosiy holat</label>
                <select
                  id={`${uid}-status`}
                  value={draft.status}
                  onChange={(e) => setDraft({ ...draft, status: e.target.value as OrderStatus })}
                  className="w-full px-3 py-2 rounded-xl border border-border bg-panel"
                >
                  {draftStatuses.map((st) => (
                    <option key={st} value={st}>
                      {orderStatusLabel[st]}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-ink-soft mt-1">Karta shu bosqichga o&apos;tganda buyurtma shu holatga o&apos;tadi (ombor va bildirishnoma qoidalari shu holat bo&apos;yicha).</p>
              </div>
            )}
            <div>
              <label htmlFor={`${uid}-desc`} className="block text-xs text-ink-soft mb-1">Tavsif (ixtiyoriy)</label>
              <textarea
                id={`${uid}-desc`}
                value={draft.description}
                maxLength={200}
                rows={2}
                onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                placeholder="Bu bosqichda nima bo'ladi"
                className="w-full px-3 py-2 rounded-xl border border-border bg-panel text-sm"
              />
            </div>
            <div>
              <span id={`${uid}-color`} className="block text-xs text-ink-soft mb-1">Rang</span>
              <div className="flex gap-2 flex-wrap" role="group" aria-labelledby={`${uid}-color`}>
                {ORDER_STAGE_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    title={ORDER_STAGE_COLOR_STYLE[c].name}
                    aria-label={ORDER_STAGE_COLOR_STYLE[c].name}
                    aria-pressed={draft.color === c}
                    onClick={() => setDraft({ ...draft, color: c })}
                    className={cn("w-8 h-8 rounded-full border-2 grid place-items-center", ORDER_STAGE_COLOR_STYLE[c].dot, draft.color === c ? "border-ink" : "border-transparent")}
                  >
                    {draft.color === c && <Check size={14} className="text-white" />}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>
      {Dialog}
    </div>
  );
}
