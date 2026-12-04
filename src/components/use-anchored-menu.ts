"use client";

import { useCallback, useEffect, useLayoutEffect, type RefObject } from "react";

// Ochiladigan ro'yxatni (`position: fixed`) tugma/maydon yoniga joylaydi:
// - modal yoki `overflow` konteyner ichida kesilib qolmaydi;
// - pastda joy bo'lmasa tepaga ochiladi;
// - scroll va o'lcham o'zgarganda qayta joylanadi.
//
// Ota elementda transform/backdrop-filter bo'lsa, fixed shunga nisbatan
// bo'ladi - (0,0) qayerga tushganini o'lchab, farqini to'g'rilaymiz.
export function useAnchoredMenu(
  open: boolean,
  anchorRef: RefObject<HTMLElement | null>,
  menuRef: RefObject<HTMLElement | null>,
  deps: unknown[] = [],
  maxHeight = 288
) {
  const place = useCallback(() => {
    const anchor = anchorRef.current;
    const menu = menuRef.current;
    if (!anchor || !menu) return;
    const t = anchor.getBoundingClientRect();
    menu.style.minWidth = `${t.width}px`;
    menu.style.maxHeight = `${maxHeight}px`;
    menu.style.top = "0px";
    menu.style.left = "0px";
    const origin = menu.getBoundingClientRect();
    const mh = menu.offsetHeight;
    const mw = menu.offsetWidth;
    const below = window.innerHeight - t.bottom - 8;
    const above = t.top - 8;
    const up = below < Math.min(mh, 220) && above > below;
    const maxH = Math.max(120, Math.min(maxHeight, (up ? above : below) - 6));
    menu.style.maxHeight = `${maxH}px`;
    const h = Math.min(mh, maxH);
    const top = up ? t.top - 6 - h : t.bottom + 6;
    const left = Math.max(8, Math.min(t.left, window.innerWidth - 8 - mw));
    menu.style.top = `${top - origin.top}px`;
    menu.style.left = `${left - origin.left}px`;
    menu.style.visibility = "visible";
  }, [anchorRef, menuRef, maxHeight]);

  useLayoutEffect(() => {
    if (open) place();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, place, ...deps]);

  useEffect(() => {
    if (!open) return;
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, place]);
}
