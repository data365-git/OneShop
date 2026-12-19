"use client";

import { useEffect, useSyncExternalStore } from "react";
import { usePathname, useSearchParams } from "next/navigation";

// Yuqoridagi ingichka ko'k chiziq: sahifa almashayotganini bildiradi.
// Ichki havola bosilganda o'zi boshlanadi; router.push() dan oldin
// `startNavProgress()` chaqiring. Yangi sahifa chizilganda (manzil
// o'zgarganda) tugaydi. Tez o'tishlarda (150 ms dan kam) ko'rinmaydi.
//
//   import { startNavProgress } from "@/components/nav-progress";
//   startNavProgress(); router.push(href);

type State = "idle" | "loading" | "done";

let state: State = "idle";
let safety: ReturnType<typeof setTimeout> | undefined;
let fade: ReturnType<typeof setTimeout> | undefined;
let navigations = 0;
let lastKey: string | null = null;
let startedAt = 0;
const listeners = new Set<() => void>();

function set(next: State) {
  state = next;
  listeners.forEach((l) => l());
}

export function startNavProgress() {
  if (typeof window === "undefined") return;
  clearTimeout(fade);
  clearTimeout(safety);
  startedAt = Date.now();
  set("loading");
  // Manzil o'zgarmasa (shu sahifaning o'zi) - chiziq osilib qolmasin
  safety = setTimeout(doneNavProgress, 10000);
}

export function doneNavProgress() {
  clearTimeout(safety);
  if (state !== "loading") return;
  // Chiziq hali ko'rinmagan bo'lsa - shunchaki o'chadi
  if (Date.now() - startedAt < 160) {
    set("idle");
    return;
  }
  set("done");
  fade = setTimeout(() => set("idle"), 450);
}

/** Shu oynada ilova ichida kamida bitta o'tish bo'lganmi (Orqaga tugmasi uchun) */
export function hasInAppHistory() {
  return navigations > 0;
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

function isInternalNav(e: MouseEvent): boolean {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return false;
  const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
  if (!a || a.hasAttribute("download")) return false;
  if (a.target && a.target !== "_self") return false;
  let url: URL;
  try {
    url = new URL(a.href, window.location.href);
  } catch {
    return false;
  }
  if (url.origin !== window.location.origin) return false;
  // Faqat #yakor yoki aynan shu manzil - sahifa almashmaydi
  if (url.pathname === window.location.pathname && url.search === window.location.search) return false;
  // API/fayl yuklash havolalari
  if (url.pathname.startsWith("/api/")) return false;
  return true;
}

export default function NavProgress() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const current = useSyncExternalStore(subscribe, () => state, () => "idle" as State);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (isInternalNav(e)) startNavProgress();
    };
    const onPop = () => startNavProgress();
    document.addEventListener("click", onClick, true);
    window.addEventListener("popstate", onPop);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("popstate", onPop);
    };
  }, []);

  // Yangi manzil chizildi - tugatamiz
  useEffect(() => {
    const key = `${pathname}?${search}`;
    if (lastKey !== null && lastKey !== key) navigations += 1;
    lastKey = key;
    doneNavProgress();
  }, [pathname, search]);

  return (
    <div aria-hidden className="fixed top-0 inset-x-0 z-[90] h-[2px] pointer-events-none print:hidden">
      <div data-state={current} className="nav-progress h-full w-full bg-primary" />
    </div>
  );
}
