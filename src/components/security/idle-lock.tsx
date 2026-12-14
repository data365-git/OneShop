"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Lock } from "lucide-react";
import { inputClass } from "@/components/finance/ui";
import { useFocusTrap } from "@/components/use-focus-trap";
import { secApi } from "./labels";

const PING_MS = 60_000;

/**
 * Faolliksiz qulf. Brauzer har daqiqada faollik haqida xabar beradi;
 * `idleMinutes` davomida faollik bo'lmasa (yoki 2FA kerak, lekin Telegram
 * ulanmagan bo'lsa) server `locked` deydi va bu oyna yangi Telegram kodini
 * so'raydi. Bu vaqtda ma'lumot API'lari 423 qaytaradi (lib/api.ts).
 */
export default function IdleLock({ initialLocked, initialLinked }: { initialLocked: boolean; initialLinked: boolean }) {
  const router = useRouter();
  const [locked, setLocked] = useState(initialLocked);
  const [linked, setLinked] = useState(initialLinked);
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const active = useRef(false);
  const panelRef = useRef<HTMLDivElement>(null);
  useFocusTrap(panelRef, locked);

  const ping = useCallback(async (isActive: boolean): Promise<boolean | null> => {
    const r = await secApi<{ locked: boolean; telegramLinked: boolean }>("/api/security/activity", {
      method: "POST",
      body: JSON.stringify({ active: isActive }),
    });
    if (!r.ok) {
      if (r.status === 401) router.push("/login");
      return null;
    }
    setLinked(r.data.telegramLinked);
    if (r.data.locked) setLocked(true);
    return r.data.telegramLinked;
  }, [router]);

  async function check() {
    setBusy(true);
    setError(null);
    setInfo("Tekshirilmoqda…");
    const ok = await ping(false);
    setBusy(false);
    if (ok === null) {
      setInfo(null);
      setError("Tekshirib bo'lmadi. Aloqani tekshirib qaytadan urinib ko'ring.");
    } else setInfo(ok ? "Telegram ulandi. Endi kod yuboring." : "Hali ulanmagan: botda Start ni bosing, keyin yana «Tekshirish».");
  }

  useEffect(() => {
    const mark = () => {
      active.current = true;
    };
    const events = ["mousedown", "keydown", "touchstart", "scroll", "mousemove"] as const;
    for (const e of events) window.addEventListener(e, mark, { passive: true });
    const timer = setInterval(() => {
      const was = active.current;
      active.current = false;
      void ping(was);
    }, PING_MS);
    return () => {
      for (const e of events) window.removeEventListener(e, mark);
      clearInterval(timer);
    };
  }, [ping]);

  async function sendCode() {
    setBusy(true);
    setError(null);
    const r = await secApi("/api/security/reauth/send", { method: "POST" });
    setBusy(false);
    if (!r.ok) setError(r.error);
    else {
      setSent(true);
      setInfo("Kod Telegramga yuborildi");
    }
  }

  async function verify() {
    setBusy(true);
    setError(null);
    const r = await secApi("/api/security/reauth/verify", { method: "POST", body: JSON.stringify({ code }) });
    setBusy(false);
    if (!r.ok) {
      if (r.status === 423 || r.status === 401) {
        router.push("/login");
        return;
      }
      setError(r.error);
      setCode("");
      return;
    }
    // To'liq yuklash: sahifa ma'lumotlari qayta o'qiladi
    window.location.reload();
  }

  async function linkTelegram() {
    setBusy(true);
    setError(null);
    const r = await secApi<{ linkUrl: string }>("/api/security/my-telegram", { method: "POST" });
    setBusy(false);
    if (!r.ok) setError(r.error);
    else {
      window.open(r.data.linkUrl, "_blank", "noopener,noreferrer");
      setInfo("Botda Start ni bosing, keyin «Tekshirish» tugmasini bosing.");
    }
  }

  if (!locked) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-scrim backdrop-blur-md px-4" data-idle-lock>
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby="idle-lock-title" tabIndex={-1} className="panel w-full max-w-[380px] p-6 outline-none">
        <div className="mb-4 flex flex-col items-center text-center">
          <span className="mb-3 w-11 h-11 rounded-xl bg-blue-50 text-blue-600 grid place-items-center">
            <Lock size={20} aria-hidden />
          </span>
          <h2 id="idle-lock-title" className="text-[16px] font-bold">Ekran qulflandi</h2>
          <p className="mt-1 text-[13px] text-ink-soft">
            {linked
              ? "Uzoq vaqt faollik bo'lmadi. Davom etish uchun Telegramga kelgan kodni kiriting."
              : "Davom etish uchun avval Telegramni ulang, keyin kod bilan tasdiqlang."}
          </p>
        </div>

        {!linked ? (
          <div className="grid gap-2.5">
            <button type="button" className="btn-primary w-full" disabled={busy} onClick={linkTelegram}>
              Telegramni ulash
            </button>
            <button type="button" className="btn-soft w-full" disabled={busy} aria-busy={busy} onClick={() => void check()}>
              Tekshirish
            </button>
          </div>
        ) : !sent ? (
          <button type="button" className="btn-primary w-full" disabled={busy} aria-busy={busy} onClick={sendCode}>
            Kod yuborish
          </button>
        ) : (
          <form
            className="grid gap-2.5"
            onSubmit={(e) => {
              e.preventDefault();
              void verify();
            }}
          >
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              placeholder="______"
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              className={`${inputClass} text-center font-mono !text-lg tracking-[0.4em]`}
              aria-label="Tasdiqlash kodi"
            />
            <button type="submit" className="btn-primary w-full" disabled={busy || code.length !== 6} aria-busy={busy}>
              Tasdiqlash
            </button>
            <button type="button" disabled={busy} onClick={sendCode} className="text-xs text-ink-soft hover:underline">
              Kodni qayta yuborish
            </button>
          </form>
        )}
        {error && (
          <p className="mt-3 text-center text-[12px] text-danger" role="alert">
            {error}
          </p>
        )}
        {info && !error && (
          <p role="status" className="mt-3 text-center text-[12px] text-ink-soft">
            {info}
          </p>
        )}
        <form action="/api/auth/logout" method="POST" className="mt-4 text-center">
          <button type="submit" className="text-xs text-ink-soft hover:underline">
            Tizimdan chiqish
          </button>
        </form>
      </div>
    </div>
  );
}
