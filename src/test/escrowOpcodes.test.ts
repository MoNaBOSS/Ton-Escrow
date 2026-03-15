import { describe, it, expect } from "vitest";
import { OPCODES } from "@/lib/ton/escrowMessages";

describe("Escrow Opcodes — FunC contract hardcoded constants", () => {
  it("should have correct Deploy opcode (0x22222222)", () => {
    expect(OPCODES.Deploy).toBe(0x22222222);
  });

  it("should have correct Accept opcode (0xAAAAAAA1)", () => {
    expect(OPCODES.Accept).toBe(0xaaaaaaa1);
  });

  it("should have correct Retry opcode (0xAAAAAAA2)", () => {
    expect(OPCODES.Retry).toBe(0xaaaaaaa2);
  });

  it("should have correct Emergency opcode (0xEEEEEEEE)", () => {
    expect(OPCODES.Emergency).toBe(0xeeeeeeee);
  });

  it("should have correct RegisterNFT opcode (0xBBBBBBB1)", () => {
    expect(OPCODES.RegisterNFT).toBe(0xbbbbbbb1);
  });

  // v2 opcodes
  it("should have correct Cancel opcode (0xCCCC0001)", () => {
    expect(OPCODES.Cancel).toBe(0xcccc0001);
  });

  it("should have correct Reject opcode (0xCCCC0002)", () => {
    expect(OPCODES.Reject).toBe(0xcccc0002);
  });

  it("should have correct Claim opcode (0xCCCC0003)", () => {
    expect(OPCODES.Claim).toBe(0xcccc0003);
  });
});
