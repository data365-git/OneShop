"use client";

import { useEffect, useState, type FormEvent } from "react";
import { newVersionAvailable } from "@/lib/app-update";
import { useRouter, useSearchParams } from "next/navigation";
import { LogIn, Send } from "lucide-react";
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
      if (nextState.stage === "password") setPassword("");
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
    <div className="min-h-screen grid place-items-center p-6 bg-bg">
      <div className="w-full max-w-md panel p-8">
        <div className="text-center mb-6">
          <div className="inline-flex w-14 h-14 rounded-2xl bg-primary text-white items-center justify-center mb-3">
            {st.stage === "password" ? <LogIn size={22} /> : <Send size={22} />}
          </div>
          <h1 className="text-2xl font-bold">OneShop ERP</h1>
          <p className="text-sm text-ink-soft mt-1">
            {st.stage === "code" ? "Tasdiqlash kodi" : st.stage === "link" ? "Telegramni ulash" : "Tizimga kirish"}
          </p>
          {st.stage === "password" && <p className="text-lg font-semibold text-primary mt-2">Hello</p>}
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
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                className={`${inputCls} text-center font-mono text-lg tracking-[0.4em]`}
              />
            </div>
            {errorBox}
            {st.info && !st.error && <p className="text-xs text-ink-soft">{st.info}</p>}
            <button
              type="submit"
              disabled={loading || code.length !== 6}
              className="w-full py-2.5 rounded-xl bg-primary text-white font-semibold hover:bg-primary-dark disabled:opacity-50"
            >
              {loading ? "Tekshirilmoqda..." : "Tasdiqlash"}
            </button>
            <div className="flex items-center justify-between">
              {cancel}
              <button
                type="button"
                disabled={loading}
                onClick={() => {
                  setCode("");
                  void send({ step: "resend" });
                }}
                className={linkBtn}
              >
                Kodni qayta yuborish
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
                <label className="block text-sm font-medium text-ink mb-1.5">Foydalanuvchi nomi</label>
                <input
                  type="text"
                  autoComplete="username"
                  autoFocus
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className={inputCls}
                  placeholder="admin"
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-ink mb-1.5">Parol</label>
                <input
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={inputCls}
                  placeholder="••••••••"
                  required
                />
              </div>

              {errorBox}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 rounded-xl bg-primary text-white font-semibold hover:bg-primary-dark disabled:opacity-50"
              >
                {loading ? "Kirish..." : "Kirish"}
              </button>
            </form>

            <details className="mt-6 text-xs text-ink-soft">
              <summary className="cursor-pointer text-center font-semibold hover:text-primary">Demo hisoblar (bosib ko&apos;ring)</summary>
              <div className="mt-3 space-y-1 font-mono text-[11px] bg-gray-50 rounded-xl p-3">
                <DemoRow login="admin" pw="admin123" role="Bosh administrator" onPick={(u, p) => { setUsername(u); setPassword(p); }} />
                <DemoRow login="rahbar" pw="rahbar123" role="Rahbar (egasi)" onPick={(u, p) => { setUsername(u); setPassword(p); }} />
                <DemoRow login="sotuvchi" pw="sotuvchi123" role="Sotuvchi / Menejer" onPick={(u, p) => { setUsername(u); setPassword(p); }} />
                <DemoRow login="alisher" pw="alisher123" role="Sex mudiri" onPick={(u, p) => { setUsername(u); setPassword(p); }} />
                <DemoRow login="omborchi" pw="omborchi123" role="Omborchi" onPick={(u, p) => { setUsername(u); setPassword(p); }} />
                <DemoRow login="buxgalter" pw="buxgalter123" role="Buxgalter" onPick={(u, p) => { setUsername(u); setPassword(p); }} />
              </div>
              <p className="mt-2 text-center text-[10px] text-ink-soft">
                Ta&apos;minotchi / Mijoz / Haydovchi rollari - Telegram bot orqali (@oneshop_erp_bot)
              </p>
            </details>
          </>
        )}
      </div>
    </div>
  );
}
