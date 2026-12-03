"use client";

import { CopyCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  WEEKDAY_NAME,
  WEEKDAY_SHORT,
  applyHoursToAll,
  isWorkDayValid,
  setWorkDayTime,
  summarizeWorkSchedule,
  toggleWorkDay,
  weeklyHours,
  type WorkDay,
} from "@/lib/staff-core";

const timeInput =
  "px-2 py-1.5 rounded-lg border border-border bg-panel text-sm outline-none focus:border-primary w-[128px] tabular-nums";

/**
 * Ish kunlari va soatlari. Kun yoqilganda oldingi ish kunining soatini oladi;
 * "Hammasiga" - shu kun soatini barcha kunlarga qo'yadi.
 */
export default function WorkScheduleField({ value, onChange }: { value: WorkDay[]; onChange: (v: WorkDay[]) => void }) {
  const summary = summarizeWorkSchedule(value);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {[1, 2, 3, 4, 5, 6, 7].map((w) => {
          const on = value.some((d) => d.weekday === w);
          return (
            <button
              key={w}
              type="button"
              onClick={() => onChange(toggleWorkDay(value, w))}
              aria-pressed={on}
              title={WEEKDAY_NAME[w]}
              className={cn(
                "w-10 h-9 rounded-xl text-sm font-semibold border transition",
                on ? "bg-primary text-white border-primary" : "bg-panel border-border text-ink-soft hover:border-primary/40"
              )}
            >
              {WEEKDAY_SHORT[w]}
            </button>
          );
        })}
      </div>
      {value.length > 0 && (
        <div className="rounded-xl border border-border divide-y divide-border">
          {value.map((d) => (
            <div key={d.weekday} className="flex flex-wrap items-center gap-2 px-3 py-1.5">
              <span className="w-24 shrink-0 text-sm">{WEEKDAY_NAME[d.weekday]}</span>
              <input
                type="time"
                value={d.startsAt}
                onChange={(e) => onChange(setWorkDayTime(value, d.weekday, "startsAt", e.target.value))}
                className={timeInput}
                aria-label={`${WEEKDAY_NAME[d.weekday]} boshlanishi`}
              />
              <span className="text-ink-soft">-</span>
              <input
                type="time"
                value={d.endsAt}
                onChange={(e) => onChange(setWorkDayTime(value, d.weekday, "endsAt", e.target.value))}
                className={cn(timeInput, !isWorkDayValid(d) && "border-danger")}
                aria-label={`${WEEKDAY_NAME[d.weekday]} tugashi`}
              />
              {d.endsAt < d.startsAt && <span className="text-[11px] text-ink-soft">ertasi kuni</span>}
              {value.length > 1 && (
                <button
                  type="button"
                  onClick={() => onChange(applyHoursToAll(value, d.weekday))}
                  className="ml-auto p-1.5 rounded-lg text-ink-soft hover:text-primary hover:bg-primary/10"
                  title="Shu soatni barcha kunlarga qo'yish"
                  aria-label="Hammasiga"
                >
                  <CopyCheck size={15} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      <p className="text-[11px] text-ink-soft">
        {value.length === 0 ? "Ish kunlari belgilanmagan - kechikish hisoblanmaydi" : `${summary.join("; ")} · haftasiga ${weeklyHours(value)} soat`}
      </p>
    </div>
  );
}
