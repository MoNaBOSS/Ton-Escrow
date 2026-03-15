import { beginCell, Address } from "@ton/core";

type BuildNftTransferPayloadArgs = {
  newOwnerAddress: string;
  responseAddress: string;
  /** TON as string, e.g. "0.01" */
  forwardAmountTon?: string;
  /** Optional query id (uint64) */
  queryId?: bigint;
};

// 1 TON = 1e9 nanotons
export function tonToNano(ton: string): string {
  const trimmed = ton.trim();
  const [wholeRaw, fracRaw = ""] = trimmed.split(".");
  const whole = wholeRaw === "" ? "0" : wholeRaw;
  const frac = (fracRaw + "000000000").slice(0, 9);

  const wholeNano = BigInt(whole) * 1_000_000_000n;
  const fracNano = BigInt(frac);
  return (wholeNano + fracNano).toString();
}

/**
 * Normalize a TON address to raw format (0:hex) for comparison
 */
export function normalizeAddress(address: string): string {
  try {
    const parsed = Address.parse(address);
    return parsed.toRawString();
  } catch (error) {
    console.error("Failed to normalize address:", address, error);
    return address.toLowerCase();
  }
}

/**
 * Compare two TON addresses (handles different formats)
 */
export function addressesEqual(addr1: string, addr2: string): boolean {
  try {
    const parsed1 = Address.parse(addr1);
    const parsed2 = Address.parse(addr2);
    return parsed1.equals(parsed2);
  } catch (error) {
    console.error("Failed to compare addresses:", { addr1, addr2 }, error);
    // Fallback to string comparison
    return addr1.toLowerCase() === addr2.toLowerCase();
  }
}

/**
 * Builds base64-encoded payload for NFT item contract transfer (TEP-62)
 * transfer#5fcc3d14 query_id:uint64 new_owner:MsgAddress response_destination:MsgAddress
 * custom_payload:(Maybe ^Cell) forward_amount:(VarUInteger 16) forward_payload:(Either Cell ^Cell)
 */
export function buildNftTransferPayloadBase64({
  newOwnerAddress,
  responseAddress,
  forwardAmountTon = "0.01",
  queryId = 0n,
}: BuildNftTransferPayloadArgs): string {
  try {
    console.log("Building NFT transfer payload with:", {
      newOwnerAddress,
      responseAddress,
      forwardAmountTon,
    });
    
    // Validate addresses first
    let newOwner, response;
    try {
      newOwner = Address.parse(newOwnerAddress);
    } catch (e) {
      throw new Error(`Invalid recipient address: ${newOwnerAddress}`);
    }
    try {
      response = Address.parse(responseAddress);
    } catch (e) {
      throw new Error(`Invalid response address: ${responseAddress}`);
    }

    const forwardAmountNano = BigInt(tonToNano(forwardAmountTon));

    const body = beginCell()
      .storeUint(0x5fcc3d14, 32)   // transfer op
      .storeUint(queryId, 64)       // query_id
      .storeAddress(newOwner)        // new_owner
      .storeAddress(response)        // response_destination
      .storeBit(false)               // custom_payload: none
      .storeCoins(forwardAmountNano) // forward_amount
      .storeBit(false)               // forward_payload: inline empty (no ref)
      .endCell();

    const result = body.toBoc().toString("base64");
    console.log("NFT transfer payload built successfully");
    return result;
  } catch (error) {
    console.error("buildNftTransferPayloadBase64 error:", error);
    throw error;
  }
}
