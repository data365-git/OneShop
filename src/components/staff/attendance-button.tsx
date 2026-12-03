"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { LogIn, LogOut, Pause, Play } from "lucide-react";
import { cn } from "@/lib/utils";
import { postJson } from "@/components/finance/ui";
import { useDialog } from "@/components/use-dialog";
import { workedMinutes } from "@/lib/staff-core";
import type { AttendanceAction, MyAttendance } from "@/lib/attendance";

function fmt(min: number) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${h}:${String(m).padStart(2, "0")}`;
}

function fmtLong(min: number) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? `${h} soat ${m} daqiqa` : `${m} daqiqa`;
}

// Tepadagi panel: "Ishga keldim" -> ishda (jonli taymer, tanaffus, ketdim)
export default function AttendanceButton({ initial }: { initial: MyAttendance }) {
  const router = useRouter();
  const { confirm, alert, Dialog } = useDialog();
  const [att, setAtt] = useState(initial);
  const [liveOpen, setLiveOpen] = useState(initial.openMinutes);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!att.clockIn) return;
    const tick = () =>
      setLiveOpen(workedMinutes(att.clockIn!, new Date(), att.pauses.map((p) => ({ pauseStart: p.start, pauseEnd: p.end }))));
    tick();
    const id = setInterval(tick, 20_000);
    return () => clearInterval(id);
  }, [att]);

  async function run(action: AttendanceAction) {
    if (action === "out") {
      const total = att.doneTodayMinutes + liveOpen;
      const ok = await confirm(`Ishdan ketishni belgilaysizmi? Bugun ishlagan vaqtingiz: ${fmtLong(total)}.`, { danger: false });
      if (!ok) return;
    }
    setBusy(true);
    try {
      const next = await postJson<MyAttendance>("/api/davomat", { action });
      setAtt(next);
      setLiveOpen(next.openMinutes);
      router.refresh();
    } catch (e) {
      alert(e instanceof Error ? e.message : "Xatolik");
    } finally {
      setBusy(false);
    }
  }

  const today = att.doneTodayMinutes + liveOpen;
  // Topbar'da backdrop-blur bor - uning ichidagi fixed oyna faqat 64px
  // panelga nisbatan joylashib, kesilib qolardi. Shuning uchun body'ga.
  const dialog = Dialog ? createPortal(Dialog, document.body) : null;

  if (att.state === "none") {
    return (
      <>
        <button
          type="button"
          disabled={busy}
          onClick={() => run("in")}
          title={att.doneTodayMinutes ? `Bugun ishlagan: ${fmtLong(att.doneTodayMinutes)}` : "Ish kunini boshlash"}
          className="h-10 inline-flex items-center gap-2 rounded-full bg-primary px-3 sm:px-4 text-sm font-semibold text-white shadow-sm hover:bg-primary-dark transition-colors disabled:opacity-60"
        >
          <LogIn size={16} />
          <span className="hidden sm:inline">Ishga keldim</span>
        </button>
        {dialog}
      </>
    );
  }

  const paused = att.state === "paused";
  return (
    <>
      <div className="h-10 inline-flex items-center gap-1 rounded-full border border-border bg-panel pl-3 pr-1">
        <span className="relative flex size-2.5 shrink-0" aria-hidden>
          {!paused && <span className="absolute inline-flex size-full rounded-full bg-success opacity-60 animate-ping" />}
          <span className={cn("relative inline-flex size-2.5 rounded-full", paused ? "bg-warning" : "bg-success")} />
        </span>
        <span className="leading-tight pl-1 pr-2" title={`Bugun ishlagan: ${fmtLong(today)}`}>
          <span className="hidden sm:block text-[11px] text-ink-soft">{paused ? "Tanaffusda" : "Ishdasiz"}</span>
          <span className="block text-[13px] font-semibold tabular-nums text-ink">{fmt(today)}</span>
        </span>
        <button
          type="button"
          disabled={busy}
          onClick={() => run(paused ? "resume" : "pause")}
          title={paused ? "Ishni davom ettirish" : "Tanaffus"}
          aria-label={paused ? "Ishni davom ettirish" : "Tanaffus"}
          className={cn(
            "size-8 grid place-items-center rounded-full transition-colors disabled:opacity-60",
            paused ? "bg-success/15 text-success hover:bg-success hover:text-white" : "text-ink-soft hover:bg-gray-100 hover:text-ink"
          )}
        >
          {paused ? <Play size={15} /> : <Pause size={15} />}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => run("out")}
          title="Ishdan ketdim"
          className="h-8 inline-flex items-center gap-1.5 rounded-full bg-danger/10 px-2.5 sm:px-3 text-xs font-semibold text-danger hover:bg-danger hover:text-white transition-colors disabled:opacity-60"
        >
          <LogOut size={14} />
          <span className="hidden sm:inline">Ketdim</span>
        </button>
      </div>
      {dialog}
    </>
  );
}
