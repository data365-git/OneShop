import { beforeEach, describe, expect, it, vi } from "vitest";

// Moliya yordamchilari soxta: qaysi yozuvlar yaratilishini tekshiramiz
const addDebt = vi.fn(async () => null as string | null);
const recordPay = vi.fn(async () => ({ payment: { id: "p1" }, warnings: [] as string[] }));
vi.mock("../src/lib/finance", () => ({
  addSupplierLotDebt: (...a: unknown[]) => (addDebt as (...x: unknown[]) => unknown)(...a),
  recordReceiptPayment: (...a: unknown[]) => (recordPay as (...x: unknown[]) => unknown)(...a),
  latestUsdRate: async () => null,
}));
vi.mock("../src/lib/stock", () => ({ receiveLot: vi.fn(), STOCK_REASON: { RECEIPT: "Kirim" } }));
vi.mock("../src/lib/api", () => ({
  ApiError: class ApiError extends Error {
    constructor(m: string, public status: number, public code: string) {
      super(m);
    }
  },
}));

import { applyReceiptFinance } from "../src/lib/receipt";

const lots = [
  { lotId: "l1", label: "A +10", qty: 10, baseCost: 100, currency: "UZS" as const },
  { lotId: "l2", label: "B +5", qty: 5, baseCost: 200, currency: "UZS" as const },
];
const tx = (acc: { id: string; currency: string } | null) =>
  ({ account: { findUnique: vi.fn(async () => acc) } }) as never;

beforeEach(() => {
  addDebt.mockClear();
  recordPay.mockClear();
});

describe("applyReceiptFinance: qarz va kassa yozuvi", () => {
  it("to'lovsiz kirim: har partiyaga qarz yoziladi, kassa chiqimi yo'q", async () => {
    await applyReceiptFinance(tx(null), { supplierId: "s1", lots, extras: [], docLabel: "KR-1", sourceId: "x" });
    expect(addDebt).toHaveBeenCalledTimes(2);
    expect(recordPay).not.toHaveBeenCalled();
    expect((addDebt.mock.calls[0] as unknown[])[1]).toMatchObject({ supplierId: "s1", lotId: "l1", amount: 1000 });
    expect((addDebt.mock.calls[1] as unknown[])[1]).toMatchObject({ lotId: "l2", amount: 1000 });
  });

  it("to'langan summa bo'lsa: qarz + kassadan chiqim (ta'minotchi bilan)", async () => {
    await applyReceiptFinance(tx({ id: "a1", currency: "UZS" }), {
      supplierId: "s1",
      lots,
      extras: [],
      payment: { accountId: "a1", amount: 500, extrasPaid: false },
      docLabel: "KR-1",
      sourceId: "x",
    });
    expect(addDebt).toHaveBeenCalledTimes(2);
    expect(recordPay).toHaveBeenCalledTimes(1);
    expect((recordPay.mock.calls[0] as unknown[])[1]).toMatchObject({ accountId: "a1", amount: 500, counterpartyId: "s1" });
  });

  it("xarajat ham to'langan bo'lsa: alohida chiqim (ta'minotchisiz)", async () => {
    await applyReceiptFinance(tx({ id: "a1", currency: "UZS" }), {
      supplierId: "s1",
      lots,
      extras: [{ amount: 300, currency: "UZS", note: "logistika" }],
      payment: { accountId: "a1", amount: 0, extrasPaid: true },
      docLabel: "KR-1",
      sourceId: "x",
    });
    expect(recordPay).toHaveBeenCalledTimes(1);
    expect((recordPay.mock.calls[0] as unknown[])[1]).toMatchObject({ amount: 300, counterpartyId: null });
  });

  it("jamidan ko'p to'lov rad etiladi va hech narsa yozilmaydi", async () => {
    await expect(
      applyReceiptFinance(tx({ id: "a1", currency: "UZS" }), {
        supplierId: "s1",
        lots,
        extras: [],
        payment: { accountId: "a1", amount: 5000, extrasPaid: false },
        docLabel: "KR-1",
        sourceId: "x",
      })
    ).rejects.toThrow(/ko'p/);
    expect(addDebt).not.toHaveBeenCalled();
    expect(recordPay).not.toHaveBeenCalled();
  });

  it("ta'minotchisiz to'lov rad etiladi", async () => {
    await expect(
      applyReceiptFinance(tx({ id: "a1", currency: "UZS" }), {
        supplierId: null,
        lots,
        extras: [],
        payment: { accountId: "a1", amount: 100, extrasPaid: false },
        docLabel: "KR-1",
        sourceId: "x",
      })
    ).rejects.toThrow(/yetkazib beruvchini/);
  });

  it("ta'minotchisiz kirim: qarz yozilmaydi", async () => {
    await applyReceiptFinance(tx(null), { supplierId: null, lots, extras: [], docLabel: "KR-1", sourceId: "x" });
    expect(addDebt).not.toHaveBeenCalled();
  });

  it("xarajat valyutasi hisobnikidan farq qilsa 'to'landi' rad etiladi", async () => {
    await expect(
      applyReceiptFinance(tx({ id: "a1", currency: "UZS" }), {
        supplierId: "s1",
        lots,
        extras: [{ amount: 10, currency: "USD" }],
        payment: { accountId: "a1", amount: 0, extrasPaid: true },
        docLabel: "KR-1",
        sourceId: "x",
      })
    ).rejects.toThrow(/valyutasi mos/);
  });
});
