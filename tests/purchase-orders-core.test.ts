import { describe, it, expect } from "vitest";
import { computeStatus, remaining, validateReceive } from "@/lib/purchase-orders";

const items = () => [
  { id: "a", qty: 10, receivedQty: 0 },
  { id: "b", qty: 5, receivedQty: 0 },
];

describe("purchase orders core", () => {
  it("status o'tishlari", () => {
    expect(computeStatus(items())).toBe("ORDERED");
    expect(computeStatus([{ id: "a", qty: 10, receivedQty: 3 }, { id: "b", qty: 5, receivedQty: 0 }])).toBe("PARTIAL");
    expect(computeStatus([{ id: "a", qty: 10, receivedQty: 10 }, { id: "b", qty: 5, receivedQty: 5 }])).toBe("RECEIVED");
    expect(computeStatus(items(), true)).toBe("CANCELLED");
  });
  it("ortiqcha kirim bloklanadi", () => {
    expect(validateReceive(items(), [{ itemId: "a", qty: 11 }])).toMatch(/qolgan/);
    expect(validateReceive(items(), [{ itemId: "a", qty: 6 }, { itemId: "a", qty: 5 }])).toMatch(/qolgan/);
    expect(validateReceive(items(), [{ itemId: "x", qty: 1 }])).not.toBeNull();
    expect(validateReceive(items(), [{ itemId: "a", qty: 0 }])).not.toBeNull();
    expect(validateReceive(items(), [{ itemId: "a", qty: 10 + 1e-9 }])).toBeNull();
  });
  it("qisman, keyin to'liq", () => {
    const it = items();
    expect(validateReceive(it, [{ itemId: "a", qty: 4 }])).toBeNull();
    it[0].receivedQty = 4;
    expect(remaining(it[0])).toBe(6);
    expect(computeStatus(it)).toBe("PARTIAL");
    expect(validateReceive(it, [{ itemId: "a", qty: 7 }])).not.toBeNull();
    it[0].receivedQty = 10;
    it[1].receivedQty = 5;
    expect(computeStatus(it)).toBe("RECEIVED");
  });
});
