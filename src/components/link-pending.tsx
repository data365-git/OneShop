"use client";

import type { ReactNode } from "react";
import { useLinkStatus } from "next/link";
import { Loader2 } from "lucide-react";

/**
 * <Link> ichida ishlatiladi: havola bosilib, yangi sahifa kutilayotganda
 * matn o'rnida aylanuvchi belgi chiqadi (kenglik o'zgarmaydi).
 *
 *   <Link href="..."><LinkPending>2</LinkPending></Link>
 */
export default function LinkPending({ children }: { children: ReactNode }) {
  const { pending } = useLinkStatus();
  return (
    <span className="relative inline-flex items-center justify-center">
      <span className={pending ? "invisible" : undefined}>{children}</span>
      {pending && <Loader2 size={14} className="absolute animate-spin" aria-hidden />}
    </span>
  );
}
