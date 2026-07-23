import { afterEach, describe, expect, it, vi } from "vitest";
import { LocalDatabase } from "../src/server/database";
import { getNhtsaResearch, getUsdCnyRate } from "../src/server/external";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("public data adapters", () => {
  it("accepts NHTSA's documented-success empty envelope even when HTTP is 400", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            Count: 0,
            Message: "Results returned successfully",
            results: [],
          }),
          { status: 400, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            Count: 1,
            Message: "Results returned successfully",
            results: [{ odiNumber: "demo" }],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);
    const database = new LocalDatabase(":memory:");
    const result = await getNhtsaResearch(database, 2021, "Mazda", "CX-5");
    expect(result.recalls).toEqual([]);
    expect(result.complaints).toHaveLength(1);
    database.close();
  });

  it("converts ECB EUR rates into CNY per USD", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          "<Cube time='2026-07-23'><Cube currency='USD' rate='1.2'/><Cube currency='CNY' rate='8.4'/></Cube>",
          { status: 200 },
        ),
      ),
    );
    const database = new LocalDatabase(":memory:");
    const result = await getUsdCnyRate(database);
    expect(result.rate).toBeCloseTo(7);
    expect(result.referenceDate).toBe("2026-07-23");
    database.close();
  });
});
