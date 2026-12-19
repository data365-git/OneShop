"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { newVersionAvailable } from "@/lib/app-update";
import { useRouter, useSearchParams } from "next/navigation";
import { Eye, EyeOff, Loader2, LogIn, Send } from "lucide-react";
import type { LoginState } from "./login-state";

function DemoRow({
  login,
  pw,
  role,
  onPick,
}: {
  login: string;
  pw: string;
  role: string;
  onPick: (u: string, p: string) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onPick(login, pw)}
      className="w-full flex justify-between items-center p-1.5 rounded-lg hover:bg-panel transition text-left"
      title="Bosing - maydonlarga qo'yamiz"
    >
      <span>
        <span className="text-primary font-bold">{login}</span>{" "}
        <span className="text-ink-soft">/ {pw}</span>
      </span>
      <span className="text-ink-soft text-[10px]">{role}</span>
    </button>
  );
}

/** Ulash bosqichi: botda /start bosilishini kutadi, keyin server kod yuboradi */
function LinkWaiter({ onCode, onExpired }: { onCode: () => void; onExpired: () => void }) {
  useEffect(() => {
    let stop = false;
    const timer = setInterval(async () => {
      try {
        const res = await fetch("/api/login/status", { cache: "no-store" });
        const body = (await res.json()) as { status?: string };
        if (stop) return;
        if (body.status === "code") onCode();
        else if (body.status === "expired") onExpired();
      } catch {
        // tarmoq uzilishi: keyingi safar yana urinamiz
      }
    }, 3000);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [onCode, onExpired]);
  return null;
}

const inputCls = "w-full px-4 py-2.5 rounded-xl border border-border bg-panel";
// Demo hisoblar (parollari bilan) faqat ishlab chiqish muhitida ko'rinadi
const SHOW_DEMO = process.env.NODE_ENV !== "production";
const RESEND_SECONDS = 30;
const linkBtn = "text-xs text-ink-soft hover:text-ink underline-offset-2 hover:underline disabled:opacity-50";

export default function LoginClient({ initial }: { initial: LoginState }) {
  const router = useRouter();
  const search = useSearchParams();
  const next = search.get("next") ?? "/";
  const [st, setSt] = useState<LoginState>(initial);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [linkExpired, setLinkExpired] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  // «Kodni qayta yuborish» - 30 s dan keyin
  const [resendIn, setResendIn] = useState(initial.stage === "code" ? RESEND_SECONDS : 0);
  const passwordRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  async function send(payload: Record<string, string>) {
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { ok: boolean; data?: LoginState; error?: { message?: string } };
      if (!data.ok || !data.data) {
        setSt((s) => ({ ...s, error: data.error?.message ?? "Kirish amalga oshmadi", info: undefined }));
        if (payload.step === "password") requestAnimationFrame(() => passwordRef.current?.focus());
        return;
      }
      const nextState = data.data;
      if (nextState.stage === "done") {
        // Yangi versiya chiqqan bo'lsa - to'liq yuklaymiz (hozir yo'qotadigan narsa yo'q)
        if (await newVersionAvailable()) {
          window.location.assign(next);
          return;
        }
        router.push(next);
        router.refresh();
        return;
      }
      if (nextState.stage !== "code") setCode("");
      if (nextState.stage === "code" && (payload.step === "password" || payload.step === "resend")) setResendIn(RESEND_SECONDS);
      if (nextState.stage === "password") {
        setPassword("");
        // Noto'g'ri parol: fokus parol maydoniga qaytadi
        if (nextState.error) requestAnimationFrame(() => passwordRef.current?.focus());
      }
      setLinkExpired(false);
      setSt(nextState);
    } catch {
      setSt((s) => ({ ...s, error: "Server bilan ulanib bo'lmadi", info: undefined }));
    } finally {
      setLoading(false);
    }
  }

  function onPassword(e: FormEvent) {
    e.preventDefault();
    void send({ step: "password", username, password });
  }

  function onCode(e: FormEvent) {
    e.preventDefault();
    void send({ step: "code", code });
  }

  const cancel = (
    <button type="button" disabled={loading} onClick={() => void send({ step: "cancel" })} className={linkBtn}>
      Boshqa login bilan kirish
    </button>
  );

  const errorBox = st.error && (
    <div className="p-3 rounded-xl bg-danger-light/30 border border-danger/40 text-sm text-danger" role="alert">
      {st.error}
      {st.botLink && (
        <>
          {" "}
          <a href={st.botLink} target="_blank" rel="noopener noreferrer" className="font-semibold underline">
            Botni ochish
          </a>
        </>
      )}
    </div>
  );

  return (
    <div className="min-h-dvh grid place-items-center p-6 bg-bg">
      <div className="w-full max-w-md panel p-8">
        <div className="text-center mb-6">
          <div className="inline-flex w-14 h-14 rounded-2xl bg-primary text-white items-center justify-center mb-3">
            {st.stage === "password" ? <LogIn size={22} /> : <Send size={22} />}
          </div>
          <h1 className="text-2xl font-bold">OneShop ERP</h1>
          <p className="text-sm text-ink-soft mt-1">
            {st.stage === "code" ? "Tasdiqlash kodi" : st.stage === "link" ? "Telegramni ulash" : "Tizimga kirish"}
          </p>
        </div>

        {st.stage === "code" && (
          <form key="code" onSubmit={onCode} className="space-y-4" data-login-stage="code">
            <p className="text-sm text-ink">
              {st.name ? <b>{st.name}</b> : null}
              {st.name ? ", " : ""}Telegram&apos;dagi <b>@mardonbek_2fa_bot</b> botiga 6 xonali kod yuborildi. Kodni kiriting.
            </p>
            <div>
              <label htmlFor="code" className="block text-sm font-medium text-ink mb-1.5">
                Tasdiqlash kodi
              </label>
              <input
                id="code"
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="______"
                autoFocus
                value={code}
                onChange={(e) => {
                  const next = e.target.value.replace(/\D/g, "").slice(0, 6);
                  setCode(next);
                  // 6-raqam kiritilishi bilan o'zi tasdiqlanadi
                  if (next.length === 6 && !loading) void send({ step: "code", code: next });
                }}
                className={`${inputCls} text-center font-mono text-lg tracking-[0.4em]`}
              />
            </div>
            {errorBox}
            {st.info && !st.error && <p className="text-xs text-ink-soft">{st.info}</p>}
            <button
              type="submit"
              disabled={loading || code.length !== 6}
              aria-busy={loading || undefined}
              className="w-full py-2.5 rounded-xl bg-primary text-white font-semibold hover:bg-primary-dark disabled:opacity-50 inline-flex items-center justify-center gap-2"
            >
              {loading && <Loader2 size={16} className="animate-spin" aria-hidden />}
              {loading ? "Tekshirilmoqda" : "Tasdiqlash"}
            </button>
            <div className="flex items-center justify-between">
              {cancel}
              <button
                type="button"
                disabled={loading || resendIn > 0}
                onClick={() => {
                  setCode("");
                  void send({ step: "resend" });
                }}
                className={linkBtn}
              >
                {resendIn > 0 ? `Qayta yuborish (${resendIn} s)` : "Kodni qayta yuborish"}
              </button>
            </div>
          </form>
        )}

        {st.stage === "link" && (
          <div className="space-y-4" data-login-stage="link">
            {!linkExpired && <LinkWaiter onCode={() => window.location.reload()} onExpired={() => setLinkExpired(true)} />}
            <p className="text-sm text-ink">
              {st.name ? <b>{st.name}</b> : null}
              {st.name ? ", " : ""}kirish uchun Telegram&apos;ni ulash kerak. Pastdagi tugmani bosing va botda <b>Start</b> ni bosing.
              Ulangach kod shu botga keladi va bu sahifa o&apos;zi kod oynasiga o&apos;tadi.
            </p>
            {linkExpired ? (
              <div className="p-3 rounded-xl bg-danger-light/30 border border-danger/40 text-sm text-danger" role="alert">
                Havola muddati tugadi. Qaytadan kiring.
              </div>
            ) : (
              <a
                href={st.linkUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-primary text-white font-semibold hover:bg-primary-dark"
              >
                <Send size={16} /> Telegramni ulash
              </a>
            )}
            <p className="text-xs text-ink-soft">Havola bir martalik va 10 daqiqa amal qiladi. Uni hech kimga bermang.</p>
            {errorBox}
            <div>{cancel}</div>
          </div>
        )}

        {st.stage === "password" && (
          <>
            <form key="password" onSubmit={onPassword} className="space-y-4" data-login-stage="password">
              <div>
                <label htmlFor="login-username" className="block text-sm font-medium text-ink mb-1.5">
                  Foydalanuvchi nomi
                </label>
                <input
                  id="login-username"
                  name="username"
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  autoFocus
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className={inputCls}
                  placeholder="admin"
                  required
                />
              </div>
              <div>
                <label htmlFor="login-password" className="block text-sm font-medium text-ink mb-1.5">
                  Parol
                </label>
                <div className="relative">
                  <input
                    ref={passwordRef}
                    id="login-password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className={`${inputCls} pr-12`}
                    placeholder="••••••••"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Parolni yashirish" : "Parolni ko'rsatish"}
                    aria-pressed={showPassword}
                    title={showPassword ? "Parolni yashirish" : "Parolni ko'rsatish"}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 grid place-items-center rounded-lg text-ink-soft hover:text-ink hover:bg-panel-2"
                  >
                    {showPassword ? <EyeOff size={17} aria-hidden /> : <Eye size={17} aria-hidden />}
                  </button>
                </div>
              </div>

              {errorBox}

              <button
                type="submit"
                disabled={loading}
                aria-busy={loading || undefined}
                className="w-full py-2.5 rounded-xl bg-primary text-white font-semibold hover:bg-primary-dark disabled:opacity-50 inline-flex items-center justify-center gap-2"
              >
                {loading && <Loader2 size={16} className="animate-spin" aria-hidden />}
                {loading ? "Kirilmoqda" : "Kirish"}
              </button>
            </form>

            {SHOW_DEMO && (
            <details className="mt-6 text-xs text-ink-soft">
              <summary className="cursor-pointer text-center font-semibold hover:text-primary">Demo hisoblar (bosib ko&apos;ring)</summary>
              <div className="mt-3 space-y-1 font-mono text-[11px] bg-panel-2 rounded-xl p-3">
                <DemoRow login="admin" pw="admin123" role="Bosh administrator" onPick={(u, p) => { setUsername(u); setPassword(p); }} />
                <DemoRow login="rahbar" pw="rahbar123" role="Rahbar (egasi)" onPick={(u, p) => { setUsername(u); setPassword(p); }} />
                <DemoRow login="sotuvchi" pw="sotuvchi123" role="Sotuvchi / Menejer" onPick={(u, p) => { setUsername(u); setPassword(p); }} />
                <DemoRow login="alisher" pw="alisher123" role="Sex mudiri" onPick={(u, p) => { setUsername(u); setPassword(p); }} />
                <DemoRow login="omborchi" pw="omborchi123" role="Omborchi" onPick={(u, p) => { setUsername(u); setPassword(p); }} />
                <DemoRow login="kuryer" pw="kuryer123" role="Kuryer (faqat yetkazishlar)" onPick={(u, p) => { setUsername(u); setPassword(p); }} />
                <DemoRow login="buxgalter" pw="buxgalter123" role="Buxgalter" onPick={(u, p) => { setUsername(u); setPassword(p); }} />
              </div>
              <p className="mt-2 text-center text-[10px] text-ink-soft">
                Ta&apos;minotchi / Mijoz / Haydovchi rollari - Telegram bot orqali (@oneshop_erp_bot)
              </p>
            </details>
            )}
          </>
        )}
      </div>
    </div>
  );
}
