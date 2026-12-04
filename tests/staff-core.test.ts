import { describe, expect, it } from "vitest";
import {
  TEMP_PASSWORD_ALPHABET,
  applyHoursToAll,
  attendanceSummary,
  daysToBirthday,
  generateTemporaryPassword,
  groupPassword,
  lateMinutes,
  normalizeTelegram,
  parseWorkSchedule,
  passwordProblem,
  summarizeWorkSchedule,
  tashkentClock,
  toggleWorkDay,
  weeklyHours,
  type WorkDay,
} from "@/lib/staff-core";

const week = (from: number, to: number, startsAt = "09:00", endsAt = "18:00"): WorkDay[] =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ weekday: from + i, startsAt, endsAt }));

describe("vaqtinchalik parol", () => {
  it("faqat alifbodagi belgilar, kerakli uzunlik", () => {
    let i = 0;
    const p = generateTemporaryPassword(() => i++ % TEMP_PASSWORD_ALPHABET.length);
    expect(p).toHaveLength(12);
    expect([...p].every((ch) => TEMP_PASSWORD_ALPHABET.includes(ch))).toBe(true);
    expect(p).not.toMatch(/[il01o]/);
  });
  it("guruhlab ko'rsatadi", () => {
    expect(groupPassword("abcdefghjkmn")).toBe("abcd-efgh-jkmn");
    expect(groupPassword("abcde")).toBe("abcd-e");
  });
});

describe("passwordProblem", () => {
  it("qisqa, harfsiz, raqamsiz parollarni rad etadi", () => {
    expect(passwordProblem("ab1", "ali")).toMatch(/8/);
    expect(passwordProblem("abcdefgh", "ali")).toMatch(/raqam/);
    expect(passwordProblem("12345678", "ali")).toMatch(/harf/);
  });
  it("logindan iborat parolni rad etadi", () => {
    expect(passwordProblem("sotuvchi123", "sotuvchi")).toMatch(/login/);
    expect(passwordProblem("Sotuvchi123", "SOTUVCHI")).toMatch(/login/);
  });
  it("yaxshi parol - null", () => {
    expect(passwordProblem("kuchli parol 2026", "ali")).toBeNull();
  });
});

describe("ish jadvali", () => {
  it("yaroqsiz va takror yozuvlarni tashlaydi, tartiblaydi", () => {
    const s = parseWorkSchedule([
      { weekday: 3, startsAt: "09:00", endsAt: "18:00" },
      { weekday: 1, startsAt: "10:00", endsAt: "19:00" },
      { weekday: 1, startsAt: "08:00", endsAt: "17:00" },
      { weekday: 8, startsAt: "09:00", endsAt: "18:00" },
      { weekday: 2, startsAt: "25:00", endsAt: "18:00" },
      { weekday: 4, startsAt: "09:00", endsAt: "09:00" },
      null,
    ]);
    expect(s.map((d) => d.weekday)).toEqual([1, 3]);
    expect(s[0].startsAt).toBe("10:00");
    expect(parseWorkSchedule("bad")).toEqual([]);
  });
  it("yoqilgan kun oldingi kunning soatini oladi", () => {
    const s = toggleWorkDay([{ weekday: 1, startsAt: "08:00", endsAt: "17:00" }], 2);
    expect(s[1]).toEqual({ weekday: 2, startsAt: "08:00", endsAt: "17:00" });
    expect(toggleWorkDay([], 6)[0]).toEqual({ weekday: 6, startsAt: "09:00", endsAt: "18:00" });
    expect(toggleWorkDay(s, 1).map((d) => d.weekday)).toEqual([2]);
  });
  it("soatni hammasiga qo'yadi", () => {
    const s = applyHoursToAll([...week(1, 2), { weekday: 6, startsAt: "10:00", endsAt: "14:00" }], 6);
    expect(s.every((d) => d.startsAt === "10:00" && d.endsAt === "14:00")).toBe(true);
  });
  it("qisqa ko'rinish", () => {
    expect(summarizeWorkSchedule(week(1, 5))).toEqual(["Du-Ju 09:00-18:00"]);
    expect(summarizeWorkSchedule([...week(1, 5), { weekday: 6, startsAt: "10:00", endsAt: "15:00" }])).toEqual([
      "Du-Ju 09:00-18:00",
      "Sh 10:00-15:00",
    ]);
    expect(summarizeWorkSchedule([...week(1, 2), ...week(4, 4)])).toEqual(["Du, Se, Pa 09:00-18:00"]);
  });
  it("haftalik soat, tungi smena bilan", () => {
    expect(weeklyHours(week(1, 5))).toBe(45);
    expect(weeklyHours([{ weekday: 1, startsAt: "22:00", endsAt: "06:00" }])).toBe(8);
  });
  it("kechikish: kechirimli 5 daqiqa, dam olish kuni hisoblanmaydi", () => {
    const s = week(1, 5);
    expect(lateMinutes(s, 1, "09:05")).toBe(0);
    expect(lateMinutes(s, 1, "09:06")).toBe(6);
    expect(lateMinutes(s, 1, "08:30")).toBe(0);
    expect(lateMinutes(s, 6, "12:00")).toBe(0);
    expect(lateMinutes(s, 2, "09:03", 0)).toBe(3);
  });
});

describe("normalizeTelegram", () => {
  it("turli ko'rinishlarni username'ga keltiradi", () => {
    expect(normalizeTelegram("@ali_vali")).toBe("ali_vali");
    expect(normalizeTelegram("https://t.me/ali_vali")).toBe("ali_vali");
    expect(normalizeTelegram("t.me/ali_vali")).toBe("ali_vali");
    expect(normalizeTelegram("  ")).toBeNull();
    expect(normalizeTelegram(null)).toBeNull();
  });
  it("yaroqsizi - false", () => {
    expect(normalizeTelegram("ab")).toBe(false);
    expect(normalizeTelegram("1abcde")).toBe(false);
    expect(normalizeTelegram("ali vali")).toBe(false);
  });
});

describe("daysToBirthday", () => {
  it("bugun, keyinroq va yil oxiridan o'tish", () => {
    expect(daysToBirthday("1990-12-03", "2026-12-03")).toBe(0);
    expect(daysToBirthday("1990-12-10", "2026-12-03")).toBe(7);
    expect(daysToBirthday("1990-01-01", "2026-12-31")).toBe(1);
    expect(daysToBirthday("1990-12-01", "2026-12-03")).toBe(363);
  });
  it("29-fevral kabisa bo'lmagan yilda 28-fevral", () => {
    expect(daysToBirthday("2000-02-29", "2027-02-28")).toBe(0);
    expect(daysToBirthday("2000-02-29", "2028-02-28")).toBe(1);
  });
});

describe("davomat", () => {
  it("UTC vaqtni Toshkentga o'tkazadi", () => {
    // 2026-12-06 yakshanba 20:30 UTC = 2026-12-07 dushanba 01:30 Toshkent
    expect(tashkentClock("2026-12-06T20:30:00Z")).toEqual({ date: "2026-12-07", weekday: 1, time: "01:30" });
    expect(tashkentClock("2026-12-06T04:10:00Z")).toEqual({ date: "2026-12-06", weekday: 7, time: "09:10" });
  });
  it("kunlar, soatlar va kechikishlar (kundagi birinchi kelish)", () => {
    const s = week(1, 5);
    const r = attendanceSummary(
      [
        // Du 7-dek: 09:20 keldi, keyin 14:00 qayta
        { clockIn: "2026-12-07T04:20:00Z", clockOut: "2026-12-07T08:00:00Z", totalHours: 3.7 },
        { clockIn: "2026-12-07T09:00:00Z", clockOut: "2026-12-07T13:00:00Z", totalHours: 4 },
        // Se 8-dek: o'z vaqtida
        { clockIn: "2026-12-08T03:58:00Z", clockOut: null, totalHours: null },
        // Sh 12-dek: dam olish kuni - kechikish emas
        { clockIn: "2026-12-12T07:00:00Z", clockOut: "2026-12-12T10:00:00Z", totalHours: 3 },
      ],
      s
    );
    expect(r).toEqual({ days: 3, hours: 10.7, minutes: 642, lateDays: 1, lateMinutes: 20 });
    expect(attendanceSummary([], s)).toEqual({ days: 0, hours: 0, minutes: 0, lateDays: 0, lateMinutes: 0 });
  });
});

describe("davomat: workedMinutes / autoCloseAt", () => {
  it("tanaffusni ayiradi, ochiq tanaffus oxirigacha hisoblanadi", async () => {
    const { workedMinutes } = await import("@/lib/staff-core");
    const inAt = "2026-12-03T04:00:00.000Z"; // 09:00 Toshkent
    expect(workedMinutes(inAt, "2026-12-03T13:00:00.000Z")).toBe(540);
    expect(
      workedMinutes(inAt, "2026-12-03T13:00:00.000Z", [
        { pauseStart: "2026-12-03T08:00:00.000Z", pauseEnd: "2026-12-03T09:00:00.000Z" },
      ])
    ).toBe(480);
    expect(workedMinutes(inAt, "2026-12-03T06:00:00.000Z", [{ pauseStart: "2026-12-03T05:30:00.000Z", pauseEnd: null }])).toBe(90);
    expect(workedMinutes(inAt, inAt)).toBe(0);
  });

  it("unutilgan yozuv jadval tugashida, jadval bo'lmasa kelish vaqtida yopiladi", async () => {
    const { autoCloseAt } = await import("@/lib/staff-core");
    const inAt = "2026-12-03T04:10:00.000Z"; // payshanba 09:10 Toshkent
    const sched = [{ weekday: 4, startsAt: "09:00", endsAt: "18:00" }];
    expect(autoCloseAt(inAt, sched).toISOString()).toBe("2026-12-03T13:00:00.000Z");
    expect(autoCloseAt(inAt, []).toISOString()).toBe(inAt);
    // Jadval tugaganidan keyin kelgan bo'lsa - 0 soat
    expect(autoCloseAt("2026-12-03T14:00:00.000Z", sched).toISOString()).toBe("2026-12-03T14:00:00.000Z");
  });
});

describe("davomat: fmtDuration / hoursToMinutes", () => {
  it("o'nlik soatni daqiqaga va o'qiladigan ko'rinishga o'giradi", async () => {
    const { fmtDuration, hoursToMinutes } = await import("@/lib/staff-core");
    expect(hoursToMinutes(0.43)).toBe(26);
    expect(hoursToMinutes(null)).toBe(0);
    expect(fmtDuration(26)).toBe("26 daq");
    expect(fmtDuration(0)).toBe("0 daq");
    expect(fmtDuration(420)).toBe("7 soat");
    expect(fmtDuration(425)).toBe("7 soat 05 daq");
  });
});
