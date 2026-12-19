"use client";

import { useEffect, type RefObject } from "react";

// Oynalar (Modal, tasdiq oynasi, telefondagi menyu) uchun umumiy yordamchilar:
//  - sahifa aylanishini qulflash - hisoblagich bilan, ustma-ust oynalar
//    bir-birining holatini buzmaydi;
//  - qatlamlar to'plami: Esc / Tab faqat eng ustki oynaga tegishli;
//  - fokus tuzog'i: ochilganda fokus ichkariga o'tadi, Tab ichkarida
//    aylanadi, yopilganda fokus ochgan tugmaga qaytadi.

// ── Aylanishni qulflash ────────────────────────────────────────────────
let scrollLocks = 0;

/** Sahifa aylanishini qulflaydi. Qaytgan funksiya qulfni bir marta ochadi. */
export function lockScroll(): () => void {
  if (typeof document === "undefined") return () => {};
  scrollLocks += 1;
  if (scrollLocks === 1) document.documentElement.setAttribute("data-scroll-locked", "");
  let released = false;
  return () => {
    if (released) return;
    released = true;
    scrollLocks = Math.max(0, scrollLocks - 1);
    if (scrollLocks === 0) document.documentElement.removeAttribute("data-scroll-locked");
  };
}

// ── Qatlamlar ──────────────────────────────────────────────────────────
const layers: HTMLElement[] = [];

/** Shu element eng ustki ochiq oynami (Esc shunga tegishlimi) */
export function isTopLayer(el: HTMLElement | null | undefined): boolean {
  return !!el && layers[layers.length - 1] === el;
}

/** Biror oyna ochiqmi (sahifadagi panel Esc'ni oynaga qoldirishi uchun) */
export function hasOpenLayer(): boolean {
  return layers.length > 0;
}

// ── Fokus tarixi: oynani kim ochganini bilish uchun ────────────────────
// (autoFocus oyna effektidan oldin fokusni ichkariga olib ketadi)
const focusHistory: HTMLElement[] = [];
if (typeof document !== "undefined") {
  document.addEventListener(
    "focusin",
    (e) => {
      const t = e.target;
      if (!(t instanceof HTMLElement)) return;
      focusHistory.push(t);
      if (focusHistory.length > 12) focusHistory.shift();
    },
    true
  );
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), iframe, [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';
const FIRST_FIELD =
  '[data-autofocus], input:not([disabled]):not([type="hidden"]):not([readonly]):not([type="checkbox"]):not([type="radio"]), textarea:not([disabled]):not([readonly]), select:not([disabled])';

function visible(el: HTMLElement) {
  return el.getClientRects().length > 0 && !el.closest("[inert]");
}

export function focusablesIn(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(visible);
}

export interface FocusTrapOptions {
  /**
   * "first-field" (standart) - birinchi maydon (sichqoncha/klaviaturali
   * qurilmada; telefonda klaviatura o'zi ochilib ketmasin - oynaning o'zi);
   * "container" - oynaning o'zi; yoki aniq element.
   */
  initialFocus?: "first-field" | "container" | RefObject<HTMLElement | null>;
  /** Yopilganda fokusni ochgan elementga qaytarish (standart: true) */
  restoreFocus?: boolean;
}

/**
 * `ref` elementi ochiq turganda: qatlamlar to'plamiga qo'shiladi, fokus
 * ichkariga o'tadi va Tab ichkarida aylanadi. Element `tabIndex={-1}`
 * bo'lishi kerak (fokus oynaning o'ziga tushishi mumkin).
 */
export function useFocusTrap(ref: RefObject<HTMLElement | null>, active: boolean, opts: FocusTrapOptions = {}) {
  const { initialFocus = "first-field", restoreFocus = true } = opts;

  useEffect(() => {
    const root = ref.current;
    if (!active || !root) return;

    // Kim ochdi: oynadan tashqaridagi oxirgi fokuslangan element
    let opener: HTMLElement | null = null;
    const current = document.activeElement as HTMLElement | null;
    if (current && current !== document.body && !root.contains(current)) opener = current;
    else {
      for (let i = focusHistory.length - 1; i >= 0; i--) {
        const el = focusHistory[i];
        if (!root.contains(el) && el.isConnected) {
          opener = el;
          break;
        }
      }
    }

    layers.push(root);

    // Boshlang'ich fokus (autoFocus allaqachon ichkariga olgan bo'lsa - tegmaymiz)
    if (!root.contains(document.activeElement)) {
      let target: HTMLElement | null = null;
      if (typeof initialFocus === "object") target = initialFocus.current;
      else if (initialFocus === "first-field") {
        const fine = window.matchMedia?.("(pointer: fine)").matches ?? true;
        if (fine) {
          target = Array.from(root.querySelectorAll<HTMLElement>(FIRST_FIELD)).find(visible) ?? null;
        }
      }
      (target ?? root).focus({ preventScroll: true });
    }

    function onKey(e: KeyboardEvent) {
      if (e.key !== "Tab" || !isTopLayer(root) || !root) return;
      const items = focusablesIn(root);
      if (items.length === 0) {
        e.preventDefault();
        root.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const at = document.activeElement;
      if (e.shiftKey && (at === first || at === root)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && at === last) {
        e.preventDefault();
        first.focus();
      }
    }

    // Fokus tashqariga chiqib ketsa (sichqoncha bilan orqa fonga) - qaytaramiz
    function onFocusIn(e: FocusEvent) {
      if (!isTopLayer(root) || !root) return;
      const t = e.target as Node | null;
      if (!t || root.contains(t)) return;
      if (t instanceof Element && t.closest("[data-trap-ignore]")) return;
      (focusablesIn(root)[0] ?? root).focus({ preventScroll: true });
    }

    root.addEventListener("keydown", onKey);
    document.addEventListener("focusin", onFocusIn);
    return () => {
      root.removeEventListener("keydown", onKey);
      document.removeEventListener("focusin", onFocusIn);
      const i = layers.lastIndexOf(root);
      if (i >= 0) layers.splice(i, 1);
      if (restoreFocus && opener && opener.isConnected) {
        // Ochgan element o'zi yopilayotgan boshqa oyna ichida bo'lsa ham xato bermaydi
        opener.focus({ preventScroll: true });
      }
    };
    // initialFocus ob'ekti har renderda yangi - faqat ochilish/yopilishda ishlaymiz
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, ref, restoreFocus]);
}
