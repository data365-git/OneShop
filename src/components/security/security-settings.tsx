"use client";

import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { inputClass } from "@/components/finance/ui";
import { toast } from "@/components/toast";
import { useDialog } from "@/components/use-dialog";
import { PILL, secApi } from "./labels";

type Mode = "off" | "pilot" | "all";

interface Settings {
  mode: Mode;
  pilotUserIds: string[];
  codeTtlMinutes: number;
  maxAttempts: number;
  lockMinutes: number;
  idleMinutes: number;
  foreignAlert: boolean;
  homeCountries: string[];
}

export interface StaffRow {
  id: string;
  name: string;
  username: string;
  role: string;
  isActive: boolean;
  linked: boolean;
  exempt: boolean;
}

export interface SecurityView {
  settings: Settings;
  bot: { configured: boolean; username: string };
  group: { configured: boolean };
  geo: { ready: boolean; edition: string };
  unlinkedStaff: number;
  staff: StaffRow[];
}

const MODES: { key: Mode; label: string; hint: string }[] = [
  { key: "all", label: "Hamma uchun", hint: "Rahbar va Bosh administratordan boshqa barcha xodimlar Telegram kodi bilan kiradi." },
  { key: "pilot", label: "Sinov: faqat tanlangan xodimlar", hint: "Kod faqat pastda tanlanganlardan so'raladi. Qolganlar faqat parol bilan kiradi." },
  { key: "off", label: "O'chiq", hint: "Hamma faqat login va parol bilan kiradi." },
];

const NUMBERS: { key: "codeTtlMinutes" | "maxAttempts" | "lockMinutes" | "idleMinutes"; label: string; min: number; max: number }[] = [
  { key: "codeTtlMinutes", label: "Kod amal qilish vaqti (daqiqa)", min: 1, max: 30 },
  { key: "maxAttempts", label: "Xato kod urinishlari", min: 1, max: 10 },
  { key: "lockMinutes", label: "Blok muddati (daqiqa)", min: 1, max: 1440 },
  { key: "idleMinutes", label: "Faolliksiz vaqt, keyin kod so'raladi (daqiqa)", min: 1, max: 10080 },
];

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-border bg-panel-2 px-3 py-2 text-[12px]">
      <div className="text-ink-soft mb-1">{label}</div>
      {children}
    </div>
  );
}

/** Sozlamalar > Xavfsizlik: rejim, raqamlar, chet davlat ogohlantirishi, sinov ro'yxati */
export default function SecuritySettings({ initial }: { initial: SecurityView }) {
  const [view, setView] = useState(initial);
  const [form, setForm] = useState<Settings>(initial.settings);
  const [countries, setCountries] = useState(initial.settings.homeCountries.join(", "));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { confirm, Dialog } = useDialog();

  async function save() {
    if (saving) return;
    // Bo'sh yoki chegaradan tashqari raqam jim "0" bo'lib ketmasin
    for (const n of NUMBERS) {
      const v = form[n.key];
      if (!Number.isFinite(v) || v < n.min || v > n.max) {
        setError(`${n.label}: ${n.min} dan ${n.max} gacha son kiriting`);
        return;
      }
    }
    if (form.mode !== view.settings.mode && (form.mode === "off" || form.mode === "all")) {
      const ok = await confirm(
        form.mode === "off"
          ? "Ikki bosqichli kirish o'chirilsinmi? Hamma faqat login va parol bilan kiradi."
          : "Rahbar va Bosh administratordan boshqa barcha xodimlar Telegram kodi bilan kiradigan bo'ladi. Telegrami ulanmaganlar kirishda botni ulaydi.",
        { danger: form.mode === "off", title: "Kirish rejimini o'zgartirish", confirmLabel: "O'zgartirish" },
      );
      if (!ok) return;
    }
    setSaving(true);
    setError(null);
    const r = await secApi<SecurityView>("/api/security/settings", {
      method: "PUT",
      body: JSON.stringify({ ...form, homeCountries: countries.split(/[\s,]+/).filter(Boolean) }),
    });
    setSaving(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setView(r.data);
    setForm(r.data.settings);
    setCountries(r.data.settings.homeCountries.join(", "));
    toast.success("Xavfsizlik sozlamalari saqlandi");
  }

  const togglePilot = (id: string) =>
    setForm((f) => ({
      ...f,
      pilotUserIds: f.pilotUserIds.includes(id) ? f.pilotUserIds.filter((x) => x !== id) : [...f.pilotUserIds, id],
    }));

  return (
    <section className="panel p-5" data-section="security-settings">
      <header className="flex items-start gap-3 mb-4">
        <span className="w-8 h-8 shrink-0 rounded-xl bg-blue-50 text-blue-600 grid place-items-center">
          <ShieldCheck size={16} aria-hidden />
        </span>
        <div>
          <h2 className="text-[15px] font-bold">Ikki bosqichli kirish (Telegram)</h2>
          <p className="text-[12px] text-ink-soft mt-0.5">Login va paroldan keyin @{view.bot.username} botiga kelgan kod so&apos;raladi.</p>
        </div>
      </header>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 mb-4">
        <Stat label="Bot">
          <span className={view.bot.configured ? PILL.ok : PILL.bad} data-stat="bot">
            {view.bot.configured ? `@${view.bot.username} - ulangan` : "Sozlanmagan"}
          </span>
        </Stat>
        <Stat label="Guruh (nusxa va ogohlantirish)">
          <span className={view.group.configured ? PILL.ok : PILL.neutral}>{view.group.configured ? "Ulangan" : "Yo'q"}</span>
        </Stat>
        <Stat label="Joylashuv bazasi">
          <span className={view.geo.ready ? PILL.ok : PILL.neutral}>{view.geo.ready ? "Tayyor" : "Tayyorlanmoqda"}</span>
        </Stat>
        <Stat label="Telegrami ulanmagan xodimlar">
          <span className="text-[15px] font-bold tabular-nums">{view.unlinkedStaff}</span>
        </Stat>
      </div>

      <div className="grid gap-2" role="radiogroup" aria-label="Rejim">
        {MODES.map((m) => (
          <label
            key={m.key}
            className={`flex cursor-pointer items-start gap-2.5 rounded-xl border px-3 py-2.5 ${form.mode === m.key ? "border-primary bg-accent-soft" : "border-border"}`}
          >
            <input
              type="radio"
              name="security-mode"
              value={m.key}
              checked={form.mode === m.key}
              onChange={() => setForm((f) => ({ ...f, mode: m.key }))}
              className="mt-0.5"
            />
            <span>
              <span className="block text-[13px] font-semibold">{m.label}</span>
              <span className="block text-[12px] text-ink-soft">{m.hint}</span>
            </span>
          </label>
        ))}
      </div>

      {form.mode === "pilot" && (
        <div className="mt-3 rounded-xl border border-border p-3" data-section="pilot-staff">
          <div className="mb-2 text-[12px] font-bold">Sinovdagi xodimlar ({form.pilotUserIds.length})</div>
          <div className="grid max-h-[260px] gap-1.5 overflow-y-auto">
            {view.staff
              .filter((u) => u.isActive)
              .map((u) => (
                <label key={u.id} className="flex flex-wrap items-center gap-2 text-[13px]">
                  <input type="checkbox" checked={form.pilotUserIds.includes(u.id)} onChange={() => togglePilot(u.id)} data-pilot={u.username} />
                  <span className="font-semibold">{u.name}</span>
                  <span className="text-ink-soft">@{u.username}</span>
                  <span className={u.linked ? PILL.ok : PILL.warn}>{u.linked ? "Telegram ulangan" : "Telegram ulanmagan"}</span>
                </label>
              ))}
          </div>
        </div>
      )}

      <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
        {NUMBERS.map((n) => (
          <label key={n.key} className="block">
            <span className="block text-[11px] font-bold text-ink-soft mb-1">{n.label}</span>
            <input
              type="number"
              inputMode="numeric"
              min={n.min}
              max={n.max}
              value={Number.isFinite(form[n.key]) ? String(form[n.key]) : ""}
              onChange={(e) => setForm((f) => ({ ...f, [n.key]: e.target.value === "" ? Number.NaN : Number(e.target.value) }))}
              className={inputClass}
            />
            <span className="block text-[11px] text-ink-soft mt-1">
              Ruxsat: {n.min} dan {n.max} gacha
            </span>
          </label>
        ))}
      </div>

      <div className="mt-4 grid gap-2 rounded-xl border border-border p-3">
        <label className="flex items-start gap-2.5 text-[13px]">
          <input
            type="checkbox"
            checked={form.foreignAlert}
            onChange={(e) => setForm((f) => ({ ...f, foreignAlert: e.target.checked }))}
            className="mt-0.5"
          />
          <span>
            <span className="block font-semibold">Chet davlatdan kirish: ogohlantirish</span>
            <span className="block text-[12px] text-ink-soft">
              Ruxsat etilgan davlatlardan tashqaridan kirilsa yoki urinilsa (VPN ham), guruhga va xodimning o&apos;ziga xabar boradi.
            </span>
          </span>
        </label>
        <label className="block">
          <span className="block text-[11px] font-bold text-ink-soft mb-1">Ruxsat etilgan davlatlar (kodlar, vergul bilan)</span>
          <input value={countries} onChange={(e) => setCountries(e.target.value)} placeholder="UZ" className={inputClass} />
        </label>
      </div>

      <p className="mt-3 text-[12px] text-ink-soft">
        Rahbar va Bosh administrator hech qachon kod so&apos;ralmaydi. Telegrami ulanmagan xodim kirishda bir martalik havola orqali botni
        ulaydi, keyin kod oladi.
      </p>

      {error && (
        <p className="mt-3 text-sm text-danger" role="alert">
          {error}
        </p>
      )}
      <div className="mt-4 flex justify-end">
        <button type="button" className="btn-primary" disabled={saving} aria-busy={saving} onClick={save}>
          Saqlash
        </button>
      </div>
      {Dialog}
    </section>
  );
}
