"use client";

import { useCallback, useSyncExternalStore } from "react";

// ⚙ Sahifa sozlamalari - har xodimniki o'z brauzerida, sahifa bo'yicha
// saqlanadi (localStorage, kalit: foydalanuvchi id + sahifa kaliti).
// Ko'rinish/saralash/sahifada nechta - URL'da (server shu bo'yicha
// o'qiydi), ustunlar esa shu yerda.

export interface ColumnPrefs {
  /** Yashirilgan ustun kalitlari (undefined - sahifaning standart tanlovi) */
  hidden?: string[];
  /** Foydalanuvchi tanlagan tartib (bo'sh - standart tartib) */
  order: string[];
}

export interface PagePrefs extends ColumnPrefs {
  /** Oxirgi tanlangan ko'rinish/saralash/hajm - keyingi safar URL bo'sh bo'lsa tiklanadi */
  view?: string;
  sort?: string;
  size?: string;
}

const EMPTY: PagePrefs = { order: [] };
const listeners = new Set<() => void>();
const cache = new Map<string, PagePrefs>();

function userId(): string {
  if (typeof document === "undefined") return "anon";
  return document.querySelector<HTMLElement>("[data-user-id]")?.dataset.userId || "anon";
}

export function storageKey(pageKey: string): string {
  return `oneshop:page:${userId()}:${pageKey}`;
}

export function readPrefs(pageKey: string): PagePrefs {
  const key = storageKey(pageKey);
  const hit = cache.get(key);
  if (hit) return hit;
  let value = EMPTY;
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const p = JSON.parse(raw);
      value = {
        hidden: Array.isArray(p.hidden) ? p.hidden.filter((x: unknown) => typeof x === "string") : undefined,
        order: Array.isArray(p.order) ? p.order.filter((x: unknown) => typeof x === "string") : [],
        view: typeof p.view === "string" ? p.view : undefined,
        sort: typeof p.sort === "string" ? p.sort : undefined,
        size: typeof p.size === "string" ? p.size : undefined,
      };
    }
  } catch {
    // localStorage yopiq bo'lsa - standart ko'rinish
  }
  cache.set(key, value);
  return value;
}

export function writePrefs(pageKey: string, patch: Partial<PagePrefs> | null) {
  const key = storageKey(pageKey);
  const next: PagePrefs = patch === null ? EMPTY : { ...readPrefs(pageKey), ...patch };
  cache.set(key, next);
  try {
    if (patch === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(next));
  } catch {
    // saqlanmasa ham joriy oynada ishlaydi
  }
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function usePagePrefs(pageKey: string): PagePrefs {
  return useSyncExternalStore(
    subscribe,
    () => readPrefs(pageKey),
    () => EMPTY
  );
}

/** Standart tartibga foydalanuvchi tartibini qo'llaydi; yangi ustunlar oxiriga tushadi */
export function orderedKeys(defaults: string[], order: string[]): string[] {
  const known = order.filter((k) => defaults.includes(k));
  return [...known, ...defaults.filter((k) => !known.includes(k))];
}

/** Jadval uchun: ko'rinadigan ustunlar, foydalanuvchi tartibida */
export function usePageColumns<K extends string>(
  pageKey: string,
  columns: readonly { key: K; hidden?: boolean }[]
) {
  const prefs = usePagePrefs(pageKey);
  const hidden = hiddenKeys(prefs, columns);
  const order = orderedKeys(
    columns.map((c) => c.key),
    prefs.order
  ) as K[];
  const visible = order.filter((k) => !hidden.includes(k));
  const isVisible = useCallback((k: K) => !hidden.includes(k), [hidden]);
  return { order, visible, isVisible };
}

/** Foydalanuvchi tanlovi bo'lmasa - ustunlarning standart `hidden` belgisi */
export function hiddenKeys(prefs: PagePrefs, columns: readonly { key: string; hidden?: boolean }[]): string[] {
  return prefs.hidden ?? columns.filter((c) => c.hidden).map((c) => c.key);
}
