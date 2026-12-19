"use client";

import { useRef, useState } from "react";
import Tip from "@/components/tip";
import { useRouter } from "next/navigation";
import { Save } from "lucide-react";
import MoneyInput from "@/components/money-input";
import { toast } from "@/components/toast";
import { useDialog } from "@/components/use-dialog";
import { formatMoney } from "@/lib/utils";
import { formatDateTime } from "@/lib/utils";

interface RateChange {
  id: string;
  rate: number;
  at: string;
}

// Kurs shundan ko'p o'zgarsa - yozuv xatosi bo'lishi mumkin (12 200 o'rniga 122 000)
const SUSPICIOUS_CHANGE = 0.1;

export default function ExchangeRateManager({
  current,
  canWrite = false,
  history = [],
}: {
  current: number;
  canWrite?: boolean;
  /** Oxirgi o'zgarishlar (yangisi avval) */
  history?: RateChange[];
}) {
  const router = useRouter();
  const { confirm, Dialog } = useDialog();
  const [rate, setRate] = useState(String(current));
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const busyRef = useRef(false);

  const parsed = Number(rate.replace(/\s/g, "").replace(",", "."));
  const unchanged = Number.isFinite(parsed) && parsed === current;

  async function save() {
    if (busyRef.current) return;
    setErr(null);
    const n = parsed;
    if (!Number.isFinite(n) || n <= 0) return setErr("Kurs noldan katta son bo'lishi kerak");
    if (n === current) return;
    if (current > 0 && Math.abs(n - current) / current > SUSPICIOUS_CHANGE) {
      const ok = await confirm(
        `Kurs ${formatMoney(current, "UZS")} dan ${formatMoney(n, "UZS")} ga o'zgaradi (${n > current ? "+" : "-"}${Math.round((Math.abs(n - current) / current) * 100)}%). Yangi buyurtmalar shu kurs bilan hisoblanadi. Tasdiqlaysizmi?`,
        { title: "Kurs keskin o'zgaryapti", confirmLabel: "Saqlash", danger: false },
      );
      if (!ok) return;
    }
    busyRef.current = true;
    setSaving(true);
    try {
      const res = await fetch("/api/settings/exchange-rate", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rate: n }),
      });
      const d = await res.json().catch(() => null);
      if (!d?.ok) return setErr(d?.error?.message ?? "Kursni saqlab bo'lmadi");
      toast.success(`Kurs saqlandi: 1 USD = ${formatMoney(n, "UZS")}`);
      router.refresh();
    } catch {
      setErr("Tarmoq xatosi - aloqani tekshirib qaytadan urinib ko'ring");
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  }

  return (
    <div>
      <form
        className="flex items-center gap-3 flex-wrap"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label className="text-[13px] font-semibold whitespace-nowrap" htmlFor="usd-rate">
          1 USD =
        </label>
        <Tip k="kurs" />
        <MoneyInput
          id="usd-rate"
          value={rate}
          onChange={(v) => {
            setRate(v);
            setErr(null);
          }}
          decimals
          disabled={!canWrite}
          className="flex-1 min-w-[140px] max-w-xs px-3 py-2 rounded-xl border border-border bg-panel text-[13px] font-semibold tabular-nums disabled:opacity-60"
        />
        <span className="text-sm text-ink-soft">so&apos;m</span>
        {canWrite ? (
          <button type="submit" disabled={saving || unchanged} aria-busy={saving} className="btn-soft">
            <Save size={14} aria-hidden />
            Saqlash
          </button>
        ) : (
          <span className="text-xs text-ink-soft">Kursni o&apos;zgartirish uchun ruxsat yo&apos;q</span>
        )}
        {canWrite && unchanged && <span className="text-xs text-ink-soft">Kurs o&apos;zgarmagan</span>}
        <span role="alert" className="text-sm text-danger empty:hidden">
          {err}
        </span>
      </form>
      <p className="text-xs text-ink-soft mt-2">
        Yangi buyurtmada dollar tanlansa, shu kurs buyurtmaga yozib qo&apos;yiladi. Oldingi buyurtmalar o&apos;z kursini saqlaydi - kursni
        o&apos;zgartirish ularni o&apos;zgartirmaydi. Joriy: <b>1 USD = {formatMoney(current, "UZS")}</b>
      </p>
      {history.length > 0 && (
        <div className="mt-3">
          <p className="text-[11px] font-bold uppercase tracking-wider text-ink-soft mb-1.5">Oxirgi o&apos;zgarishlar</p>
          <ul className="text-[13px] divide-y divide-border border border-border rounded-xl overflow-hidden">
            {history.map((h) => (
              <li key={h.id} className="flex items-center justify-between gap-3 px-3 py-1.5">
                <span className="text-ink-soft tabular-nums">{formatDateTime(h.at)}</span>
                <b className="tabular-nums">{formatMoney(h.rate, "UZS")}</b>
              </li>
            ))}
          </ul>
        </div>
      )}
      {Dialog}
    </div>
  );
}
