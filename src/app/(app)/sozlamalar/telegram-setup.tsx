"use client";

import { useState } from "react";
import { Send, Check, X, Copy } from "lucide-react";

interface Props {
  configured: boolean;
  webhookInfo: {
    url?: string;
    has_custom_certificate?: boolean;
    pending_update_count?: number;
    last_error_date?: number;
    last_error_message?: string;
  } | null;
}

export default function TelegramSetup({ configured, webhookInfo }: Props) {
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [info, setInfo] = useState(webhookInfo);

  async function setup() {
    setLoading(true);
    setMsg(null);
    try {
      const res = await fetch("/api/telegram/setup", { method: "POST" });
      const d = await res.json();
      if (!d.ok) return setMsg(d.error?.message ?? "Xato");
      setMsg("✓ Webhook o'rnatildi");
      setInfo(d.data.info);
    } finally {
      setLoading(false);
    }
  }

  if (!configured) {
    return (
      <div className="alert-strip">
        <X size={16} className="shrink-0" />
        <div>
          <p className="text-[13px] font-semibold">Telegram bot hali ulanmagan</p>
          <p className="text-xs mt-0.5 opacity-80">Botni ulash uchun tizim administratoriga murojaat qiling - u bot kalitini server sozlamalariga qo&apos;shadi.</p>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 mb-3">
        <p className="text-sm font-semibold text-success flex items-center gap-2">
          <Check size={16} /> Token o'rnatilgan
        </p>
      </div>

      {info?.url ? (
        <div className="p-3 rounded-xl bg-panel-2 border border-border space-y-1 text-[13px] mb-3">
          <div className="flex justify-between">
            <span className="text-ink-soft">Webhook URL:</span>
            <code className="font-mono text-xs">{info.url}</code>
          </div>
          <div className="flex justify-between">
            <span className="text-ink-soft">Kutayotgan update'lar:</span>
            <b>{info.pending_update_count ?? 0}</b>
          </div>
          {info.last_error_message && (
            <div className="mt-2 p-2 rounded bg-danger-light/30 text-danger text-xs">
              Xato: {info.last_error_message}
            </div>
          )}
        </div>
      ) : (
        <p className="text-sm text-ink-soft mb-3">
          Webhook hali o'rnatilmagan. Botni ishga tushirish uchun quyidagi tugmani bosing.
        </p>
      )}

      <button
        onClick={setup}
        disabled={loading}
        className="btn-soft"
      >
        <Send size={14} />
        {loading ? "..." : info?.url ? "Webhook'ni yangilash" : "Webhook o'rnatish"}
      </button>
      {msg && <span className="ml-3 text-sm text-success">{msg}</span>}

      <p className="text-xs text-ink-soft mt-4">
        <b>Sinov:</b> botga <code>/start</code> yozing va telefon raqamingizni yuboring.
        Agar siz bazada bor bo'lsangiz (mijoz/ta'minotchi/haydovchi sifatida) - sizni tanish
        qiladi va tegishli menyuni ko'rsatadi.
      </p>
    </div>
  );
}
