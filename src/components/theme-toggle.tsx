"use client";

import { useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";
import { cn } from "@/lib/utils";

// Yorug' / qorong'i rejimni almashtirish. Tanlov localStorage'da saqlanadi;
// birinchi chizishdagi holatni app/layout.tsx'dagi inline skript qo'yadi.

// <html> klassini kuzatamiz — holatning yagona manbai shu klass.
function subscribe(cb: () => void) {
  const obs = new MutationObserver(cb);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => obs.disconnect();
}
const getSnapshot = () => document.documentElement.classList.contains("dark");
const getServerSnapshot = () => false;

export default function ThemeToggle({ className }: { className?: string }) {
  const dark = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  function toggle() {
    const root = document.documentElement;
    const next = !root.classList.contains("dark");
    const apply = () => {
      root.classList.toggle("dark", next);
      try {
        localStorage.setItem("theme", next ? "dark" : "light");
      } catch {}
    };

    apply();
  }

  return (
    <button
      type="button"
      onClick={toggle}
      className={cn(
        "relative w-[42px] h-[42px] rounded-xl border border-border bg-panel grid place-items-center text-ink-soft hover:text-ink hover:bg-panel-2 transition-colors",
        className
      )}
      aria-label={dark ? "Yorug' rejim" : "Qorong'i rejim"}
      title={dark ? "Yorug' rejim" : "Qorong'i rejim"}
    >
      <Sun
        size={18}
        className={cn(
          "absolute transition-[rotate,scale,opacity] duration-200",
          dark ? "rotate-0 scale-100 opacity-100" : "-rotate-90 scale-0 opacity-0"
        )}
      />
      <Moon
        size={18}
        className={cn(
          "absolute transition-[rotate,scale,opacity] duration-200",
          dark ? "rotate-90 scale-0 opacity-0" : "rotate-0 scale-100 opacity-100"
        )}
      />
    </button>
  );
}
