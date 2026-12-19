"use client";

import { phoneMatches } from "@/lib/phone-search-core";
import { useEffect, useMemo, useState } from "react";

export interface ClientSearchOption {
  id: string;
  name: string;
  phone: string | null;
  /** Mijoz kompaniyasi (ism alohida); qidiruv ham shu bo'yicha */
  companyName?: string | null;
}

/**
 * Mijoz qidiruvi: avval sahifaga yuklangan ro'yxatdan (darhol), keyin
 * serverdan (`/api/clients?q=`, 250 ms debounce) - shunda eski mijozlar ham
 * topiladi. Natija: mahalliy mosliklar + serverdan kelganlar (takrorsiz).
 */
export function useClientSearch<T extends ClientSearchOption>(local: T[], query: string, take = 20) {
  const q = query.trim();
  const [remote, setRemote] = useState<{ q: string; list: ClientSearchOption[] } | null>(null);
  const [loadingQ, setLoadingQ] = useState<string | null>(null);

  useEffect(() => {
    if (q.length < 2) return;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setLoadingQ(q);
      try {
        const res = await fetch(`/api/clients?q=${encodeURIComponent(q)}&take=${take}`, { signal: ctrl.signal });
        const data = await res.json().catch(() => null);
        if (data?.ok && Array.isArray(data.data?.clients)) setRemote({ q, list: data.data.clients });
      } catch {
        // tarmoq xatosi yoki bekor qilindi - mahalliy natija qoladi
      } finally {
        setLoadingQ((cur) => (cur === q ? null : cur));
      }
    }, 250);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q, take]);

  const matches = useMemo(() => {
    const lq = q.toLowerCase();
    if (!lq) return local as ClientSearchOption[];
    const own: ClientSearchOption[] = local.filter(
      (c) =>
        c.name.toLowerCase().includes(lq) ||
        (c.companyName ?? "").toLowerCase().includes(lq) ||
        (c.phone ?? "").toLowerCase().includes(lq) ||
        phoneMatches(c.phone, q)
    );
    if (!remote || remote.q !== q) return own;
    const seen = new Set(own.map((c) => c.id));
    return [...own, ...remote.list.filter((c) => !seen.has(c.id))];
  }, [local, remote, q]);

  return { matches, searching: q.length >= 2 && loadingQ === q };
}

/**
 * Yopiq tanlagich tugmasida bosilgan harf/raqam (combobox typeahead).
 * Ctrl/Alt/Meta bilan bosilganlar va maxsus tugmalar - null.
 */
export function typeaheadChar(e: { key: string; ctrlKey: boolean; altKey: boolean; metaKey: boolean }): string | null {
  if (e.ctrlKey || e.altKey || e.metaKey) return null;
  if (e.key.length !== 1 || e.key === " ") return null;
  return e.key;
}

/** Fokus kelganda kursorni matn oxiriga qo'yadi (typeahead bilan ochilgan qidiruv uchun). */
export function caretToEnd(e: { currentTarget: HTMLInputElement }) {
  const el = e.currentTarget;
  const n = el.value.length;
  try {
    el.setSelectionRange(n, n);
  } catch {
    // ba'zi input turlari selection'ni qo'llamaydi
  }
}
