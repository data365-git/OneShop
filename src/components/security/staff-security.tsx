"use client";

import { useCallback, useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { useDialog } from "@/components/use-dialog";
import { PILL, fmtDateTime, secApi } from "./labels";

interface View {
  required: boolean;
  exempt: boolean;
  mode: string;
  linked: boolean;
  linkedAt: string | null;
  lockedUntil: string | null;
  permanent: boolean;
  lockReason: string | null;
  lastLogin: { at: string; ip: string | null; place: string | null } | null;
  activeSessions: number;
}

const ROW = "flex flex-wrap items-center gap-2";
const KEY = "w-[130px] shrink-0 text-ink-soft";

/** Xodim profili: Telegram, blok, Telegramni uzish va blokdan chiqarish (faqat rahbar) */
export default function StaffSecurity({ userId, name }: { userId: string; name: string }) {
  const { confirm, Dialog } = useDialog();
  const [view, setView] = useState<View | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);

  const load = useCallback(async () => {
    const r = await secApi<View>(`/api/users/${userId}/security`);
    if (r.ok) setView(r.data);
    else setMsg({ text: r.error, bad: true });
  }, [userId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- birinchi yuklash
    void load();
  }, [load]);

  async function act(kind: "unlink" | "unlock") {
    const ok = await confirm(
      kind === "unlink"
        ? `${name}ning Telegrami uzilsinmi? Barcha sessiyalari yopiladi, keyingi kirishda Telegramni qayta ulaydi.`
        : `${name} blokdan chiqarilsinmi?`,
      { danger: kind === "unlink" },
    );
    if (!ok) return;
    setBusy(true);
    setMsg(null);
    const r = await secApi<View>(kind === "unlink" ? `/api/users/${userId}/telegram` : `/api/users/${userId}/unlock`, {
      method: kind === "unlink" ? "DELETE" : "POST",
    });
    setBusy(false);
    if (!r.ok) {
      setMsg({ text: r.error, bad: true });
      return;
    }
    setView(r.data);
    setMsg({ text: kind === "unlink" ? "Telegram uzildi" : "Blokdan chiqarildi" });
  }

  return (
    <section className="panel p-5" data-section="staff-security">
      {Dialog}
      <h2 className="text-[15px] font-bold mb-3 inline-flex items-center gap-2">
        <ShieldCheck size={16} className="text-blue-600" /> Xavfsizlik
      </h2>
      {msg && <p className={`mb-2 text-sm ${msg.bad ? "text-danger" : "text-success"}`}>{msg.text}</p>}
      {!view ? (
        <p className="text-sm text-ink-soft">Yuklanmoqda...</p>
      ) : (
        <div className="grid gap-2 text-[13px]">
          <div className={ROW}>
            <span className={KEY}>Telegram (2FA bot)</span>
            {view.linked ? (
              <span className={PILL.ok}>Ulangan{view.linkedAt ? ` (${fmtDateTime(view.linkedAt)})` : ""}</span>
            ) : (
              <span className={view.required ? PILL.warn : PILL.neutral}>Ulanmagan</span>
            )}
            {view.linked && (
              <button type="button" className="btn-danger !h-8" disabled={busy} onClick={() => act("unlink")}>
                Telegramni uzish
              </button>
            )}
          </div>
          <div className={ROW}>
            <span className={KEY}>Ikki bosqichli kirish</span>
            <span>{view.exempt ? "Kod so'ralmaydi (rahbar)" : view.required ? "Kod so'raladi" : "Kod so'ralmaydi"}</span>
          </div>
          <div className={ROW}>
            <span className={KEY}>Blok</span>
            {view.lockedUntil ? (
              <>
                <span className={PILL.bad}>
                  {view.permanent ? "Rahbar ochmaguncha" : `${fmtDateTime(view.lockedUntil)} gacha`}
                  {view.lockReason === "not_me" ? ", «Bu men emasman»" : view.lockReason === "too_many_attempts" ? ", xato kodlar" : ""}
                </span>
                <button type="button" className="btn-primary !h-8" disabled={busy} onClick={() => act("unlock")}>
                  Blokdan chiqarish
                </button>
              </>
            ) : (
              <span className={PILL.ok}>Yo&apos;q</span>
            )}
          </div>
          <div className={ROW}>
            <span className={KEY}>Oxirgi kirish</span>
            <span>
              {view.lastLogin
                ? [fmtDateTime(view.lastLogin.at), view.lastLogin.place, view.lastLogin.ip ? `IP ${view.lastLogin.ip}` : null].filter(Boolean).join(", ")
                : "Jurnalda yo'q"}
            </span>
          </div>
          <div className={ROW}>
            <span className={KEY}>Ochiq sessiyalar</span>
            <span className="tabular-nums">{view.activeSessions}</span>
          </div>
        </div>
      )}
    </section>
  );
}
