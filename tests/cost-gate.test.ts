import { describe, expect, it } from "vitest";
import { CostGate, CostGateError } from "../src/server/cost-gate";
import { LocalDatabase } from "../src/server/database";

describe("CostGate", () => {
  it("requires explicit confirmation and permits a single matching use", () => {
    const database = new LocalDatabase(":memory:");
    const gate = new CostGate(database);
    const preview = gate.create("inventory", 1, "test search", "query-a");

    expect(() =>
      gate.consume(preview.id, "inventory", 1, "query-a"),
    ).toThrowError(CostGateError);

    gate.confirm(preview.id);
    const consumed = gate.consume(preview.id, "inventory", 1, "query-a");
    expect(consumed.consumed).toBe(true);
    expect(consumed.maximumCostUsd).toBeCloseTo(0.002);
    expect(() =>
      gate.consume(preview.id, "inventory", 1, "query-a"),
    ).toThrowError(/already been used/);
    database.close();
  });

  it("binds confirmation to endpoint, count and request fingerprint", () => {
    const database = new LocalDatabase(":memory:");
    const gate = new CostGate(database);
    const preview = gate.create("price_premium", 1, "valuation", "vin-a");
    gate.confirm(preview.id);

    expect(() =>
      gate.consume(preview.id, "price_premium_plus", 1, "vin-a"),
    ).toThrowError(/does not match/);
    database.close();
  });
});
