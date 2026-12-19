"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { Eye, EyeOff, KeyRound } from "lucide-react";
import { inputClass } from "@/components/finance/ui";

export default function ChangePasswordForm({ name, forced }: { name: string; forced: boolean }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (next !== repeat) return setError("Yangi parollar bir xil emas");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ current, next }),
      });
      const d = await res.json();
      if (!d.ok) {
        setError(d.error?.message ?? "Xatolik");
        setLoading(false);
        return;
      }
      // To'liq qayta yuklash: yangi cookie bilan layout qaytadan o'qiladi
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.href = "/";
    } catch {
      setError("Tarmoq xatosi");
      setLoading(false);
    }
  }

  const type = show ? "text" : "password";
  return (
    <div className="min-h-dvh grid place-items-center bg-bg p-4">
      <form onSubmit={onSubmit} className="panel w-full max-w-sm p-6 space-y-4">
        <div className="flex items-center gap-3">
          <span className="w-11 h-11 rounded-2xl bg-primary/10 text-primary grid place-items-center">
            <KeyRound size={20} />
          </span>
          <div>
            <h1 className="text-lg font-bold">Parolni almashtirish</h1>
            <p className="text-xs text-ink-soft">{name}</p>
          </div>
        </div>
        {forced && (
          <p className="text-sm rounded-xl bg-amber-50 text-amber-800 dark:text-amber-300 px-3 py-2">
            Siz vaqtinchalik parol bilan kirdingiz. Davom etish uchun o&apos;zingizning parolingizni qo&apos;ying.
          </p>
        )}
        <label className="block">
          <span className="block text-xs font-medium text-ink-soft mb-1">{forced ? "Vaqtinchalik parol" : "Joriy parol"}</span>
          <input type={type} value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" className={inputClass} required />
        </label>
        <label className="block">
          <span className="block text-xs font-medium text-ink-soft mb-1">Yangi parol</span>
          <input type={type} value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" className={inputClass} required />
        </label>
        <label className="block">
          <span className="block text-xs font-medium text-ink-soft mb-1">Yangi parol (yana bir bor)</span>
          <input type={type} value={repeat} onChange={(e) => setRepeat(e.target.value)} autoComplete="new-password" className={inputClass} required />
        </label>
        <button type="button" onClick={() => setShow(!show)} className="text-xs text-ink-soft inline-flex items-center gap-1 hover:text-ink">
          {show ? <EyeOff size={13} /> : <Eye size={13} />} {show ? "Yashirish" : "Ko'rsatish"}
        </button>
        <p className="text-[11px] text-ink-soft">Kamida 8 belgi, harf va raqam bo&apos;lsin. Boshqa qurilmalardagi kirishlar yopiladi.</p>
        {error && <p className="text-sm text-danger" role="alert">{error}</p>}
        <button type="submit" disabled={loading} className="btn-primary w-full">
          {loading ? "Saqlanmoqda..." : "Saqlash"}
        </button>
        {forced ? (
          <a href="/api/auth/logout" className="block text-center text-xs text-ink-soft hover:text-ink">
            Chiqish
          </a>
        ) : (
          <Link href="/" className="block text-center text-xs text-ink-soft hover:text-ink">
            Bekor qilish
          </Link>
        )}
      </form>
    </div>
  );
}
