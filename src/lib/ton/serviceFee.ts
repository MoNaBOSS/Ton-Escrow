import { tonToNano } from "./nftTransfer";
import { toTonConnectWalletAddress } from "./address";

// Treasury wallet for collecting service fees
export const TREASURY_WALLET = "UQBhnI0KmF4ycXQHDVNDGTsJSL61eFjpx7wpUyCjhlyEATP7";
export const SERVICE_FEE_COMMENT = "Service Fee";

export type SubscriptionTier = "free" | "pro";

// Minimum service fee for TON transfers (in TON)
export const MIN_TON_TRANSFER_FEE = 0.0065;

// Minimum TON transfer amount (in TON)
export const MIN_TON_TRANSFER_AMOUNT = 1;

// Fee rates for TON transfers (percentage as decimal)
const TON_TRANSFER_FEE_RATES: Record<SubscriptionTier, number> = {
  free: 0.015,
  pro: 0.01,
};

// Fixed fees for NFT transfers (in TON)
const NFT_TRANSFER_FEES: Record<SubscriptionTier, number> = {
  free: 0.015,
  pro: 0.01,
};

/**
 * Calculate service fee for TON transfer
 * @param amountTon Amount being transferred in TON
 * @param tier User's subscription tier
 * @returns Fee amount in TON as string
 */
export function calculateTonTransferFee(amountTon: string, tier: SubscriptionTier): string {
  const amount = parseFloat(amountTon);
  const feeRate = TON_TRANSFER_FEE_RATES[tier] ?? TON_TRANSFER_FEE_RATES.free;
  const calculatedFee = amount * feeRate;
  // Ensure minimum fee of 0.0065 TON
  const fee = Math.max(calculatedFee, MIN_TON_TRANSFER_FEE);
  // Round to 9 decimal places (nanoTON precision)
  return fee.toFixed(9);
}

/**
 * Calculate service fee for NFT transfer
 * @param nftCount Number of NFTs being transferred
 * @param tier User's subscription tier
 * @returns Fee amount in TON as string
 */
export function calculateNftTransferFee(nftCount: number, tier: SubscriptionTier): string {
  const feePerNft = NFT_TRANSFER_FEES[tier] ?? NFT_TRANSFER_FEES.free;
  const totalFee = nftCount * feePerNft;
  return totalFee.toFixed(9);
}

/**
 * Calculate effective service fee considering credits and lifetime zero NFT fees.
 * Returns { effectiveFee, creditUsed, remainingCredit }.
 *
 * @param transferType  "nft" or "ton" — lifetime zero fees only apply to NFT transfers
 */
export function calculateEffectiveFee(
  rawFee: string,
  options: { lifetimeZeroFees: boolean; serviceFeeCreditTon: number },
  transferType: "nft" | "ton" = "nft"
): { effectiveFee: string; creditUsed: number; remainingCredit: number } {
  const fee = parseFloat(rawFee);

  // Lifetime zero NFT fees — only waive for NFT transfers
  if ((transferType === "nft" && options.lifetimeZeroFees) || fee <= 0) {
    return { effectiveFee: "0", creditUsed: 0, remainingCredit: options.serviceFeeCreditTon };
  }

  // Use credit to cover the fee
  if (options.serviceFeeCreditTon >= fee) {
    return {
      effectiveFee: "0",
      creditUsed: fee,
      remainingCredit: parseFloat((options.serviceFeeCreditTon - fee).toFixed(9)),
    };
  }

  // Partial credit (or no credit)
  if (options.serviceFeeCreditTon > 0) {
    const remaining = fee - options.serviceFeeCreditTon;
    return {
      effectiveFee: remaining.toFixed(9),
      creditUsed: options.serviceFeeCreditTon,
      remainingCredit: 0,
    };
  }

  return { effectiveFee: rawFee, creditUsed: 0, remainingCredit: 0 };
}

/**
 * Get display-friendly fee info for TON transfer
 */
export function getTonTransferFeeInfo(tier: SubscriptionTier): string {
  const rate = TON_TRANSFER_FEE_RATES[tier] ?? TON_TRANSFER_FEE_RATES.free;
  return `${(rate * 100).toFixed(1)}%`;
}

/**
 * Get display-friendly fee info for NFT transfer
 */
export function getNftTransferFeeInfo(tier: SubscriptionTier): string {
  const fee = NFT_TRANSFER_FEES[tier] ?? NFT_TRANSFER_FEES.free;
  return `${fee} TON`;
}

/**
 * Build service fee message for TonConnect transaction
 */
export function buildServiceFeeMessage(feeAmountTon: string): {
  address: string;
  amount: string;
  payload: string;
} {
  // Build comment payload
  const { beginCell } = require("@ton/core");
  const commentCell = beginCell()
    .storeUint(0, 32) // op = 0 for comment
    .storeStringTail(SERVICE_FEE_COMMENT)
    .endCell();
  const payload = commentCell.toBoc().toString("base64");

  return {
    address: toTonConnectWalletAddress(TREASURY_WALLET),
    amount: tonToNano(feeAmountTon),
    payload,
  };
}

/**
 * Async version of buildServiceFeeMessage for dynamic imports
 */
export async function buildServiceFeeMessageAsync(feeAmountTon: string): Promise<{
  address: string;
  amount: string;
  payload: string;
}> {
  const { beginCell } = await import("@ton/core");
  const commentCell = beginCell()
    .storeUint(0, 32) // op = 0 for comment
    .storeStringTail(SERVICE_FEE_COMMENT)
    .endCell();
  const payload = commentCell.toBoc().toString("base64");

  return {
    address: toTonConnectWalletAddress(TREASURY_WALLET),
    amount: tonToNano(feeAmountTon),
    payload,
  };
}
