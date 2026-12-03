"use client";

import { useState } from "react";
import { Check, Copy, KeyRound } from "lucide-react";
import { Overlay } from "@/components/finance/modals";
import { postJson } from "@/components/finance/ui";
import { useDialog } from "@/components/use-dialog";
import { groupPassword } from "@/lib/staff-core";

/**
 * Vaqtinchalik parol - faqat shu oynada, bir marta ko'rinadi: bazada
 * saqlanmaydi, qayta so'rab bo'lmaydi (yo'qolsa - yana tiklanadi).
 */
export function TempPasswordModal({
  name,
  username,
  password,
  onClose,
}: {
  name: string;
  username: string;
  password: string;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const text = `Login: ${username}\nParol: ${password}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <Overlay
      title={
        <span className="inline-flex items-center gap-2">
          <KeyRound size={18} className="text-primary" /> Vaqtinchalik parol
        </span>
      }
      onClose={onClose}
      size="max-w-md"
      footer={
        <div className="flex justify-end">
          <button onClick={onClose} className="btn-primary">
            Yozib oldim
          </button>
        </div>
      }
    >
      <p className="text-sm font-semibold">{name}</p>
      <p className="text-xs text-ink-soft mb-3">
        Login: <span className="font-mono text-ink">{username}</span>
      </p>
      <div className="flex items-center gap-2">
        <div className="flex-1 rounded-xl bg-gray-100 dark:bg-white/5 border border-border px-3 py-3 text-xl font-black tracking-wider text-center font-mono select-all" data-testid="temp-password">
          {groupPassword(password)}
        </div>
        <button onClick={copy} className="btn-soft !px-3 !py-3" aria-label="Nusxalash" title="Login va parolni nusxalash">
          {copied ? <Check size={18} className="text-success" /> : <Copy size={18} />}
        </button>
      </div>
      <p className="text-[11px] text-ink-soft mt-3 leading-relaxed">
        Chiziqchalar parolga kirmaydi. Parol faqat hozir ko&apos;rinadi - xodimga bering. Birinchi kirishda u o&apos;z parolini qo&apos;yadi.
      </p>
    </Overlay>
  );
}

/** "Parolni tiklash": tasdiqlash, keyin yangi vaqtinchalik parol */
export function ResetPasswordButton({
  userId,
  name,
  className,
  label,
}: {
  userId: string;
  name: string;
  className?: string;
  label?: string;
}) {
  const [result, setResult] = useState<{ temporaryPassword: string; username: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const { confirm, alert, Dialog } = useDialog();
  const run = async () => {
    const ok = await confirm(`${name} uchun yangi vaqtinchalik parol berilsinmi? Eski paroli ishlamay qoladi va u barcha qurilmalardan chiqariladi.`, {
      danger: false,
    });
    if (!ok) return;
    setBusy(true);
    try {
      setResult(await postJson<{ temporaryPassword: string; username: string }>(`/api/users/${userId}/reset-password`));
    } catch (e) {
      alert(e instanceof Error ? e.message : "Xatolik");
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button onClick={run} disabled={busy} className={className ?? "btn-soft text-sm inline-flex items-center gap-1.5"} title="Parolni tiklash">
        <KeyRound size={14} /> {label ?? "Parolni tiklash"}
      </button>
      {result && <TempPasswordModal name={name} username={result.username} password={result.temporaryPassword} onClose={() => setResult(null)} />}
      {Dialog}
    </>
  );
}
