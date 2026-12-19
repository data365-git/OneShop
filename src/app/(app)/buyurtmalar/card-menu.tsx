"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { MoreHorizontal } from "lucide-react";
import { useAnchoredMenu } from "@/components/use-anchored-menu";
import { cn } from "@/lib/utils";

export interface CardMenuItem {
  key: string;
  label: string;
  icon?: ReactNode;
  danger?: boolean;
  /** Ro'yxatni bo'luvchi chiziq shu elementdan oldin */
  separatorBefore?: boolean;
  onSelect: () => void;
}

/**
 * Kanban kartasidagi "..." menyusi. `position: fixed` + portal: ustunning
 * `overflow` chegarasida kesilmaydi, pastda joy bo'lmasa tepaga ochiladi.
 * Esc, strelka tugmalari va Tab bilan boshqariladi.
 */
export default function CardMenu({
  label,
  items,
  className,
}: {
  label: string;
  items: CardMenuItem[];
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useAnchoredMenu(open, anchorRef, menuRef, [items.length], 360);

  useEffect(() => {
    if (!open) return;
    const first = menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]');
    first?.focus();
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (menuRef.current?.contains(t) || anchorRef.current?.contains(t)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  function close(focusBack = true) {
    setOpen(false);
    if (focusBack) anchorRef.current?.focus();
  }

  function onMenuKey(e: React.KeyboardEvent<HTMLDivElement>) {
    const els = Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
    const i = els.indexOf(document.activeElement as HTMLElement);
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      els[(i + 1) % els.length]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      els[(i - 1 + els.length) % els.length]?.focus();
    } else if (e.key === "Home") {
      e.preventDefault();
      els[0]?.focus();
    } else if (e.key === "End") {
      e.preventDefault();
      els[els.length - 1]?.focus();
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  }

  return (
    <>
      <button
        ref={anchorRef}
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className={cn(
          "w-9 h-9 grid place-items-center rounded-lg text-ink-soft hover:bg-panel-2 hover:text-ink",
          className
        )}
      >
        <MoreHorizontal size={16} aria-hidden />
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label={label}
            onKeyDown={onMenuKey}
            onClick={(e) => e.stopPropagation()}
            style={{ position: "fixed", visibility: "hidden" }}
            className="z-[70] w-56 overflow-auto rounded-xl border border-border bg-panel shadow-pop p-1"
          >
            {items.map((it) => (
              <div key={it.key}>
                {it.separatorBefore && <div role="separator" className="my-1 h-px bg-border" />}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    close(false);
                    it.onSelect();
                  }}
                  className={cn(
                    "w-full flex items-center gap-2 text-left px-3 py-2 min-h-9 rounded-lg text-[13px] font-semibold hover:bg-panel-2 focus-visible:bg-panel-2 outline-none",
                    it.danger && "text-danger"
                  )}
                >
                  {it.icon}
                  {it.label}
                </button>
              </div>
            ))}
          </div>,
          document.body
        )}
    </>
  );
}
