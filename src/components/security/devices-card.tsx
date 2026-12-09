"use client";

import { useCallback, useEffect, useState } from "react";
import { MonitorSmartphone } from "lucide-react";
import { inputClass } from "@/components/finance/ui";
import { useDialog } from "@/components/use-dialog";
import { PILL, fmtDateTime, secApi, type PillVariant } from "./labels";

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

const STATUS: Record<DeviceRow["status"], { label: string; variant: PillVariant }> = {
  pending: { label: "Tasdiqlanmagan", variant: "warn" },
  approved: { label: "Tasdiqlangan", variant: "ok" },
  blocked: { label: "Bloklangan", variant: "bad" },
};

/** Xodimlar qurilmalari: nom berib tasdiqlash yoki bloklash (shu brauzerdan hamma so'rov rad etiladi) */
export default function DevicesCard() {
  const { confirm, Dialog } = useDialog();
  const [rows, setRows] = useState<DeviceRow[] | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);

  const load = useCallback(async () => {
    const r = await secApi<{ devices: DeviceRow[] }>("/api/security/devices");
    if (!r.ok) {
      setMsg({ text: r.error, bad: true });
      return;
    }
    setRows(r.data.devices);
    setNames(Object.fromEntries(r.data.devices.map((d) => [d.id, d.name ?? ""])));
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- birinchi yuklash
    void load();
  }, [load]);

  async function patch(row: DeviceRow, status?: DeviceRow["status"]) {
    if (status === "blocked") {
      const ok = await confirm(
        `${row.user.name} uchun bu qurilma (${row.device}) bloklansinmi? Shu qurilmadan barcha so'rovlar rad etiladi.`,
        { danger: true },
      );
      if (!ok) return;
    }
    setBusy(row.id);
    setMsg(null);
    const r = await secApi(`/api/security/devices/${row.id}`, {
      method: "PATCH",
      body: JSON.stringify({ name: names[row.id] ?? "", ...(status ? { status } : {}) }),
    });
    setBusy(null);
    if (!r.ok) {
      setMsg({ text: r.error, bad: true });
      return;
    }
    setMsg({ text: status === "blocked" ? "Qurilma bloklandi" : status === "approved" ? "Qurilma tasdiqlandi" : "Saqlandi" });
    await load();
  }

  return (
    <section className="panel p-5" data-section="devices">
      {Dialog}
      <header className="flex items-start gap-3 mb-4">
        <span className="w-8 h-8 shrink-0 rounded-xl bg-blue-50 text-blue-600 grid place-items-center">
          <MonitorSmartphone size={16} />
        </span>
        <div>
          <h2 className="text-[15px] font-bold">Qurilmalar</h2>
          <p className="text-[12px] text-ink-soft mt-0.5">
            Har bir brauzer alohida qurilma. Yangisiga nom bering va tasdiqlang; begona bo&apos;lsa bloklang.
          </p>
        </div>
      </header>
      {msg && <p className={`mb-3 text-sm ${msg.bad ? "text-danger" : "text-success"}`}>{msg.text}</p>}
      {rows === null ? (
        <p className="text-sm text-ink-soft">Yuklanmoqda...</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-ink-soft">Hali qurilma yo&apos;q.</p>
      ) : (
        <div className="grid gap-2">
          {rows.map((d) => (
            <div key={d.id} className="grid gap-2 rounded-xl border border-border bg-panel-2 px-3 py-2.5" data-device={d.id}>
              <div className="flex flex-wrap items-center gap-2 text-[13px]">
                <b>{d.user.name}</b>
                <span className="text-ink-soft">{d.device}</span>
                <span className={PILL[STATUS[d.status].variant]}>{STATUS[d.status].label}</span>
                <span className="ml-auto text-[12px] text-ink-soft">
                  Oxirgi: {fmtDateTime(d.lastSeenAt)}
                  {d.lastIp ? ` · IP ${d.lastIp}` : ""}
                </span>
              </div>
              {d.sharedWith.length > 0 && (
                <p className="text-[12px] text-warning">Shu brauzerdan yana kirgan: {d.sharedWith.join(", ")}</p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={names[d.id] ?? ""}
                  onChange={(e) => setNames((n) => ({ ...n, [d.id]: e.target.value }))}
                  placeholder="Qurilma nomi (masalan, ofis kompyuteri)"
                  aria-label="Qurilma nomi"
                  className={`${inputClass} max-w-[280px] !py-2`}
                />
                {d.status !== "approved" && (
                  <button type="button" className="btn-primary" disabled={busy === d.id} onClick={() => patch(d, "approved")}>
                    Tasdiqlash
                  </button>
                )}
                {d.status === "approved" && (names[d.id] ?? "") !== (d.name ?? "") && (
                  <button type="button" className="btn-soft" disabled={busy === d.id} onClick={() => patch(d)}>
                    Nomni saqlash
                  </button>
                )}
                {d.status !== "blocked" && (
                  <button type="button" className="btn-danger" disabled={busy === d.id} onClick={() => patch(d, "blocked")}>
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
          ))}
        </div>
      )}
    </section>
  );
}
