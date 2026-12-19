"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pencil, Plus, ShoppingCart, Target, Trash2, UserCheck, Phone } from "lucide-react";
import Modal from "@/components/modal";
import EmptyState from "@/components/empty-state";
import PhoneInput from "@/components/phone-input";
import { useDialog } from "@/components/use-dialog";
import { cn, formatPhone } from "@/lib/utils";
import Select from "@/components/select";
import { toast } from "@/components/toast";
import { startNavProgress } from "@/components/nav-progress";
import CardMenu from "../buyurtmalar/card-menu";

interface Stage {
  key: string;
  label: string;
  isTerminal: boolean;
  requiresReason: boolean;
  reasons: string[];
}

interface Lead {
  id: string;
  name: string;
  phone: string | null;
  note: string | null;
  source: string | null;
  stage: string;
  createdAtLabel: string;
}

const LOST_RE = /lost|yo.?qot|rad|bekor/i;

const SOURCES = ["Instagram", "Telegram", "Telefon", "Do'kon", "Sayt", "Tavsiya", "Boshqa"];

// Bosqich rangi faqat chapdagi 3px chiziqda, ruxsat etilgan ranglardan
function stripeFor(stage: Stage, i: number, total: number): string {
  if (stage.requiresReason) return "border-l-rose-500";
  if (stage.isTerminal || i === total - 1) return "border-l-emerald-500";
  if (i === 0) return "border-l-slate-400";
  return i % 2 ? "border-l-blue-500" : "border-l-amber-500";
}

async function call(url: string, method: string, body?: unknown): Promise<{ ok: boolean; message?: string }> {
  try {
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await res.json().catch(() => null);
    if (!data?.ok) return { ok: false, message: data?.error?.message ?? "Amalni bajarib bo'lmadi" };
    return { ok: true };
  } catch {
    return { ok: false, message: "Server bilan ulanib bo'lmadi. Qayta urinib ko'ring." };
  }
}

export default function LeadsKanban({
  stages,
  leads,
  canWrite,
  canOrder,
  filtered,
}: {
  stages: Stage[];
  leads: Lead[];
  canWrite: boolean;
  canOrder: boolean;
  filtered: boolean;
}) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const { confirm, alert, Dialog } = useDialog();
  const [items, setItems] = useState(leads);
  const [prevLeads, setPrevLeads] = useState(leads);
  if (prevLeads !== leads) {
    setPrevLeads(leads);
    setItems(leads);
  }

  const firstKey = stages[0]?.key ?? "new";
  const stageOf = (l: Lead) => (stages.some((s) => s.key === l.stage) ? l.stage : firstKey);

  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);
  // So'rov ketayotgan kartalar (ikki marta bosish va ikki marta ko'chirishdan himoya)
  const [pending, setPending] = useState<Set<string>>(() => new Set());
  const pendingRef = useRef<Set<string>>(new Set());
  function markPending(id: string, on: boolean) {
    const next = new Set(pendingRef.current);
    if (on) next.add(id);
    else next.delete(id);
    pendingRef.current = next;
    setPending(next);
  }

  // Lid qo'shish / tahrirlash oynasi
  const [form, setForm] = useState<{ id?: string; name: string; phone: string; source: string; note: string; stage: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  // Sabab so'raladigan bosqichga o'tkazish (masalan "Yo'qotildi")
  const [reasonFor, setReasonFor] = useState<{ lead: Lead; stage: Stage } | null>(null);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState("");

  function refresh() {
    startTransition(() => router.refresh());
  }

  async function doMove(lead: Lead, stage: Stage, why?: string) {
    if (pendingRef.current.has(lead.id)) return false;
    markPending(lead.id, true);
    const prev = items;
    setItems((cur) => cur.map((l) => (l.id === lead.id ? { ...l, stage: stage.key } : l)));
    const r = await call(`/api/crm/leads/${lead.id}`, "PATCH", { stage: stage.key, reason: why });
    markPending(lead.id, false);
    if (!r.ok) {
      setItems(prev);
      toast.error(r.message ?? "Bosqichni o'zgartirib bo'lmadi");
      return false;
    }
    toast.success(`${lead.name}: ${stage.label}`);
    refresh();
    return true;
  }

  function move(lead: Lead, stageKey: string) {
    if (stageOf(lead) === stageKey) return;
    const stage = stages.find((s) => s.key === stageKey);
    if (!stage || !canWrite) return;
    if (stage.requiresReason) {
      setReason("");
      setReasonError("");
      setReasonFor({ lead, stage });
      return;
    }
    void doMove(lead, stage);
  }

  async function remove(lead: Lead) {
    const ok = await confirm(
      `"${lead.name}" lidi o'chiriladi (ro'yxatdan yo'qoladi). Buyurtmasi bo'lgan lidni o'chirib bo'lmaydi - uni mijozga aylantiring.`,
      { title: "Lidni o'chirish", confirmLabel: "O'chirish" }
    );
    if (!ok) return;
    if (pendingRef.current.has(lead.id)) return;
    markPending(lead.id, true);
    const r = await call(`/api/crm/leads/${lead.id}`, "DELETE");
    markPending(lead.id, false);
    if (!r.ok) return alert(r.message ?? "O'chirib bo'lmadi");
    toast.success(`"${lead.name}" lidi o'chirildi`);
    refresh();
  }

  async function convert(lead: Lead) {
    const ok = await confirm(
      `"${lead.name}" mijozlar ro'yxatiga o'tkaziladi va voronkadan chiqadi. Davom etasizmi?`,
      { title: "Mijozga aylantirish", confirmLabel: "Aylantirish", danger: false }
    );
    if (!ok) return;
    if (pendingRef.current.has(lead.id)) return;
    markPending(lead.id, true);
    const r = await call(`/api/crm/leads/${lead.id}/convert`, "POST");
    markPending(lead.id, false);
    if (!r.ok) return alert(r.message ?? "Aylantirib bo'lmadi");
    toast.success(`"${lead.name}" mijozga aylantirildi`);
    refresh();
    if (canOrder) {
      const create = await confirm(`"${lead.name}" endi mijozlar ro'yxatida. Hozir buyurtma yaratamizmi?`, {
        danger: false,
        title: "Mijozga aylantirildi",
        confirmLabel: "Buyurtma yaratish",
        cancelLabel: "Keyinroq",
      });
      if (create) {
        startNavProgress();
        router.push(`/buyurtmalar/yangi?clientId=${lead.id}`);
      }
    }
  }

  async function saveForm() {
    if (!form || saving) return;
    if (!form.name.trim()) {
      setFormError("Ismini kiriting");
      return;
    }
    setSaving(true);
    setFormError("");
    const payload = {
      name: form.name,
      phone: form.phone || (form.id ? null : undefined),
      source: form.source || (form.id ? null : undefined),
      note: form.note || (form.id ? null : undefined),
    };
    const r = form.id
      ? await call(`/api/crm/leads/${form.id}`, "PATCH", payload)
      : await call("/api/crm/leads", "POST", { ...payload, stage: form.stage });
    setSaving(false);
    if (!r.ok) {
      setFormError(r.message ?? "Saqlab bo'lmadi");
      return;
    }
    toast.success(form.id ? "Lid saqlandi" : "Lid qo'shildi");
    setForm(null);
    refresh();
  }

  const empty = items.length === 0;

  return (
    <div>
      {Dialog}

      {canWrite && (
        <div className="flex justify-end mb-3">
          <button
            type="button"
            className="btn-dark"
            onClick={() => setForm({ name: "", phone: "", source: "", note: "", stage: firstKey })}
          >
            <Plus size={16} aria-hidden /> Yangi lid
          </button>
        </div>
      )}

      {empty ? (
        <div className="panel">
          {filtered ? (
            <EmptyState
              title="Filtr bo'yicha hech narsa topilmadi"
              message="Qidiruv yoki filtrlarni o'zgartirib ko'ring"
              icon={<Target size={22} aria-hidden />}
              action={
                <Link href="/crm" className="btn-soft">
                  Filtrni tozalash
                </Link>
              }
            />
          ) : (
            <EmptyState
              title="Lidlar yo'q"
              message={canWrite ? "Birinchi lidni qo'shing - u voronkaning birinchi bosqichiga tushadi" : "Hozircha lid qo'shilmagan"}
              icon={<Target size={22} aria-hidden />}
              action={
                canWrite ? (
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => setForm({ name: "", phone: "", source: "", note: "", stage: firstKey })}
                  >
                    <Plus size={16} aria-hidden /> Birinchi lidni qo&apos;shish
                  </button>
                ) : undefined
              }
            />
          )}
        </div>
      ) : (
        <div className="overflow-x-auto pb-4">
          <div className="flex gap-3 items-start">
            {stages.map((s, i) => {
              const list = items.filter((l) => stageOf(l) === s.key);
              return (
                <div
                  key={s.key}
                  onDragOver={(e) => {
                    if (!canWrite) return;
                    e.preventDefault();
                    setDragOver(s.key);
                  }}
                  onDragLeave={() => setDragOver((k) => (k === s.key ? null : k))}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOver(null);
                    const lead = items.find((l) => l.id === dragId);
                    setDragId(null);
                    if (lead) move(lead, s.key);
                  }}
                  className={cn(
                    "flex-1 basis-0 min-w-[250px] max-w-[360px] rounded-2xl bg-panel border border-border overflow-hidden",
                    dragOver === s.key && "ring-2 ring-primary"
                  )}
                >
                  <div className={`border-l-[3px] ${stripeFor(s, i, stages.length)} border-b border-b-border px-4 py-3 flex items-center justify-between gap-2`}>
                    <span className="font-bold text-[13px] truncate">{s.label}</span>
                    <span className="chip bg-slate-100 text-slate-700 tabular-nums shrink-0">{list.length}</span>
                  </div>
                  <div className="space-y-2 p-3 bg-panel-2 max-h-[65vh] overflow-y-auto">
                    {list.map((l) => {
                      const busy = pending.has(l.id);
                      return (
                      <div
                        key={l.id}
                        draggable={canWrite && !busy}
                        aria-busy={busy || undefined}
                        onDragStart={() => setDragId(l.id)}
                        onDragEnd={() => setDragId(null)}
                        className={cn(
                          "relative p-3 rounded-xl bg-panel border border-border hover:border-blue-300 transition-colors",
                          canWrite && "cursor-grab active:cursor-grabbing",
                          (dragId === l.id || busy) && "opacity-40"
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <Link
                            href={`/mijozlar/${l.id}`}
                            className="font-semibold text-[13px] truncate py-1 hover:text-primary"
                            draggable={false}
                          >
                            {l.name}
                          </Link>
                          {(canWrite || canOrder) && (
                            <CardMenu
                              label={`${l.name}: amallar`}
                              className="-mt-1.5 -mr-2 shrink-0"
                              items={[
                                ...(canWrite
                                  ? stages
                                      .filter((st) => st.key !== stageOf(l))
                                      .map((st) => ({
                                        key: `stage-${st.key}`,
                                        label: `O'tkazish: ${st.label}`,
                                        onSelect: () => move(l, st.key),
                                      }))
                                  : []),
                                ...(canOrder
                                  ? [
                                      {
                                        key: "order",
                                        label: "Buyurtma yaratish",
                                        icon: <ShoppingCart size={13} aria-hidden />,
                                        separatorBefore: canWrite,
                                        onSelect: () => {
                                          startNavProgress();
                                          router.push(`/buyurtmalar/yangi?clientId=${l.id}`);
                                        },
                                      },
                                    ]
                                  : []),
                                ...(canWrite
                                  ? [
                                      {
                                        key: "edit",
                                        label: "Tahrirlash",
                                        icon: <Pencil size={13} aria-hidden />,
                                        onSelect: () =>
                                          setForm({
                                            id: l.id,
                                            name: l.name,
                                            phone: l.phone ?? "",
                                            source: l.source ?? "",
                                            note: l.note ?? "",
                                            stage: stageOf(l),
                                          }),
                                      },
                                      {
                                        key: "convert",
                                        label: "Mijozga aylantirish",
                                        icon: <UserCheck size={13} aria-hidden />,
                                        onSelect: () => void convert(l),
                                      },
                                      {
                                        key: "delete",
                                        label: "O'chirish",
                                        icon: <Trash2 size={13} aria-hidden />,
                                        danger: true,
                                        onSelect: () => void remove(l),
                                      },
                                    ]
                                  : []),
                              ]}
                            />
                          )}
                        </div>
                        {l.phone && (
                          <a href={`tel:${l.phone}`} className="inline-flex items-center gap-1 py-1 text-xs text-ink-soft hover:text-primary tabular-nums">
                            <Phone size={11} aria-hidden /> {formatPhone(l.phone)}
                          </a>
                        )}
                        {l.note && <p className="text-xs text-ink-soft mt-1 line-clamp-2">{l.note}</p>}
                        <div className="flex items-center justify-between gap-2 mt-1.5">
                          <span className="text-xs text-ink-soft">{l.createdAtLabel}</span>
                          {l.source && <span className="chip bg-slate-100 text-slate-700 truncate">{l.source}</span>}
                        </div>
                      </div>
                      );
                    })}
                    {list.length === 0 && (
                      <div className="text-center py-4">
                        <p className="text-xs text-ink-soft">{filtered ? "Filtr bo'yicha topilmadi" : "Bu bosqichda lid yo'q"}</p>
                        {canWrite && !filtered && (
                          <button
                            type="button"
                            onClick={() => setForm({ name: "", phone: "", source: "", note: "", stage: s.key })}
                            className="mt-1 text-xs font-semibold text-primary hover:underline"
                          >
                            + Lid qo&apos;shish
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <Modal
        open={!!form}
        onClose={() => setForm(null)}
        title={form?.id ? "Lidni tahrirlash" : "Yangi lid"}
        size="sm"
        busy={saving}
        dirty={!!form && !form.id && !!(form.name || form.phone || form.note || form.source)}
        onSubmit={() => void saveForm()}
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-soft" disabled={saving} onClick={() => setForm(null)}>
              Yopish
            </button>
            <button type="submit" className="btn-primary" aria-busy={saving} disabled={saving}>
              Saqlash
            </button>
          </div>
        }
      >
        {form && (
          <div className="space-y-3 text-sm">
            <label className="block">
              <span className="block text-xs font-bold text-ink-soft mb-1">Ismi *</span>
              <input
                autoFocus
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full rounded-xl border border-border bg-panel px-3 py-2"
              />
            </label>
            <div>
              <span className="block text-xs font-bold text-ink-soft mb-1">Telefon</span>
              <PhoneInput value={form.phone} onChange={(v) => setForm({ ...form, phone: v })} />
            </div>
            <label className="block">
              <span className="block text-xs font-bold text-ink-soft mb-1">Manba</span>
              <input
                list="crm-sources"
                value={form.source}
                onChange={(e) => setForm({ ...form, source: e.target.value })}
                placeholder="Instagram, Telegram…"
                className="w-full rounded-xl border border-border bg-panel px-3 py-2"
              />
              <datalist id="crm-sources">
                {SOURCES.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </label>
            {!form.id && (
              <div>
                <span className="block text-xs font-bold text-ink-soft mb-1">Bosqich</span>
                <Select
                  value={form.stage}
                  onChange={(v) => setForm({ ...form, stage: v })}
                  options={stages.map((s) => ({ value: s.key, label: s.label }))}
                />
              </div>
            )}
            <label className="block">
              <span className="block text-xs font-bold text-ink-soft mb-1">Izoh</span>
              <textarea
                rows={3}
                value={form.note}
                onChange={(e) => setForm({ ...form, note: e.target.value })}
                className="w-full rounded-xl border border-border bg-panel px-3 py-2"
              />
            </label>
            {formError && <p role="alert" className="text-xs text-danger">{formError}</p>}
          </div>
        )}
      </Modal>

      <Modal
        open={!!reasonFor}
        onClose={() => setReasonFor(null)}
        title={reasonFor ? `"${reasonFor.stage.label}" - sabab` : ""}
        subtitle={reasonFor?.lead.name}
        size="sm"
        dirty={!!reason.trim()}
        onSubmit={async () => {
          if (!reasonFor) return;
          if (reason.trim().length < 2) {
            setReasonError("Sababni yozing");
            return;
          }
          const { lead, stage } = reasonFor;
          setReasonFor(null);
          await doMove(lead, stage, reason.trim());
        }}
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-soft" onClick={() => setReasonFor(null)}>
              Orqaga
            </button>
            <button
              type="submit"
              className={reasonFor && LOST_RE.test(`${reasonFor.stage.key} ${reasonFor.stage.label}`) ? "btn-danger" : "btn-primary"}
            >
              {reasonFor ? `${reasonFor.stage.label} deb belgilash` : "Belgilash"}
            </button>
          </div>
        }
      >
        {reasonFor && (
          <div className="space-y-2 text-sm">
            {reasonFor.stage.reasons.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {reasonFor.stage.reasons.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setReason(r)}
                    className="chip bg-slate-100 text-slate-700 hover:bg-slate-200"
                  >
                    {r}
                  </button>
                ))}
              </div>
            )}
            <input
              autoFocus
              value={reason}
              aria-label="Sabab"
              aria-invalid={!!reasonError}
              onChange={(e) => {
                setReason(e.target.value);
                setReasonError("");
              }}
              placeholder="Masalan: narx to'g'ri kelmadi"
              className="w-full rounded-xl border border-border bg-panel px-3 py-2"
            />
            {reasonError && <p role="alert" className="text-xs text-danger">{reasonError}</p>}
          </div>
        )}
      </Modal>
    </div>
  );
}
