import { describe, it, expect } from "vitest";
import { calculateEffectiveFee } from "@/lib/ton/serviceFee";

describe("calculateEffectiveFee with transferType", () => {
  const opts = { lifetimeZeroFees: true, serviceFeeCreditTon: 0 };

  it("waives fee for NFT transfers when lifetimeZeroFees is true", () => {
    const result = calculateEffectiveFee("0.5", opts, "nft");
    expect(result.effectiveFee).toBe("0");
  });

  it("does NOT waive fee for TON transfers when lifetimeZeroFees is true", () => {
    const result = calculateEffectiveFee("0.5", opts, "ton");
    expect(result.effectiveFee).toBe("0.5");
  });

  it("defaults to nft transferType (backward compat)", () => {
    const result = calculateEffectiveFee("0.5", opts);
    expect(result.effectiveFee).toBe("0");
  });

  it("still uses credit for TON transfers even with lifetimeZeroFees", () => {
    const result = calculateEffectiveFee("0.5", { lifetimeZeroFees: true, serviceFeeCreditTon: 0.3 }, "ton");
    expect(result.effectiveFee).toBe("0.200000000");
    expect(result.creditUsed).toBe(0.3);
  });

  it("waives zero-amount fees regardless of type", () => {
    const result = calculateEffectiveFee("0", { lifetimeZeroFees: false, serviceFeeCreditTon: 0 }, "ton");
    expect(result.effectiveFee).toBe("0");
  });
});
