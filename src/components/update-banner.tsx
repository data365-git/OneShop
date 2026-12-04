"use client";

import { useState } from "react";
import { Info } from "lucide-react";
import { useAppUpdate, type ReleaseNote } from "@/lib/app-update";

// Yangi versiya chiqsa - tepada sariq satr. Ochiq sahifa majburan qayta
// yuklanmaydi (to'ldirilayotgan forma, kassadagi savat yo'qolmasin):
// «Yangilash» ni foydalanuvchi o'zi bosadi.
export default function UpdateBanner() {
  const { available, notes } = useAppUpdate();
  if (!available) return null;
  return (
    <div
      role="status"
      className="sticky top-0 z-[60] bg-amber-400 text-slate-900 text-xs font-bold px-4 py-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-center print:hidden"
    >
      <span>Ilovaning yangi versiyasi chiqdi - davom etishdan oldin yangilang</span>
      {notes.length > 0 && <NotesHint notes={notes} />}
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="px-3 py-1 rounded-lg bg-[#0f172a] text-white hover:bg-[#1e293b] transition-colors"
      >
        Yangilash
      </button>
    </div>
  );
}

/** ℹ - nima o'zgargani faqat ustiga olib borilganda (telefonda bosilganda) */
function NotesHint({ notes }: { notes: ReleaseNote[] }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative" onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <button
        type="button"
        aria-label="Nima o'zgardi"
        title="Nima o'zgardi"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="w-6 h-6 rounded-full bg-[#0f172a]/10 hover:bg-[#0f172a]/20 grid place-items-center"
      >
        <Info size={14} aria-hidden />
      </button>
      {open && (
        <div className="absolute left-1/2 -translate-x-1/2 top-7 w-[min(360px,90vw)] max-h-80 overflow-y-auto bg-white text-[#18202b] rounded-2xl border border-[#e5e7eb] shadow-[0_20px_50px_rgb(15_23_42/0.18)] p-3 text-start font-normal animate-fadeIn">
          <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#64748b] mb-2">Nima o&apos;zgardi</div>
          <ul className="space-y-2">
            {notes.map((n) => (
              <li key={n.id}>
                <div className="text-[11px] font-bold text-[#1d4ed8]">{n.where}</div>
                <div className="text-xs leading-snug">{n.text}</div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </span>
  );
}
