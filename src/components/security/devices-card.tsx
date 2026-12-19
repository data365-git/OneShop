"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MonitorSmartphone } from "lucide-react";
import { toast } from "@/components/toast";
import { useDialog } from "@/components/use-dialog";
import { PILL, fmtDateTime, fmtIp, secApi, type PillVariant } from "./labels";

interface DeviceRow {
  id: string;
  user: { id: string; name: string };
  name: string | null;
  status: "pending" | "approved" | "blocked";
  device: string;
  lastIp: string | null;
  place: string;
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
const ORDER: Record<Status, number> = { pending: 0, blocked: 1, approved: 2 };

/** Bir xodimning bir xil qurilmasi (brauzer+tizim, holat) bitta qator: takrorlar yig'iladi */
interface Group {
  key: string;
  user: DeviceRow["user"];
  device: string;
  status: Status;
  rows: DeviceRow[];
  last: DeviceRow;
}

/** Nom berilmagan qurilmaga avtomatik nom: brauzer va tizim ("Edge, Windows") */
const autoName = (d: DeviceRow) => (d.name?.trim() || d.device || "Qurilma").slice(0, 80);

/**
 * Xodimlar qurilmalari (rahbar uchun, ortiqcha narsasiz): qurilma, joy, vaqt,
 * holat va 2 ta tugma - Tasdiqlash / Bloklash. Nom so'ralmaydi (avtomatik).
 */
export default function DevicesCard() {
  const { confirm, Dialog } = useDialog();
  const [rows, setRows] = useState<DeviceRow[] | null>(null);
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [loadError, setLoadError] = useState<string | null>(null);
  const busyRef = useRef(false);

  const load = useCallback(async () => {
    const r = await secApi<{ devices: DeviceRow[] }>("/api/security/devices");
    if (!r.ok) {
      setLoadError(r.error);
      return;
    }
    setLoadError(null);
    setRows(r.data.devices);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- birinchi yuklash
    void load();
  }, [load]);

  const groups = useMemo<Group[]>(() => {
    const m = new Map<string, Group>();
    for (const d of rows ?? []) {
      const key = `${d.user.id}|${d.device}|${d.status}`;
      const g = m.get(key);
      if (g) {
        g.rows.push(d);
        if (d.lastSeenAt > g.last.lastSeenAt) g.last = d;
      } else m.set(key, { key, user: d.user, device: d.device, status: d.status, rows: [d], last: d });
    }
    return [...m.values()].sort(
      (a, b) => ORDER[a.status] - ORDER[b.status] || (a.last.lastSeenAt < b.last.lastSeenAt ? 1 : -1),
    );
  }, [rows]);

  const pending = groups.filter((g) => g.status === "pending");

  /** Guruhdagi hamma qurilmani yangilaydi; nechtasi bo'ldi - qaytaradi */
  async function apply(targets: Group[], status: "approved" | "blocked") {
    let ok = 0;
    let firstError = "";
    for (const g of targets) {
      for (const d of g.rows) {
        const r = await secApi(`/api/security/devices/${d.id}`, {
          method: "PATCH",
          body: JSON.stringify({ name: autoName(d), status }),
        });
        if (r.ok) ok += 1;
        else firstError ||= `${g.user.name}: ${r.error}`;
      }
    }
    return { ok, firstError };
  }

  async function act(targets: Group[], status: "approved" | "blocked") {
    if (targets.length === 0 || busyRef.current) return;
    if (status === "blocked") {
      const g = targets[0]!;
      const yes = await confirm(`${g.user.name}: ${g.device} bloklansinmi? Shu qurilmadan barcha so'rovlar rad etiladi.`, {
        danger: true,
        title: "Qurilmani bloklash",
        confirmLabel: "Bloklash",
      });
      if (!yes) return;
    }
    busyRef.current = true;
    setBusy(new Set(targets.map((g) => g.key)));
    const { ok, firstError } = await apply(targets, status);
    busyRef.current = false;
    setBusy(new Set());
    if (ok) toast.success(status === "blocked" ? "Qurilma bloklandi" : "Qurilma tasdiqlandi");
    if (firstError) toast.error(firstError);
    await load();
  }

  return (
    <section className="panel p-5" data-section="devices">
      {Dialog}
      <header className="flex flex-wrap items-center gap-3 mb-4">
        <span className="w-8 h-8 shrink-0 rounded-xl bg-blue-50 text-blue-600 grid place-items-center">
          <MonitorSmartphone size={16} aria-hidden />
        </span>
        <h2 className="text-[15px] font-bold">Qurilmalar</h2>
        {pending.length > 0 && (
          <button
            type="button"
            className="btn-primary ml-auto"
            disabled={busy.size > 0}
            aria-busy={busy.size > 0}
            onClick={() => void act(pending, "approved")}
          >
            Hammasini tasdiqlash ({pending.length})
          </button>
        )}
      </header>
      {loadError && (
        <p role="alert" className="mb-3 text-sm text-danger">
          {loadError}
        </p>
      )}
      {rows === null ? (
        <p className="text-sm text-ink-soft">Yuklanmoqda…</p>
      ) : groups.length === 0 ? (
        <p className="text-sm text-ink-soft">Hali qurilma yo&apos;q.</p>
      ) : (
        <ul className="divide-y divide-border" data-list="devices">
          {groups.map((g) => {
            const isBusy = busy.has(g.key);
            return (
              <li key={g.key} className="py-3 grid gap-2 sm:grid-cols-[1fr_auto] sm:items-center" data-device-group={g.key} aria-busy={isBusy || undefined}>
                <div className="min-w-0">
                  <p className="text-[14px] font-semibold flex flex-wrap items-center gap-2">
                    {g.user.name}
                    <span className={PILL[STATUS[g.status].variant]}>{STATUS[g.status].label}</span>
                  </p>
                  <p className="text-[13px] text-ink-soft">
                    {g.last.name?.trim() || g.device}
                    {g.rows.length > 1 ? ` (${g.rows.length} marta)` : ""}
                    {" · "}
                    {g.last.place}
                    {g.last.lastIp && g.last.place !== "Mahalliy tarmoq" ? ` · IP ${fmtIp(g.last.lastIp)}` : ""}
                    {" · "}
                    {fmtDateTime(g.last.lastSeenAt)}
                  </p>
                  {g.last.sharedWith.length > 0 && (
                    <p className="text-[12px] text-warning">Shu brauzerdan yana kirgan: {g.last.sharedWith.join(", ")}</p>
                  )}
                </div>
                <div className="flex gap-2">
                  {g.status !== "approved" && (
                    <button type="button" className="btn-primary min-h-10" disabled={isBusy} onClick={() => void act([g], "approved")}>
                      {g.status === "blocked" ? "Blokdan chiqarish" : "Tasdiqlash"}
                    </button>
                  )}
                  {g.status !== "blocked" && (
                    <button type="button" className="btn-danger min-h-10" disabled={isBusy} onClick={() => void act([g], "blocked")}>
                      Bloklash
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <p className="text-[11px] text-ink-soft mt-4">Joy IP manzil bo&apos;yicha taxminiy aniqlanadi (davlat, shahar emas). VPN yoki mobil tarmoqda boshqa joy chiqishi mumkin.</p>
    </section>
  );
}
