"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { History, Loader2 } from "lucide-react";
import DatePicker from "@/components/date-picker";
import Select from "@/components/select";
import { EVENT_LABELS, describeDetail, fmtDateTime, fmtIp, secApi } from "./labels";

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
  const uid = useId();
  // Eskirgan javob yangisini bosib ketmasin
  const abortRef = useRef<AbortController | null>(null);
  const rangeBad = !!from && !!to && from > to;
  const hasFilters = !!(userId || type || from || to);

  const fetchPage = useCallback(
    async (before: string | null) => {
      abortRef.current?.abort();
      const ctl = new AbortController();
      abortRef.current = ctl;
      setLoading(true);
      const q = new URLSearchParams({ limit: "50" });
      if (userId) q.set("userId", userId);
      if (type) q.set("type", type);
      if (from) q.set("from", from);
      if (to) q.set("to", to);
      if (before) q.set("before", before);
      const r = await secApi<{ events: EventRow[]; nextCursor: string | null }>(`/api/security/events?${q}`, { signal: ctl.signal });
      if (ctl.signal.aborted) return;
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
    if (rangeBad) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- filtr o'zgarsa qayta yuklash
    void fetchPage(null);
    return () => abortRef.current?.abort();
  }, [fetchPage, rangeBad]);

  return (
    <section className="panel p-5" data-section="journal">
      <header className="flex items-start gap-3 mb-4">
        <span className="w-8 h-8 shrink-0 rounded-xl bg-blue-50 text-blue-600 grid place-items-center">
          <History size={16} aria-hidden />
        </span>
        <div>
          <h2 className="text-[15px] font-bold">Kirishlar va xavfsizlik jurnali</h2>
          <p className="text-[12px] text-ink-soft mt-0.5">Kodlar va parollar hech qachon yozilmaydi.</p>
        </div>
      </header>
      <div className="mb-3 grid grid-cols-2 lg:grid-cols-4 gap-2">
        <div>
          <label htmlFor={`${uid}-user`} className={LABEL}>Xodim</label>
          <Select
            id={`${uid}-user`}
            value={userId}
            onChange={setUserId}
            options={[{ value: "", label: "Barcha xodimlar" }, ...staff.map((u) => ({ value: u.id, label: u.name }))]}
          />
        </div>
        <div>
          <label htmlFor={`${uid}-type`} className={LABEL}>Hodisa</label>
          <Select
            id={`${uid}-type`}
            value={type}
            onChange={setType}
            options={[{ value: "", label: "Barcha hodisalar" }, ...Object.entries(EVENT_LABELS).map(([k, v]) => ({ value: k, label: v }))]}
          />
        </div>
        <div>
          <label htmlFor={`${uid}-from`} className={LABEL}>Dan</label>
          <DatePicker id={`${uid}-from`} value={from} onChange={setFrom} placeholder="Boshlanish sanasi" />
        </div>
        <div>
          <label htmlFor={`${uid}-to`} className={LABEL}>Gacha</label>
          <DatePicker id={`${uid}-to`} value={to} onChange={setTo} placeholder="Tugash sanasi" />
        </div>
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-3 min-h-6">
        {hasFilters && (
          <button
            type="button"
            className="text-[13px] font-semibold text-primary hover:underline"
            onClick={() => {
              setUserId("");
              setType("");
              setFrom("");
              setTo("");
            }}
          >
            Filtrlarni tozalash
          </button>
        )}
        {loading && rows !== null && (
          <span role="status" className="inline-flex items-center gap-1.5 text-[12px] text-ink-soft">
            <Loader2 size={13} className="animate-spin" aria-hidden /> Yangilanmoqda…
          </span>
        )}
        {rangeBad && (
          <p role="alert" className="text-sm text-danger">
            Boshlanish sanasi tugash sanasidan keyin bo&apos;lishi mumkin emas.
          </p>
        )}
      </div>
      {error && (
        <p role="alert" className="mb-3 text-sm text-danger">
          {error}
        </p>
      )}
      {rows === null ? (
        <p className="text-sm text-ink-soft">Yuklanmoqda…</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-ink-soft">{hasFilters ? "Tanlangan filtr bo'yicha hodisa yo'q." : "Hodisa yo'q."}</p>
      ) : (
        <div className={`overflow-x-auto transition-opacity ${loading ? "opacity-50" : ""}`} aria-busy={loading}>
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
                    {r.ip && <span className="block text-[12px] text-ink-soft">{fmtIp(r.ip)}</span>}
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
          <button type="button" className="btn-soft" disabled={loading} aria-busy={loading} onClick={() => fetchPage(cursor)}>
            Yana yuklash
          </button>
        </div>
      )}
    </section>
  );
}
