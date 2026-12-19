"use client";

import { useEffect, useState } from "react";
import { CalendarClock } from "lucide-react";
import { PILL, secApi } from "@/components/security/labels";
import { toast } from "@/components/toast";

interface Config {
  enabled: boolean;
  hour: number;
  reporterIds: string[];
}
interface Payload {
  config: Config;
  users: { id: string; name: string; telegramLinked: boolean }[];
}

/** OS-126: kunlik hisobot sozlamasi - soat, yoqish/o'chirish, kim hisobot topshiradi. */
export default function DailyReportSettings({ canWrite }: { canWrite: boolean }) {
  const [data, setData] = useState<Payload | null>(null);
  const [cfg, setCfg] = useState<Config | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stop = false;
    void secApi<Payload>("/api/sozlamalar/kunlik-hisobot").then((r) => {
      if (stop) return;
      if (r.ok) {
        setData(r.data);
        setCfg(r.data.config);
      } else setError(r.error);
    });
    return () => {
      stop = true;
    };
  }, []);

  async function save() {
    if (!cfg || saving) return;
    setSaving(true);
    setError(null);
    const r = await secApi<Payload>("/api/sozlamalar/kunlik-hisobot", { method: "PUT", body: JSON.stringify(cfg) });
    setSaving(false);
    if (!r.ok) return setError(r.error);
    setData(r.data);
    setCfg(r.data.config);
    toast.success("Kunlik hisobot sozlamasi saqlandi");
  }

  if (!data || !cfg) return error ? <p className="text-[13px] text-danger mb-4" role="alert">{error}</p> : null;
  const toggle = (id: string) => setCfg({ ...cfg, reporterIds: cfg.reporterIds.includes(id) ? cfg.reporterIds.filter((x) => x !== id) : [...cfg.reporterIds, id] });

  return (
    <section className="panel p-5 mt-4" data-section="daily-report-settings">
      <header className="flex flex-wrap items-center gap-3 mb-3">
        <span className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 grid place-items-center">
          <CalendarClock size={16} />
        </span>
        <div className="flex-1 min-w-[200px]">
          <h2 className="text-[15px] font-bold">Kunlik hisobot</h2>
          <p className="text-[12px] text-ink-soft">
            Xodimlar kun oxirida botga «Hisobot. Savdo ..., kassa ..., minus ..., qarz ..., qoldiq ...» yuboradi. Belgilangan soatdan keyin rahbarga umumiy xulosa ketadi (tashqi cron /api/cron/daily-report ni chaqirganda, kuniga bir marta).
          </p>
        </div>
        <span className={cfg.enabled ? PILL.ok : PILL.neutral}>{cfg.enabled ? "Yoqilgan" : "O'chirilgan"}</span>
      </header>
      <div className="flex flex-wrap items-center gap-4 mb-3">
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={cfg.enabled} disabled={!canWrite} onChange={(e) => setCfg({ ...cfg, enabled: e.target.checked })} />
          Yuborish yoqilgan
        </label>
        <label className="flex items-center gap-2 text-[13px]">
          Soat (Toshkent)
          <select className="input w-24" value={cfg.hour} disabled={!canWrite} onChange={(e) => setCfg({ ...cfg, hour: Number(e.target.value) })}>
            {Array.from({ length: 24 }, (_, h) => (
              <option key={h} value={h}>
                {String(h).padStart(2, "0")}:00
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="text-[13px] font-semibold mb-1.5">Hisobot topshiradigan xodimlar</p>
      <div className="grid sm:grid-cols-2 gap-1.5 mb-3">
        {data.users.map((u) => (
          <label key={u.id} className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" checked={cfg.reporterIds.includes(u.id)} disabled={!canWrite} onChange={() => toggle(u.id)} />
            {u.name}
            {!u.telegramLinked && <span className="text-ink-soft">(Telegram ulanmagan)</span>}
          </label>
        ))}
      </div>
      {error && (
        <p className="text-[12px] text-danger mb-2" role="alert">
          {error}
        </p>
      )}
      {canWrite && (
        <button type="button" className="btn-primary" disabled={saving} onClick={save}>
          {saving ? "Saqlanmoqda..." : "Saqlash"}
        </button>
      )}
    </section>
  );
}
