import { describe, expect, it } from "vitest";
import {
  computeForecast,
  consumptionEvents,
  dailySeries,
  stockLevel,
  type FcLot,
  type FcMovement,
  type FcOrderItem,
  type FcProduct,
  type ForecastInput,
} from "../src/lib/forecast";
import { STOCK_REASON } from "../src/lib/stock";

const NOW = new Date("2026-06-30T12:00:00Z");
const day = (n: number) => new Date(NOW.getTime() - n * 86_400_000);

function product(over: Partial<FcProduct> = {}): FcProduct {
  return {
    id: "p1",
    name: "Bitum",
    sku: "BIT-1",
    unitType: "KG",
    isSellable: false,
    hasRecipe: false,
    lowStockThreshold: 0,
    unitQuantity: 1,
    baseCost: 100,
    baseCostCurrency: "UZS",
    ...over,
  };
}
function lot(over: Partial<FcLot> = {}): FcLot {
  return { productId: "p1", warehouseId: "w1", qty: 100, cost: 100, costCurrency: "UZS", createdAt: day(120), ...over };
}
function out(qty: number, at: Date, over: Partial<FcMovement> = {}): FcMovement {
  return {
    productId: "p1",
    warehouseId: "w1",
    type: "OUT",
    reason: STOCK_REASON.BOM_OUT,
    qty,
    at,
    orderId: null,
    ...over,
  };
}
function input(over: Partial<ForecastInput> = {}): ForecastInput {
  return {
    now: NOW,
    windowDays: 30,
    products: [product()],
    lots: [lot()],
    movements: [],
    orderItems: [],
    ...over,
  };
}
const row = (r: ReturnType<typeof computeForecast>, id = "p1") => r.rows.find((x) => x.id === id)!;

describe("computeForecast - run-out", () => {
  it("no history: no_data, no division by zero", () => {
    const r = computeForecast(input());
    const x = row(r);
    expect(x.status).toBe("no_data");
    expect(x.dailyRate).toBe(0);
    expect(x.daysLeft).toBeNull();
    expect(x.runOutDate).toBeNull();
  });

  it("zero stock and no consumption is ignored (idle)", () => {
    const r = computeForecast(input({ lots: [lot({ qty: 0 })] }));
    expect(row(r).status).toBe("idle");
    expect(r.reorder).toHaveLength(0);
  });

  it("zero stock with consumption is 'out' with 0 days left", () => {
    const r = computeForecast(
      input({ lots: [lot({ qty: 0 })], movements: [out(30, day(5)), out(30, day(10)), out(30, day(15))] })
    );
    const x = row(r);
    expect(x.status).toBe("out");
    expect(x.daysLeft).toBe(0);
    expect(r.reorder[0]?.suggestedQty).toBeGreaterThan(0);
  });

  it("daily rate over a full window and bucket thresholds", () => {
    // 30 kunda 300 kg => 10 kg/kun; qoldiq 50 => 5 kun => critical
    const mv = Array.from({ length: 10 }, (_, i) => out(30, day(i * 3 + 1)));
    const r = computeForecast(input({ lots: [lot({ qty: 50 })], movements: mv }));
    const x = row(r);
    expect(x.consumed).toBe(300);
    expect(x.dailyRate).toBeCloseTo(10);
    expect(x.daysLeft).toBeCloseTo(5);
    expect(x.status).toBe("critical");
    expect(x.lowConfidence).toBe(false);
    // 12 kun => soon, 25 => watch, 100 => ok
    expect(row(computeForecast(input({ lots: [lot({ qty: 120 })], movements: mv }))).status).toBe("soon");
    expect(row(computeForecast(input({ lots: [lot({ qty: 250 })], movements: mv }))).status).toBe("watch");
    expect(row(computeForecast(input({ lots: [lot({ qty: 1000 })], movements: mv }))).status).toBe("ok");
  });

  it("new product: effective days shorter than window, low confidence", () => {
    const r = computeForecast(
      input({ lots: [lot({ qty: 20, createdAt: day(3) })], movements: [out(30, day(2))] })
    );
    const x = row(r);
    expect(x.effectiveDays).toBe(3);
    expect(x.dailyRate).toBeCloseTo(10);
    expect(x.lowConfidence).toBe(true);
  });

  it("restores reduce consumption; transfers and adjustments are ignored", () => {
    const mv: FcMovement[] = [
      out(100, day(5)),
      { ...out(40, day(4)), type: "IN", reason: STOCK_REASON.BOM_RETURN },
      out(500, day(3), { reason: STOCK_REASON.TRANSFER_OUT }),
      { ...out(500, day(3)), type: "IN", reason: STOCK_REASON.TRANSFER_IN },
      { ...out(500, day(3)), type: "ADJUST", reason: null },
      { ...out(7, day(2)), type: "WASTE", reason: "Hisobdan chiqarish: singan" },
    ];
    const { events } = consumptionEvents(input({ movements: mv }));
    expect(events.reduce((s, e) => s + e.qty, 0)).toBe(100 - 40 + 7);
  });

  it("warehouse filter uses that warehouse stock and movements only", () => {
    const r = computeForecast(
      input({
        warehouseId: "w2",
        lots: [lot({ warehouseId: "w1", qty: 100 }), lot({ warehouseId: "w2", qty: 10 })],
        movements: [out(60, day(2), { warehouseId: "w1" }), out(30, day(2), { warehouseId: "w2" })],
      })
    );
    const x = row(r);
    expect(x.stock).toBe(10);
    expect(x.consumed).toBe(30);
  });

  it("made-to-order product without lots is skipped", () => {
    const r = computeForecast(input({ products: [product({ hasRecipe: true, isSellable: true })], lots: [] }));
    expect(row(r).status).toBe("skip");
  });
});

describe("double-count guard (OrderItem vs SALE_OUT)", () => {
  const sellable = product({ id: "s1", sku: "S-1", unitType: "DONA", isSellable: true });
  const item = (orderId: string, qty: number, at: Date, over: Partial<FcOrderItem> = {}): FcOrderItem => ({
    orderId,
    productId: "s1",
    qty,
    unitType: "DONA",
    unitPrice: 1000,
    currency: "UZS",
    at,
    orderType: "RETAIL",
    ...over,
  });
  const sale = (orderId: string, qty: number, at: Date): FcMovement => ({
    productId: "s1",
    warehouseId: "w1",
    type: "OUT",
    reason: STOCK_REASON.SALE_OUT,
    qty,
    at,
    orderId,
  });

  it("order with a SALE_OUT movement is counted once (movement), old order via demand", () => {
    const { events } = consumptionEvents(
      input({
        products: [sellable],
        movements: [sale("o1", 5, day(3))],
        orderItems: [item("o1", 5, day(3)), item("o2", 7, day(10))],
      })
    );
    expect(events.filter((e) => e.source === "movement")).toHaveLength(1);
    const demand = events.filter((e) => e.source === "demand");
    expect(demand).toHaveLength(1);
    expect(demand[0].orderId).toBe("o2");
    expect(events.reduce((s, e) => s + e.qty, 0)).toBe(12);
  });

  it("explicit ordersWithSaleMovement also blocks demand (movement outside the loaded window)", () => {
    const { events } = consumptionEvents(
      input({ products: [sellable], orderItems: [item("o9", 4, day(3))], ordersWithSaleMovement: ["o9"] })
    );
    expect(events).toHaveLength(0);
  });

  it("manufacturing orders and mismatched units do not create demand", () => {
    const { events, mixedUnits } = consumptionEvents(
      input({
        products: [sellable],
        orderItems: [item("m1", 3, day(1), { orderType: "MANUFACTURING" }), item("o3", 2, day(1), { unitType: "M2" })],
      })
    );
    expect(events).toHaveLength(0);
    expect(mixedUnits.has("s1")).toBe(true);
  });
});

describe("fast movers", () => {
  const p = product({ id: "s1", sku: "S-1", unitType: "DONA", isSellable: true });
  const oi = (orderId: string, qty: number, at: Date): FcOrderItem => ({
    orderId,
    productId: "s1",
    qty,
    unitType: "DONA",
    unitPrice: 500,
    currency: "UZS",
    at,
    orderType: "POS",
  });

  it("trend vs previous window and revenue", () => {
    const r = computeForecast(
      input({
        products: [p],
        lots: [],
        orderItems: [oi("a", 30, day(5)), oi("b", 30, day(10)), oi("c", 20, day(40))],
      })
    );
    const g = r.fastMovers[0];
    expect(g.unitType).toBe("DONA");
    expect(g.rows[0].cur).toBe(60);
    expect(g.rows[0].prev).toBe(20);
    expect(g.rows[0].trendPct).toBeCloseTo(200);
    expect(g.rows[0].orders).toBe(2);
    expect(g.rows[0].revenue.UZS).toBe(30_000);
  });

  it("no previous sales => 'Yangi', units never mixed in one group", () => {
    const m2 = product({ id: "m", sku: "M-1", unitType: "M2", isSellable: true });
    const r = computeForecast(
      input({
        products: [p, m2],
        lots: [],
        orderItems: [oi("a", 10, day(2)), { ...oi("b", 50, day(2)), productId: "m", unitType: "M2" }],
      })
    );
    expect(r.fastMovers).toHaveLength(2);
    expect(r.fastMovers.every((g) => g.rows.every((x) => x.unitType === g.unitType))).toBe(true);
    expect(r.fastMovers[0].rows[0].isNew).toBe(true);
    expect(r.fastMovers[0].rows[0].trendPct).toBeNull();
  });
});

describe("dead and slow stock", () => {
  it("dead: stock, old lot, idle 60+ days; frozen value per currency", () => {
    const r = computeForecast(
      input({
        lots: [lot({ qty: 10, cost: 200, createdAt: day(200) }), lot({ qty: 5, cost: 3, costCurrency: "USD", createdAt: day(150) })],
        lastActivityAt: { p1: day(90) },
      })
    );
    expect(r.dead).toHaveLength(1);
    expect(r.dead[0].tier).toBe("dead");
    expect(r.dead[0].daysIdle).toBe(90);
    expect(r.dead[0].frozenValue).toEqual({ UZS: 2000, USD: 15 });
  });

  it("slow tier at 30-59 days; fresh stock is not dead; sold recently is not listed", () => {
    expect(computeForecast(input({ lastActivityAt: { p1: day(40) } })).dead[0].tier).toBe("slow");
    // yangi qabul qilingan tovar (10 kun) - hech qachon sotilmagan bo'lsa ham qotmagan
    expect(computeForecast(input({ lots: [lot({ createdAt: day(10) })] })).dead).toHaveLength(0);
    expect(computeForecast(input({ lastActivityAt: { p1: day(5) } })).dead).toHaveLength(0);
  });

  it("never sold but received 100 days ago is dead", () => {
    const r = computeForecast(input({ lots: [lot({ createdAt: day(100) })] }));
    expect(r.dead[0].tier).toBe("dead");
  });
});

describe("reorder suggestion", () => {
  it("covers lead + cover days, minus stock, rounded to unitQuantity", () => {
    // 10 kg/kun, qoldiq 50 => 5 kun <= 7+7 => trigger; (7+30)*10 - 50 = 320
    const mv = Array.from({ length: 10 }, (_, i) => out(30, day(i * 3 + 1)));
    const r = computeForecast(input({ lots: [lot({ qty: 50 })], movements: mv }));
    expect(r.reorder[0].suggestedQty).toBe(320);
    expect(r.reorder[0].basis).toBe("forecast");
    expect(r.reorder[0].estCost).toBe(32_000);
    const r2 = computeForecast(input({ products: [product({ unitQuantity: 25 })], lots: [lot({ qty: 50 })], movements: mv }));
    expect(r2.reorder[0].suggestedQty).toBe(325);
  });

  it("not triggered when plenty of stock", () => {
    const mv = Array.from({ length: 10 }, (_, i) => out(30, day(i * 3 + 1)));
    expect(computeForecast(input({ lots: [lot({ qty: 1000 })], movements: mv })).reorder).toHaveLength(0);
  });

  it("no history: falls back to threshold rule", () => {
    const r = computeForecast(input({ products: [product({ lowStockThreshold: 20 })], lots: [lot({ qty: 8 })] }));
    expect(r.reorder).toHaveLength(1);
    expect(r.reorder[0].basis).toBe("threshold");
    expect(r.reorder[0].suggestedQty).toBe(32); // 20*2 - 8
  });

  it("custom lead/cover days", () => {
    const mv = Array.from({ length: 10 }, (_, i) => out(30, day(i * 3 + 1)));
    const r = computeForecast(input({ lots: [lot({ qty: 50 })], movements: mv, leadDays: 3, coverDays: 10 }));
    expect(r.reorder[0].suggestedQty).toBe(80); // (3+10)*10 - 50
  });
});

describe("helpers", () => {
  it("stockLevel", () => {
    expect(stockLevel(0, 5)).toBe("out");
    expect(stockLevel(3, 5)).toBe("low");
    expect(stockLevel(3, 0)).toBe("ok");
    expect(stockLevel(10, 5)).toBe("ok");
  });

  it("dailySeries buckets by day and clamps negatives", () => {
    const evs = [
      { productId: "p1", qty: 10, at: day(0), orderId: null, source: "movement" as const },
      { productId: "p1", qty: 5, at: day(2), orderId: null, source: "movement" as const },
      { productId: "p1", qty: -9, at: day(3), orderId: null, source: "movement" as const },
    ];
    const s = dailySeries(evs, NOW, 4);
    expect(s).toHaveLength(4);
    expect(s[3].qty).toBe(10);
    expect(s[1].qty).toBe(5);
    expect(s[0].qty).toBe(0);
  });
});

describe("legacy order lines without a recorded unit", () => {
  const kg = product({ id: "k1", sku: "K-1", unitType: "KG", isSellable: true });
  const item = (orderId: string, qty: number, at: Date, over: Partial<FcOrderItem> = {}): FcOrderItem => ({
    orderId, productId: "k1", qty, unitType: "DONA", unitPrice: 1000, currency: "UZS", at, orderType: "RETAIL", ...over,
  });
  it("treats a default 'DONA' line on a KG product as the product's own unit", () => {
    const { events, mixedUnits } = consumptionEvents(
      input({ products: [kg], orderItems: [item("o1", 25, day(2), { productId: "k1", unitType: "DONA" })] })
    );
    expect(mixedUnits.has("k1")).toBe(false);
    expect(events).toHaveLength(1);
    expect(events[0].qty).toBe(25);
  });
  it("still refuses a real unit conflict (M2 line on a KG product)", () => {
    const { events, mixedUnits } = consumptionEvents(
      input({ products: [kg], orderItems: [item("o2", 3, day(2), { productId: "k1", unitType: "M2" })] })
    );
    expect(events).toHaveLength(0);
    expect(mixedUnits.has("k1")).toBe(true);
  });
});
