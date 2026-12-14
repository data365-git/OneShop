"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { ChevronDown, MonitorSmartphone } from "lucide-react";
import Modal from "@/components/modal";
import { toast } from "@/components/toast";
import { inputClass } from "@/components/finance/ui";
import { useDialog } from "@/components/use-dialog";
import { cn } from "@/lib/utils";
import { PILL, fmtDateTime, fmtIp, secApi, type PillVariant } from "./labels";

interface DeviceRow {
  id: string;
  user: { id: string; name: string };
  name: string | null;
  status: "pending" | "approved" | "blocked";
  device: string;
  lastIp: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  reviewedBy: { id: string; name: string } | null;
  reviewedAt: string | null;
  sharedWith: string[];
}

type Status = DeviceRow["status"];

const STATUS: Record<Status, { label: string; variant: PillVariant }> = {
  pending: { label: "Tasdiqlanmagan", variant: "warn" },
  approved: { label: "Tasdiqlangan", variant: "ok" },
  blocked: { label: "Bloklangan", variant: "bad" },
};

const FILTERS: { key: "all" | Status; label: string }[] = [
  { key: "all", label: "Hammasi" },
  { key: "pending", label: "Tasdiqlanmagan" },
  { key: "approved", label: "Tasdiqlangan" },
  { key: "blocked", label: "Bloklangan" },
];

/** Nomi yo'q qurilma uchun taklif: brauzer va tizim ("Edge, Windows") */
const suggestName = (d: DeviceRow) => (d.name?.trim() || d.device || "Qurilma").slice(0, 80);

/** Xodimlar qurilmalari: nom berib tasdiqlash yoki bloklash (shu brauzerdan hamma so'rov rad etiladi) */
export default function DevicesCard() {
  const { confirm, Dialog } = useDialog();
  const [rows, setRows] = useState<DeviceRow[] | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState<"all" | Status>("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [naming, setNaming] = useState<DeviceRow | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const uid = useId();

  const load = useCallback(async () => {
    const r = await secApi<{ devices: DeviceRow[] }>("/api/security/devices");
    if (!r.ok) {
      setLoadError(r.error);
      return;
    }
    setLoadError(null);
    setRows(r.data.devices);
    // Boshqa qatorlarda yozilgan nomlar yo'qolmasin: faqat yangi qurilmalar uchun serverdagi nom olinadi
    setNames((prev) => {
      const next: Record<string, string> = {};
      for (const d of r.data.devices) next[d.id] = d.id in prev ? prev[d.id] : (d.name ?? "");
      return next;
    });
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- birinchi yuklash
    void load();
  }, [load]);

  const mark = (id: string, on: boolean) =>
    setBusy((s) => {
      const n = new Set(s);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });

  /** Bitta qurilmani yangilaydi (xabar chiqarmaydi, natijani qaytaradi) */
  async function send(row: DeviceRow, name: string, status?: Status) {
    return secApi(`/api/security/devices/${row.id}`, {
      method: "PATCH",
      body: JSON.stringify({ name, ...(status ? { status } : {}) }),
    });
  }

  async function patch(row: DeviceRow, status?: Status, nameOverride?: string) {
    if (busy.has(row.id)) return;
    const name = nameOverride ?? names[row.id] ?? "";
    if (status === "blocked") {
      const ok = await confirm(
        `${row.user.name} uchun bu qurilma (${row.device}) bloklansinmi? Shu qurilmadan barcha so'rovlar rad etiladi.`,
        { danger: true, title: "Qurilmani bloklash", confirmLabel: "Bloklash" },
      );
      if (!ok) return;
    }
    mark(row.id, true);
    const r = await send(row, name, status);
    mark(row.id, false);
    if (!r.ok) {
      toast.error(`${row.user.name}: ${r.error}`);
      return;
    }
    toast.success(
      status === "blocked"
        ? `${row.user.name}: qurilma bloklandi`
        : status === "approved"
          ? row.status === "blocked"
            ? `${row.user.name}: qurilma blokdan chiqarildi`
            : `${row.user.name}: qurilma tasdiqlandi`
          : "Nom saqlandi",
    );
    await load();
  }

  /** "Tasdiqlash": nom bo'lsa darrov, bo'lmasa avval nom so'raladi */
  function approve(row: DeviceRow) {
    if ((names[row.id] ?? "").trim()) void patch(row, "approved");
    else setNaming(row);
  }

  // ── Guruhlash: xodim bo'yicha, tasdiqlanmaganlar tepada ──
  const visible = useMemo(() => (rows ?? []).filter((d) => filter === "all" || d.status === filter), [rows, filter]);
  const groups = useMemo(() => {
    const m = new Map<string, { user: DeviceRow["user"]; items: DeviceRow[] }>();
    for (const d of visible) {
      const g = m.get(d.user.id) ?? { user: d.user, items: [] };
      g.items.push(d);
      m.set(d.user.id, g);
    }
    const pendingOf = (items: DeviceRow[]) => items.filter((d) => d.status === "pending").length;
    return [...m.values()].sort((a, b) => pendingOf(b.items) - pendingOf(a.items) || a.user.name.localeCompare(b.user.name, "uz"));
  }, [visible]);

  const counts = useMemo(() => {
    const c = { all: rows?.length ?? 0, pending: 0, approved: 0, blocked: 0 };
    for (const d of rows ?? []) c[d.status] += 1;
    return c;
  }, [rows]);

  const toggleSel = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const selectedRows = (rows ?? []).filter((d) => selected.has(d.id));

  async function bulk(action: "approved" | "blocked", targets: DeviceRow[]) {
    if (targets.length === 0 || bulkBusy) return;
    const verb = action === "approved" ? "tasdiqlansin" : "bloklansin";
    const unnamed = action === "approved" ? targets.filter((d) => !(names[d.id] ?? "").trim()).length : 0;
    const ok = await confirm(
      `${targets.length} ta qurilma ${verb}mi?` +
        (unnamed ? ` Nomi yo'qlariga brauzer va tizim nomi qo'yiladi (${unnamed} ta).` : "") +
        (action === "blocked" ? " Ulardan barcha so'rovlar rad etiladi." : ""),
      {
        danger: action === "blocked",
        title: action === "approved" ? "Qurilmalarni tasdiqlash" : "Qurilmalarni bloklash",
        confirmLabel: action === "approved" ? "Tasdiqlash" : "Bloklash",
      },
    );
    if (!ok) return;
    setBulkBusy(true);
    let done = 0;
    const failed: string[] = [];
    for (const d of targets) {
      const name = (names[d.id] ?? "").trim() || suggestName(d);
      const r = await send(d, name, action);
      if (r.ok) done += 1;
      else failed.push(`${d.user.name}: ${r.error}`);
    }
    setBulkBusy(false);
    setSelected(new Set());
    if (done) toast.success(`${done} ta qurilma ${action === "approved" ? "tasdiqlandi" : "bloklandi"}`);
    if (failed.length) toast.error(`${failed.length} ta qurilma yangilanmadi. ${failed[0]}`);
    await load();
  }

  const pendingRows = (rows ?? []).filter((d) => d.status === "pending");

  return (
    <section className="panel p-5" data-section="devices">
      {Dialog}
      <header className="flex items-start gap-3 mb-4">
        <span className="w-8 h-8 shrink-0 rounded-xl bg-blue-50 text-blue-600 grid place-items-center">
          <MonitorSmartphone size={16} aria-hidden />
        </span>
        <div>
          <h2 className="text-[15px] font-bold">Qurilmalar</h2>
          <p className="text-[12px] text-ink-soft mt-0.5">
            Har bir brauzer alohida qurilma. Yangisiga nom bering va tasdiqlang; begona bo&apos;lsa bloklang.
          </p>
        </div>
      </header>
      {loadError && (
        <p role="alert" className="mb-3 text-sm text-danger">
          {loadError}
        </p>
      )}
      {rows === null ? (
        <p className="text-sm text-ink-soft">Yuklanmoqda…</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-ink-soft">Hali qurilma yo&apos;q.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <div role="group" aria-label="Holat bo'yicha" className="flex flex-wrap gap-1">
              {FILTERS.map((f) => (
                <button
                  key={f.key}
                  type="button"
                  aria-pressed={filter === f.key}
                  onClick={() => setFilter(f.key)}
                  className={cn(
                    "px-3 py-1.5 min-h-8 rounded-lg text-[13px] font-semibold transition-colors inline-flex items-center gap-1.5",
                    filter === f.key ? "bg-inverse text-inverse-ink" : "text-slate-600 hover:text-ink hover:bg-slate-100",
                  )}
                >
                  {f.label}
                  <span className="text-[11px] opacity-70 tabular-nums">{counts[f.key]}</span>
                </button>
              ))}
            </div>
            {pendingRows.length > 0 && (
              <button
                type="button"
                className="btn-primary ml-auto"
                disabled={bulkBusy}
                aria-busy={bulkBusy}
                onClick={() => void bulk("approved", pendingRows)}
              >
                Hammasini tasdiqlash ({pendingRows.length})
              </button>
            )}
          </div>

          {selectedRows.length > 0 && (
            <div className="sticky top-2 z-10 mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-primary/30 bg-panel shadow-lg px-4 py-2.5" role="region" aria-label="Tanlanganlar">
              <span className="text-sm font-semibold">{selectedRows.length} ta tanlandi</span>
              <button type="button" className="ml-auto btn-soft" onClick={() => setSelected(new Set())} disabled={bulkBusy}>
                Bekor qilish
              </button>
              <button type="button" className="btn-primary" disabled={bulkBusy} aria-busy={bulkBusy} onClick={() => void bulk("approved", selectedRows.filter((d) => d.status !== "approved"))}>
                Tasdiqlash
              </button>
              <button type="button" className="btn-danger" disabled={bulkBusy} aria-busy={bulkBusy} onClick={() => void bulk("blocked", selectedRows.filter((d) => d.status !== "blocked"))}>
                Bloklash
              </button>
            </div>
          )}

          {groups.length === 0 ? (
            <p className="text-sm text-ink-soft">Bu holatda qurilma yo&apos;q.</p>
          ) : (
            <div className="grid gap-2">
              {groups.map((g) => {
                const pend = g.items.filter((d) => d.status === "pending").length;
                return (
                  <details key={g.user.id} open={pend > 0 || groups.length <= 3} className="group rounded-xl border border-border">
                    <summary className="flex items-center gap-2 px-3 py-2.5 min-h-10 cursor-pointer list-none text-[13px] [&::-webkit-details-marker]:hidden">
                      <ChevronDown size={16} aria-hidden className="transition -rotate-90 group-open:rotate-0 text-ink-soft" />
                      <b>{g.user.name}</b>
                      <span className="text-ink-soft">{g.items.length} ta qurilma</span>
                      {pend > 0 && <span className={PILL.warn}>{pend} ta tasdiqlanmagan</span>}
                    </summary>
                    <div className="grid gap-2 p-2 pt-0">
                      {g.items.map((d) => {
                        const isBusy = busy.has(d.id) || bulkBusy;
                        const nameId = `${uid}-${d.id}`;
                        return (
                          <div key={d.id} className="grid gap-2 rounded-xl border border-border bg-panel-2 px-3 py-2.5" data-device={d.id} aria-busy={isBusy || undefined}>
                            <div className="flex flex-wrap items-center gap-2 text-[13px]">
                              <label className="inline-flex items-center gap-2 cursor-pointer">
                                <input
                                  type="checkbox"
                                  className="accent-primary size-4"
                                  checked={selected.has(d.id)}
                                  onChange={() => toggleSel(d.id)}
                                  aria-label={`${g.user.name}: ${d.device} ni tanlash`}
                                />
                                <span className="text-ink-soft">{d.device}</span>
                              </label>
                              <span className={PILL[STATUS[d.status].variant]}>{STATUS[d.status].label}</span>
                              <span className="ml-auto text-[12px] text-ink-soft">
                                Oxirgi: {fmtDateTime(d.lastSeenAt)}
                                {d.lastIp ? ` · IP ${fmtIp(d.lastIp)}` : ""}
                              </span>
                            </div>
                            {d.sharedWith.length > 0 && (
                              <p className="text-[12px] text-warning">Shu brauzerdan yana kirgan: {d.sharedWith.join(", ")}</p>
                            )}
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                id={nameId}
                                value={names[d.id] ?? ""}
                                onChange={(e) => setNames((n) => ({ ...n, [d.id]: e.target.value }))}
                                placeholder="Qurilma nomi, masalan: ofis kompyuteri"
                                aria-label="Qurilma nomi"
                                autoComplete="off"
                                className={`${inputClass} max-w-[280px] !py-2`}
                              />
                              {d.status !== "approved" && (
                                <button type="button" className="btn-primary" disabled={isBusy} aria-busy={busy.has(d.id)} onClick={() => approve(d)}>
                                  {d.status === "blocked" ? "Blokdan chiqarish" : "Tasdiqlash"}
                                </button>
                              )}
                              {d.status === "approved" && (names[d.id] ?? "") !== (d.name ?? "") && (
                                <button type="button" className="btn-soft" disabled={isBusy} aria-busy={busy.has(d.id)} onClick={() => patch(d)}>
                                  Nomni saqlash
                                </button>
                              )}
                              {d.status !== "blocked" && (
                                <button type="button" className="btn-danger" disabled={isBusy} onClick={() => patch(d, "blocked")}>
                                  Bloklash
                                </button>
                              )}
                              {d.reviewedBy && (
                                <span className="text-[12px] text-ink-soft">
                                  {d.reviewedBy.name}, {fmtDateTime(d.reviewedAt)}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </details>
                );
              })}
            </div>
          )}
        </>
      )}
      {naming && (
        <NameDeviceModal
          row={naming}
          onClose={() => setNaming(null)}
          onConfirm={async (name) => {
            const row = naming;
            setNames((n) => ({ ...n, [row.id]: name }));
            setNaming(null);
            await patch(row, "approved", name);
          }}
        />
      )}
    </section>
  );
}

/** Nomi yo'q qurilmani tasdiqlashda: nom so'raladi (brauzer/tizim nomi tayyor turadi) va bir bosishda tasdiqlanadi */
function NameDeviceModal({ row, onClose, onConfirm }: { row: DeviceRow; onClose: () => void; onConfirm: (name: string) => Promise<void> }) {
  const id = useId();
  const [name, setName] = useState(suggestName(row));
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    const v = name.trim();
    if (!v) {
      setError("Qurilmaga nom bering");
      inputRef.current?.focus();
      return;
    }
    setBusy(true);
    await onConfirm(v);
  }

  return (
    <Modal
      open
      title="Qurilmaga nom bering"
      subtitle={`${row.user.name} - ${row.device}`}
      size="sm"
      onClose={onClose}
      onSubmit={submit}
      busy={busy}
      footer={
        <>
          {error && (
            <p role="alert" className="mr-auto self-center text-sm text-danger">
              {error}
            </p>
          )}
          <button type="button" className="btn-soft" onClick={onClose} disabled={busy}>
            Bekor qilish
          </button>
          <button type="submit" className="btn-primary" disabled={busy} aria-busy={busy}>
            Nomlab tasdiqlash
          </button>
        </>
      }
    >
      <label htmlFor={id} className="block text-[11px] font-bold text-ink-soft mb-1">
        Qurilma nomi
      </label>
      <input
        id={id}
        ref={inputRef}
        value={name}
        onChange={(e) => {
          setName(e.target.value);
          setError("");
        }}
        onFocus={(e) => e.currentTarget.select()}
        maxLength={80}
        autoFocus
        autoComplete="off"
        className={inputClass}
        placeholder="Masalan: ofis kompyuteri"
      />
      <p className="text-[11px] text-ink-soft mt-1">Nom jurnalda va ro&apos;yxatda shu qurilmani tanish uchun kerak.</p>
    </Modal>
  );
}
