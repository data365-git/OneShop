"use client";

import { useCallback, useEffect, useState } from "react";
import { History } from "lucide-react";
import { inputClass } from "@/components/finance/ui";
import { EVENT_LABELS, describeDetail, fmtDateTime, secApi } from "./labels";

interface EventRow {
  id: string;
  type: string;
  user: { id: string; name: string; username: string } | null;
  ip: string | null;
  place: string | null;
  device: string | null;
  detail: Record<string, unknown> | null;
  createdAt: string;
}

const LABEL = "block text-[11px] font-bold text-ink-soft mb-1";

/** Kirishlar va xavfsizlik jurnali (filtrlar: xodim, hodisa, sana) */
export default function SecurityJournal({ staff }: { staff: { id: string; name: string }[] }) {
  const [userId, setUserId] = useState("");
  const [type, setType] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [rows, setRows] = useState<EventRow[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchPage = useCallback(
    async (before: string | null) => {
      setLoading(true);
      const q = new URLSearchParams({ limit: "50" });
      if (userId) q.set("userId", userId);
      if (type) q.set("type", type);
      if (from) q.set("from", from);
      if (to) q.set("to", to);
      if (before) q.set("before", before);
      const r = await secApi<{ events: EventRow[]; nextCursor: string | null }>(`/api/security/events?${q}`);
      setLoading(false);
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setError(null);
      setRows((prev) => (before ? [...(prev ?? []), ...r.data.events] : r.data.events));
      setCursor(r.data.nextCursor);
    },
    [userId, type, from, to],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- filtr o'zgarsa qayta yuklash
    void fetchPage(null);
  }, [fetchPage]);

  return (
    <section className="panel p-5" data-section="journal">
      <header className="flex items-start gap-3 mb-4">
        <span className="w-8 h-8 shrink-0 rounded-xl bg-blue-50 text-blue-600 grid place-items-center">
          <History size={16} />
        </span>
        <div>
          <h2 className="text-[15px] font-bold">Kirishlar va xavfsizlik jurnali</h2>
          <p className="text-[12px] text-ink-soft mt-0.5">Kodlar va parollar hech qachon yozilmaydi.</p>
        </div>
      </header>
      <div className="mb-3 grid grid-cols-2 lg:grid-cols-4 gap-2">
        <label className="block">
          <span className={LABEL}>Xodim</span>
          <select value={userId} onChange={(e) => setUserId(e.target.value)} aria-label="Xodim" className={inputClass}>
            <option value="">Barcha xodimlar</option>
            {staff.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={LABEL}>Hodisa</span>
          <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Hodisa" className={inputClass}>
            <option value="">Barcha hodisalar</option>
            {Object.entries(EVENT_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={LABEL}>Dan</span>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={inputClass} />
        </label>
        <label className="block">
          <span className={LABEL}>Gacha</span>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={inputClass} />
        </label>
      </div>
      {error && <p className="mb-3 text-sm text-danger">{error}</p>}
      {rows === null ? (
        <p className="text-sm text-ink-soft">Yuklanmoqda...</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-ink-soft">Hodisa yo&apos;q.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-[13px]">
            <thead className="text-[11px] text-ink-soft">
              <tr>
                <th className="py-1.5 pr-3 font-bold">Vaqt</th>
                <th className="py-1.5 pr-3 font-bold">Xodim</th>
                <th className="py-1.5 pr-3 font-bold">Hodisa</th>
                <th className="py-1.5 pr-3 font-bold">Joy va IP</th>
                <th className="py-1.5 font-bold">Qurilma</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-border align-top" data-event-type={r.type}>
                  <td className="whitespace-nowrap py-1.5 pr-3 tabular-nums">{fmtDateTime(r.createdAt)}</td>
                  <td className="py-1.5 pr-3">{r.user?.name ?? <span className="text-ink-soft">Noma&apos;lum</span>}</td>
                  <td className="py-1.5 pr-3">
                    <span className="font-semibold">{EVENT_LABELS[r.type] ?? r.type}</span>
                    {describeDetail(r.detail) && <span className="block text-[12px] text-ink-soft">{describeDetail(r.detail)}</span>}
                  </td>
                  <td className="py-1.5 pr-3">
                    {r.place ?? ""}
                    {r.ip && <span className="block text-[12px] text-ink-soft">{r.ip}</span>}
                  </td>
                  <td className="py-1.5">{r.device ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {cursor && (
        <div className="mt-3 flex justify-center">
          <button type="button" className="btn-soft" disabled={loading} onClick={() => fetchPage(cursor)}>
            {loading ? "Yuklanmoqda..." : "Yana yuklash"}
          </button>
        </div>
      )}
    </section>
  );
}
