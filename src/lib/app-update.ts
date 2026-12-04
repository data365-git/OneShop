"use client";

import { useEffect, useState } from "react";
import localNotes from "@/release-notes.json";

// Yangi versiyani aniqlash: scripts/write-version.mjs har yig'ishda
// public/version.json yozadi va o'sha raqam NEXT_PUBLIC_BUILD_ID bo'lib
// kodga tikiladi. Ochiq tab ikkalasini solishtiradi.

export interface ReleaseNote {
  id: string;
  date: string;
  area: string;
  where: string;
  text: string;
}

const CURRENT = process.env.NEXT_PUBLIC_BUILD_ID ?? "dev";
const KNOWN = new Set((localNotes as ReleaseNote[]).map((n) => n.id));
const EVERY_MS = 15 * 60_000;

interface Remote {
  version: string;
  notes: ReleaseNote[];
}

async function fetchRemote(): Promise<Remote | null> {
  if (CURRENT === "dev") return null;
  try {
    const res = await fetch(`/version.json?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) return null;
    return (await res.json()) as Remote;
  } catch {
    return null; // internet yo'q - jim
  }
}

/** Kirishda: yangi versiya bormi (bo'lsa sahifa to'liq qayta yuklanadi) */
export async function newVersionAvailable(): Promise<boolean> {
  const remote = await fetchRemote();
  return remote !== null && remote.version !== CURRENT;
}

/** Banner uchun: yangi versiya bormi va shu tab bilmaydigan o'zgarishlar */
export function useAppUpdate(): { available: boolean; notes: ReleaseNote[] } {
  const [state, setState] = useState<{ available: boolean; notes: ReleaseNote[] }>({ available: false, notes: [] });

  useEffect(() => {
    let stopped = false;
    const check = async () => {
      const remote = await fetchRemote();
      if (stopped || remote === null || remote.version === CURRENT) return;
      setState({ available: true, notes: (remote.notes ?? []).filter((n) => !KNOWN.has(n.id)) });
    };
    void check();
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    document.addEventListener("visibilitychange", onVisible);
    const timer = setInterval(() => void check(), EVERY_MS);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(timer);
    };
  }, []);

  return state;
}
