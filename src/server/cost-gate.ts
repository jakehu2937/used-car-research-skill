import { randomUUID } from "node:crypto";
import type { CostEndpoint, CostEstimate } from "../shared/types";
import type { LocalDatabase } from "./database";

export const PUBLISHED_COSTS_USD: Record<CostEndpoint, number> = {
  inventory: 0.002,
  vin_history: 0.006,
  neovin: 0.08,
  price_base: 0.07,
  price_premium: 0.09,
  price_premium_plus: 0.13,
  private_party: 0.01,
  auction: 0.008,
  oem_incentives: 0.2,
};

export class CostGateError extends Error {
  constructor(
    message: string,
    readonly code:
      | "NOT_FOUND"
      | "NOT_CONFIRMED"
      | "ALREADY_CONSUMED"
      | "MISMATCH"
      | "EXPIRED",
  ) {
    super(message);
  }
}

/**
 * Enforces explicit, fingerprint-bound consent before every billable request.
 * A confirmed preview is single-use so one click cannot authorize later calls.
 */
export class CostGate {
  constructor(private readonly database: LocalDatabase) {}

  create(
    endpoint: CostEndpoint,
    calls: number,
    purpose: string,
    fingerprint: string,
  ): CostEstimate {
    if (!Number.isInteger(calls) || calls < 1 || calls > 100) {
      throw new Error("calls must be an integer from 1 to 100");
    }
    const estimate: CostEstimate = {
      id: randomUUID(),
      provider: "MarketCheck",
      endpoint,
      calls,
      unitCostUsd: PUBLISHED_COSTS_USD[endpoint],
      maximumCostUsd: PUBLISHED_COSTS_USD[endpoint] * calls,
      purpose,
      fingerprint,
      confirmed: false,
      consumed: false,
      createdAt: new Date().toISOString(),
    };
    this.database.saveCostEstimate(estimate);
    return estimate;
  }

  confirm(id: string): CostEstimate {
    const estimate = this.require(id);
    this.ensureFresh(estimate);
    if (estimate.consumed) {
      throw new CostGateError("费用确认已被使用", "ALREADY_CONSUMED");
    }
    estimate.confirmed = true;
    this.database.saveCostEstimate(estimate);
    return estimate;
  }

  consume(
    id: string,
    endpoint: CostEndpoint,
    calls: number,
    fingerprint: string,
  ): CostEstimate {
    const estimate = this.require(id);
    this.ensureFresh(estimate);
    if (!estimate.confirmed) {
      throw new CostGateError("必须先确认本次费用", "NOT_CONFIRMED");
    }
    if (estimate.consumed) {
      throw new CostGateError("费用确认已被使用", "ALREADY_CONSUMED");
    }
    if (
      estimate.endpoint !== endpoint ||
      estimate.calls !== calls ||
      estimate.fingerprint !== fingerprint
    ) {
      throw new CostGateError("费用确认与实际请求不一致", "MISMATCH");
    }
    estimate.consumed = true;
    this.database.saveCostEstimate(estimate);
    return estimate;
  }

  list(): CostEstimate[] {
    return this.database.getCostEstimates();
  }

  private require(id: string): CostEstimate {
    const estimate = this.database.getCostEstimate(id);
    if (!estimate) throw new CostGateError("费用预览不存在", "NOT_FOUND");
    return estimate;
  }

  private ensureFresh(estimate: CostEstimate): void {
    const ageMs = Date.now() - new Date(estimate.createdAt).getTime();
    if (ageMs > 15 * 60_000) {
      throw new CostGateError("费用预览已过期，请重新确认", "EXPIRED");
    }
  }
}
