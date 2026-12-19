"use client";

import { useEffect, useState } from "react";
import { Send, Check, X } from "lucide-react";
import { toast } from "@/components/toast";

interface WebhookInfo {
  url?: string;
  has_custom_certificate?: boolean;
  pending_update_count?: number;
  last_error_date?: number;
  last_error_message?: string;
}

interface Props {
  configured: boolean;
  /** settings.write bo'lmasa - holat o'qilmaydi va tugma ko'rsatilmaydi */
  canWrite?: boolean;
}

export default function TelegramSetup({ configured, canWrite = false }: Props) {
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [info, setInfo] = useState<WebhookInfo | null>(null);
  const [phone, setPhone] = useState("");
  const [savingPhone, setSavingPhone] = useState(false);
  const [phoneErr, setPhoneErr] = useState<string | null>(null);
  // Webhook holati sahifa ochilganda serverdan olinadi (aks holda har safar "o'rnatilmagan" ko'rinardi)
  const [checking, setChecking] = useState(configured && canWrite);

  useEffect(() => {
    if (!configured || !canWrite) return;
    let alive = true;
    fetch("/api/telegram/setup")
      .then((r) => r.json())
      .then((d) => {
        if (!alive) return;
        if (d?.ok) {
          setInfo(d.data?.webhook ?? null);
          setPhone(d.data?.officePhone ?? "");
        }
        else setErr(d?.error?.message ?? "Webhook holatini o'qib bo'lmadi");
      })
      .catch(() => alive && setErr("Webhook holatini o'qib bo'lmadi - tarmoq xatosi"))
      .finally(() => alive && setChecking(false));
    return () => {
      alive = false;
    };
  }, [configured, canWrite]);

  async function setup() {
    setLoading(true);
    setMsg(null);
    setErr(null);
    try {
      const res = await fetch("/api/telegram/setup", { method: "POST" });
      const d = await res.json().catch(() => null);
      if (!d?.ok) return setErr(d?.error?.message ?? "Webhook o'rnatilmadi");
      setMsg("Webhook o'rnatildi");
      toast.success("Telegram webhook o'rnatildi");
      setInfo(d.data.info);
    } catch {
      setErr("Tarmoq xatosi - aloqani tekshirib qaytadan urinib ko'ring");
    } finally {
      setLoading(false);
    }
  }

  async function savePhone(e: React.FormEvent) {
    e.preventDefault();
    setSavingPhone(true);
    setPhoneErr(null);
    try {
      const res = await fetch("/api/telegram/setup", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ officePhone: phone }),
      });
      const d = await res.json().catch(() => null);
      if (!d?.ok) return setPhoneErr(d?.error?.message ?? "Saqlanmadi");
      setPhone(d.data.officePhone ?? "");
      toast.success("Bosh ofis telefoni saqlandi");
    } catch {
      setPhoneErr("Tarmoq xatosi - qaytadan urinib ko'ring");
    } finally {
      setSavingPhone(false);
    }
  }

  if (!configured) {
    return (
      <div className="alert-strip">
        <X size={16} className="shrink-0" aria-hidden />
        <div>
          <p className="text-[13px] font-semibold">Telegram bot hali ulanmagan</p>
          <p className="text-xs mt-0.5 opacity-80">Botni ulash uchun tizim administratoriga murojaat qiling - u bot kalitini server sozlamalariga qo&apos;shadi.</p>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 dark:bg-emerald-500/10 dark:border-emerald-500/30 mb-3">
        <p className="text-sm font-semibold text-success flex items-center gap-2">
          <Check size={16} aria-hidden /> Token o&apos;rnatilgan
        </p>
      </div>

      {!canWrite ? (
        <p className="text-sm text-ink-soft mb-3">Webhook holatini ko&apos;rish va o&apos;rnatish uchun sozlamalarni o&apos;zgartirish ruxsati kerak.</p>
      ) : checking ? (
        <p className="text-sm text-ink-soft mb-3">Webhook holati tekshirilmoqda…</p>
      ) : info?.url ? (
        <div className="p-3 rounded-xl bg-panel-2 border border-border space-y-1 text-[13px] mb-3">
          <div className="flex justify-between gap-3">
            <span className="text-ink-soft">Webhook URL:</span>
            <code className="font-mono text-xs break-all text-right">{info.url}</code>
          </div>
          <div className="flex justify-between">
            <span className="text-ink-soft">Kutayotgan update&apos;lar:</span>
            <b>{info.pending_update_count ?? 0}</b>
          </div>
          {info.last_error_message && (
            <div className="mt-2 p-2 rounded bg-rose-50 text-danger text-xs">
              Oxirgi xato{info.last_error_date ? ` (${new Date(info.last_error_date * 1000).toLocaleString("ru-RU")})` : ""}: {info.last_error_message}
            </div>
          )}
        </div>
      ) : (
        <p className="text-sm text-ink-soft mb-3">Webhook hali o&apos;rnatilmagan. Botni ishga tushirish uchun quyidagi tugmani bosing.</p>
      )}

      {canWrite && (
        <button type="button" onClick={setup} disabled={loading || checking} aria-busy={loading} className="btn-soft disabled:opacity-50">
          <Send size={14} aria-hidden />
          {loading ? "Yuborilmoqda…" : info?.url ? "Webhook'ni yangilash" : "Webhook o'rnatish"}
        </button>
      )}
      {msg && <span role="status" className="ml-3 text-sm text-success">{msg}</span>}
      {err && <p role="alert" className="mt-2 text-sm text-danger">{err}</p>}

      {canWrite && !checking && (
        <form onSubmit={savePhone} className="mt-5 pt-4 border-t border-border">
          <label htmlFor="office-phone" className="block text-[13px] font-semibold mb-1">
            Bosh ofis telefoni
          </label>
          <p className="text-xs text-ink-soft mb-2">
            Botda «Menejer bilan bog&apos;lanish» bosilganda va chekda ko&apos;rinadi. Bo&apos;sh bo&apos;lsa, bot savolni shu yerga yozishni taklif qiladi.
          </p>
          <div className="flex gap-2 max-w-sm">
            <input
              id="office-phone"
              type="tel"
              inputMode="tel"
              autoComplete="off"
              className="w-full px-3 py-2 rounded-xl border border-border bg-panel text-[13px] outline-none focus:border-primary"
              placeholder="+998 90 123 45 67"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              aria-invalid={!!phoneErr}
            />
            <button type="submit" disabled={savingPhone} aria-busy={savingPhone} className="btn-soft disabled:opacity-50">
              {savingPhone ? "Saqlanmoqda…" : "Saqlash"}
            </button>
          </div>
          {phoneErr && <p role="alert" className="mt-2 text-sm text-danger">{phoneErr}</p>}
        </form>
      )}

      <p className="text-xs text-ink-soft mt-4">
        <b>Sinov:</b> botga <code>/start</code> yozing va telefon raqamingizni yuboring. Agar siz bazada bor bo&apos;lsangiz (mijoz/ta&apos;minotchi/haydovchi
        sifatida) - sizni tanish qiladi va tegishli menyuni ko&apos;rsatadi.
      </p>
    </div>
  );
}
