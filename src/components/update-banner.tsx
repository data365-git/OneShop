"use client";

import { useEffect, useState } from "react";
import { Info } from "lucide-react";
import { useAppUpdate, type ReleaseNote } from "@/lib/app-update";

// Yangi versiya chiqsa - sariq satr. Ochiq sahifa majburan qayta
// yuklanmaydi (to'ldirilayotgan forma, kassadagi savat yo'qolmasin):
// «Yangilash» ni foydalanuvchi o'zi bosadi. Kompyuterda - sahifa tepasida
// (oddiy oqimda), telefonda - pastda suzib turadi: menyu tugmasini yopmaydi.
export default function UpdateBanner() {
  const { available, notes } = useAppUpdate();

  // Telefonda bildirishnomalar (toast) banner ustiga chiqmasin
  useEffect(() => {
    if (!available) return;
    const root = document.documentElement;
    root.setAttribute("data-update-banner", "");
    return () => root.removeAttribute("data-update-banner");
  }, [available]);

  if (!available) return null;
  return (
    <div
      role="status"
      data-print-hide
      className="z-[60] bg-amber-400 text-sidebar text-xs font-bold px-4 py-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-center print:hidden max-md:fixed max-md:bottom-3 max-md:inset-x-3 max-md:rounded-xl max-md:shadow-pop max-md:py-2.5 max-md:pb-[max(0.625rem,env(safe-area-inset-bottom))]"
    >
      <span>Ilovaning yangi versiyasi chiqdi - davom etishdan oldin yangilang</span>
      {notes.length > 0 && <NotesHint notes={notes} />}
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="px-3 py-1 min-h-8 rounded-lg bg-sidebar text-white hover:opacity-90 transition-opacity"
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
        className="w-8 h-8 rounded-full bg-sidebar/10 hover:bg-sidebar/20 grid place-items-center"
      >
        <Info size={14} aria-hidden />
      </button>
      {open && (
        <div className="absolute left-1/2 -translate-x-1/2 top-9 max-md:top-auto max-md:bottom-10 w-[min(360px,90vw)] max-h-80 overflow-y-auto bg-panel text-ink rounded-2xl border border-border shadow-pop p-3 text-start font-normal animate-fadeIn">
          <div className="text-[10px] font-extrabold uppercase tracking-wider text-ink-soft mb-2">Nima o&apos;zgardi</div>
          <ul className="space-y-2">
            {notes.map((n) => (
              <li key={n.id}>
                <div className="text-[11px] font-bold text-primary">{n.where}</div>
                <div className="text-xs leading-snug">{n.text}</div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </span>
  );
}
