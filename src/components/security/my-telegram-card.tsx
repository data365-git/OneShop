"use client";

import { useEffect, useState } from "react";
import { Send } from "lucide-react";
import { PILL, secApi } from "./labels";

interface Status {
  required: boolean;
  linked: boolean;
  linkedAt: string | null;
  botConfigured: boolean;
}

/** Profil: kirish kodlari uchun o'z Telegramini ulash (bir martalik havola) */
export default function MyTelegramCard() {
  const [status, setStatus] = useState<Status | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let stop = false;
    void secApi<Status>("/api/security/my-telegram").then((r) => {
      if (r.ok && !stop) setStatus(r.data);
    });
    return () => {
      stop = true;
    };
  }, []);

  async function createLink() {
    setBusy(true);
    setError(null);
    const r = await secApi<{ linkUrl: string }>("/api/security/my-telegram", { method: "POST" });
    setBusy(false);
    if (!r.ok) setError(r.error);
    else setLink(r.data.linkUrl);
  }

  if (!status || !status.botConfigured) return null;

  return (
    <div className="panel p-5 mb-4" data-section="my-telegram">
      <div className="flex flex-wrap items-center gap-3">
        <span className="w-8 h-8 shrink-0 rounded-xl bg-blue-50 text-blue-600 grid place-items-center">
          <Send size={16} />
        </span>
        <div className="flex-1 min-w-[200px]">
          <p className="text-[15px] font-bold">Telegram (kirish kodlari)</p>
          <p className="text-[12px] text-ink-soft">
            {status.required ? "Tizimga kirishda kod @mardonbek_2fa_bot orqali keladi." : "Hozir sizdan kod so'ralmaydi, lekin oldindan ulab qo'yish mumkin."}
          </p>
        </div>
        {status.linked ? (
          <span className={PILL.ok}>Ulangan</span>
        ) : link ? (
          <a href={link} target="_blank" rel="noopener noreferrer" className="btn-primary">
            Botni ochish va ulash
          </a>
        ) : (
          <button type="button" className="btn-primary" disabled={busy} onClick={createLink}>
            Telegramni ulash
          </button>
        )}
      </div>
      {link && !status.linked && <p className="mt-2 text-[12px] text-ink-soft">Havola bir martalik, 10 daqiqa amal qiladi. Ulangach sahifani yangilang.</p>}
      {error && (
        <p className="mt-2 text-[12px] text-danger" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
