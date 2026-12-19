"use client";

import { useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { startNavProgress } from "@/components/nav-progress";
import Select from "@/components/select";

// Davr tanlash - tugmalar qatori o'rniga bitta ixcham ro'yxat
export default function PeriodSelect({
  value,
  options,
  param = "period",
}: {
  value: string;
  options: { value: string; label: string }[];
  param?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [pending, startTransition] = useTransition();
  return (
    <Select
      value={value}
      disabled={pending}
      aria-label="Davr"
      className="w-[150px] h-9 px-3 rounded-xl border border-border bg-panel text-[13px] font-semibold hover:border-slate-300"
      options={options}
      onChange={(v) => {
        const params = new URLSearchParams(sp.toString());
        params.set(param, v);
        startNavProgress();
        startTransition(() => router.replace(`${pathname}?${params.toString()}`, { scroll: false }));
      }}
    />
  );
}
