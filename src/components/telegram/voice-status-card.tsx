"use client";

import { useEffect, useState } from "react";
import { Mic } from "lucide-react";
import { PILL, secApi } from "@/components/security/labels";

interface Problem {
  code: string;
  text: string;
  fix: string;
}
interface UserStatus {
  userId: string;
  name: string;
  role: string;
  telegramLinked: boolean;
  voiceReady: boolean;
  problems: Problem[];
}
interface Data {
  me: UserStatus | null;
  leaders: UserStatus[] | null;
}

/** OS-068: "Telegram ulangan" holati va ovozli kiritish nima uchun ishlamayotgani (rahbar akkaunti ham). */
export default function VoiceStatusCard({ showLeaders = false }: { showLeaders?: boolean }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stop = false;
    void secApi<Data>(`/api/telegram/status${showLeaders ? "?leaders=1" : ""}`).then((r) => {
      if (stop) return;
      if (r.ok) setData(r.data);
      else setError(r.error);
    });
    return () => {
      stop = true;
    };
  }, [showLeaders]);

  if (error) {
    return (
      <div className="panel p-5 mb-4" data-section="voice-status">
        <p className="text-[13px] text-danger" role="alert">
          {error}
        </p>
      </div>
    );
  }
  if (!data?.me) return null;
  const me = data.me;
  // Hammaga umumiy muammolar (kalit yo'q) bir marta ko'rsatiladi, akkauntga xoslari - qatorda
  return (
    <div className="panel p-5 mb-4" data-section="voice-status">
      <div className="flex flex-wrap items-center gap-3">
        <span className="w-8 h-8 shrink-0 rounded-xl bg-blue-50 text-blue-600 grid place-items-center">
          <Mic size={16} />
        </span>
        <div className="flex-1 min-w-[200px]">
          <p className="text-[15px] font-bold">Telegram va ovozli kiritish</p>
          <p className="text-[12px] text-ink-soft">Botga ovoz yuborib kirim-chiqim yozish shu akkauntda ishlaydimi.</p>
        </div>
        <span className={me.telegramLinked ? PILL.ok : PILL.warn} data-testid="tg-linked">
          {me.telegramLinked ? "Telegram ulangan" : "Telegram ulanmagan"}
        </span>
        <span className={me.voiceReady ? PILL.ok : PILL.bad} data-testid="voice-ready">
          {me.voiceReady ? "Ovozli kiritish tayyor" : "Ovozli kiritish ishlamaydi"}
        </span>
      </div>
      {me.problems.length > 0 && (
        <ul className="mt-3 space-y-1.5 text-[13px]">
          {me.problems.map((p) => (
            <li key={p.code}>
              <span className="font-semibold">{p.text}</span> <span className="text-ink-soft">{p.fix}</span>
            </li>
          ))}
        </ul>
      )}
      {data.leaders && data.leaders.length > 0 && (
        <div className="mt-4 border-t border-border pt-3">
          <p className="text-[13px] font-semibold mb-2">Rahbar akkauntlari</p>
          <ul className="space-y-1.5">
            {data.leaders.map((l) => (
              <li key={l.userId} className="flex flex-wrap items-center gap-2 text-[13px]">
                <span className="min-w-[160px]">{l.name}</span>
                <span className={l.telegramLinked ? PILL.ok : PILL.warn}>{l.telegramLinked ? "Ulangan" : "Ulanmagan"}</span>
                {!l.telegramLinked && <span className="text-ink-soft">Profilida «Telegramni ulash» bosilmagan</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
