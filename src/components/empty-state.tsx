import type { ReactNode } from "react";
import Link from "next/link";
import { Inbox, SearchX } from "lucide-react";

interface Props {
  /** Masalan «Hali buyurtma yo'q» (standart: «Ma'lumot topilmadi») */
  title?: string;
  /** Qisqa izoh: nima qilish kerak */
  message?: string;
  icon?: ReactNode;
  /** Asosiy harakat, masalan <Link className="btn-primary">Yangi buyurtma</Link> */
  action?: ReactNode;
  /**
   * Filtr natijasi bo'sh bo'lsa - filtrsiz sahifa manzili: «Filtrlarni
   * tozalash» tugmasi chiqadi va matn «Filtr bo'yicha hech narsa topilmadi» bo'ladi.
   */
  resetHref?: string;
}

export default function EmptyState({ title, message, icon, action, resetHref }: Props) {
  const filtered = !!resetHref;
  return (
    <div className="p-12 text-center">
      <div className="mx-auto w-14 h-14 rounded-full bg-panel-2 border border-border grid place-items-center text-ink-soft mb-4">
        {icon ?? (filtered ? <SearchX size={24} aria-hidden /> : <Inbox size={24} aria-hidden />)}
      </div>
      <h3 className="font-semibold text-ink">
        {title ?? (filtered ? "Filtr bo'yicha hech narsa topilmadi" : "Ma'lumot topilmadi")}
      </h3>
      {(message ?? (filtered ? "Qidiruv yoki filtrlarni o'zgartirib ko'ring." : undefined)) && (
        <p className="text-sm text-ink-soft mt-1">{message ?? "Qidiruv yoki filtrlarni o'zgartirib ko'ring."}</p>
      )}
      {(action || resetHref) && (
        <div className="mt-4 flex items-center justify-center gap-2 flex-wrap">
          {resetHref && (
            <Link href={resetHref} className="btn-soft">
              Filtrlarni tozalash
            </Link>
          )}
          {action}
        </div>
      )}
    </div>
  );
}
