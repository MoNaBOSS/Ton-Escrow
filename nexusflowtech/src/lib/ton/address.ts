import { Address } from "@ton/core";

/** Detect if the app is configured for testnet */
const IS_TESTNET = typeof import.meta !== "undefined" &&
  import.meta.env?.VITE_TON_NETWORK === "testnet";

/**
 * TonConnect `sendTransaction` requires user-friendly addresses.
 * For smart contracts (like NFT item contracts), use bounceable addresses.
 */
export function toTonConnectContractAddress(address: string): string {
  // Guard against raw BOC hex being passed — these are serialized cells, not addresses
  if (address.startsWith("b5ee9c72") || address.startsWith("B5EE9C72")) {
    throw new Error(
      `Invalid offer address: received raw BOC cell hex instead of a TON address. ` +
      `This usually means the escrow address was not parsed correctly from the factory response. ` +
      `Raw value: ${address.slice(0, 20)}...`
    );
  }
  const parsed = Address.parse(address);
  const isTestnet = IS_TESTNET || address.startsWith("kQ") || address.startsWith("0Q");
  return parsed.toString({ urlSafe: true, bounceable: true, testOnly: isTestnet });
}

/**
 * For wallet-to-wallet transfers, non-bounceable is typically preferred.
 */
export function toTonConnectWalletAddress(address: string): string {
  const parsed = Address.parse(address);
  const isTestnet = IS_TESTNET || address.startsWith("kQ") || address.startsWith("0Q");
  return parsed.toString({ urlSafe: true, bounceable: false, testOnly: isTestnet });
}

/**
 * Convert any TON address format to user-friendly non-bounceable format.
 * Returns the original string if parsing fails.
 */
export function toFriendlyAddress(address: string): string {
  try {
    const parsed = Address.parse(address);
    return parsed.toString({ urlSafe: true, bounceable: false, testOnly: false });
  } catch {
    return address;
  }
}

/**
 * Convert any TON address format to bounceable user-friendly format (EQ...).
 * Used for smart contract addresses (e.g. NFT collections) and external APIs like Getgems.
 */
export function toBounceableAddress(address: string): string {
  try {
    const parsed = Address.parse(address);
    return parsed.toString({ urlSafe: true, bounceable: true, testOnly: false });
  } catch {
    return address;
  }
}

/**
 * Shorten a TON address to a user-friendly display format.
 * Converts to non-bounceable friendly format first, then truncates.
 */
export function shortenFriendlyAddress(address: string, startChars = 6, endChars = 4): string {
  const friendly = toFriendlyAddress(address);
  if (friendly.length <= startChars + endChars + 3) return friendly;
  return `${friendly.slice(0, startChars)}...${friendly.slice(-endChars)}`;
}
