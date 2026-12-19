import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// eslint-disable-next-line @typescript-eslint/no-unused-vars
const run = vi.fn(async (..._args: unknown[]) => ({ status: "sent", date: "2026-12-19", sent: 1, recipients: 1 }));
vi.mock("@/lib/daily-report", () => ({ runDailyReportJob: (o: unknown) => run(o) }));
vi.mock("@/lib/api", () => ({
  jsonOk: (data: unknown) => Response.json({ ok: true, data }),
  jsonErr: (message: string, status = 400) => Response.json({ ok: false, error: { message } }, { status }),
}));
vi.mock("@/lib/two-factor", () => ({ sameHash: (a: string, b: string) => a.length > 0 && a === b }));

import { GET, POST } from "@/app/api/cron/daily-report/route";

const SECRET = "test-cron-secret";
const call = (fn: typeof GET, url: string, headers: Record<string, string> = {}) => fn(new Request(url, { headers }));
const base = "http://localhost/api/cron/daily-report";

describe("/api/cron/daily-report (CRON_SECRET naqshi)", () => {
  const prev = process.env.CRON_SECRET;
  beforeEach(() => {
    process.env.CRON_SECRET = SECRET;
    run.mockClear();
  });
  afterEach(() => {
    process.env.CRON_SECRET = prev;
  });

  it("secretsiz: 401, job ishlamaydi", async () => {
    expect((await call(GET, base)).status).toBe(401);
    expect(run).not.toHaveBeenCalled();
  });
  it("noto'g'ri secret: 401", async () => {
    expect((await call(GET, base, { "x-cron-secret": "boshqa" })).status).toBe(401);
    expect((await call(GET, `${base}?secret=xato`)).status).toBe(401);
  });
  it("CRON_SECRET sozlanmagan: hech kim kira olmaydi", async () => {
    delete process.env.CRON_SECRET;
    expect((await call(GET, `${base}?secret=`)).status).toBe(401);
    expect((await call(GET, base, { "x-cron-secret": "" })).status).toBe(401);
  });
  it("sarlavha bilan: 200 va job natijasi", async () => {
    const res = await call(GET, base, { "x-cron-secret": SECRET });
    expect(res.status).toBe(200);
    expect((await res.json()).data.status).toBe("sent");
    expect(run).toHaveBeenCalledWith({ force: false, resend: false });
  });
  it("?secret= va POST ham ishlaydi; force/resend uzatiladi", async () => {
    await call(POST, `${base}?secret=${SECRET}&force=1&resend=true`);
    expect(run).toHaveBeenCalledWith({ force: true, resend: true });
  });
  it("job yiqilsa 500 va tushunarli xabar (ichki xato matnisiz)", async () => {
    run.mockRejectedValueOnce(new Error("db password=hunter2"));
    const res = await call(GET, base, { "x-cron-secret": SECRET });
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("hunter2");
  });
});
