"use client";

import { useRouter } from "next/navigation";
import type { KeyboardEvent, MouseEvent, ReactNode } from "react";
import { startNavProgress } from "./nav-progress";

interface Props {
  href: string;
  className?: string;
  children: ReactNode;
}

const INTERACTIVE = "a, button, input, select, textarea, label, [role=button], [role=menu], [data-no-row-click]";

// Butun jadval qatorini bosilganda sahifaga o'tkazadi - faqat ichidagi
// havola/matnga emas. Qator ichidagi tugma, havola, belgilash katagi va
// h.k. o'z ishini qiladi (qator ochilmaydi). Ctrl/Cmd yoki o'rta tugma -
// yangi oynada. Matnni belgilab olish qatorni ochmaydi.
//
// Jadval ma'nosi saqlanadi (role="row"): klaviatura va ekran o'quvchi
// uchun asosiy yo'l - birinchi katakdagi <Link>. Qatorda havola bo'lmasa,
// qatorning o'zi Tab bilan tanlanadi (Enter / Space ochadi).
export default function ClickableRow({ href, className, children }: Props) {
  const router = useRouter();

  function open(newTab: boolean) {
    if (newTab) {
      window.open(href, "_blank", "noopener");
      return;
    }
    startNavProgress();
    router.push(href);
  }

  // Portal orqali chiqarilgan oynalar (Modal, tasdiq) ichidagi bosishlar
  // React daraxti bo'ylab shu qatorga ham keladi - ularni e'tiborsiz qoldiramiz
  function fromInside(e: MouseEvent<HTMLTableRowElement>) {
    return e.currentTarget.contains(e.target as Node);
  }

  function handleClick(e: MouseEvent<HTMLTableRowElement>) {
    if (!fromInside(e) || (e.target as HTMLElement).closest(INTERACTIVE)) return;
    if (window.getSelection()?.toString()) return;
    open(e.metaKey || e.ctrlKey);
  }

  function handleAux(e: MouseEvent<HTMLTableRowElement>) {
    if (e.button !== 1 || !fromInside(e) || (e.target as HTMLElement).closest(INTERACTIVE)) return;
    open(true);
  }

  function handleKey(e: KeyboardEvent<HTMLTableRowElement>) {
    if (e.target !== e.currentTarget) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      open(e.metaKey || e.ctrlKey);
    }
  }

  // Havolasi yo'q qatorni klaviaturadan ham ochish mumkin bo'lsin
  function attach(el: HTMLTableRowElement | null) {
    if (!el) return;
    if (el.querySelector("a[href]")) el.removeAttribute("tabindex");
    else el.tabIndex = 0;
  }

  return (
    <tr
      ref={attach}
      data-clickable-row
      onClick={handleClick}
      onAuxClick={handleAux}
      onKeyDown={handleKey}
      className={`cursor-pointer ${className ?? ""}`}
    >
      {children}
    </tr>
  );
}
