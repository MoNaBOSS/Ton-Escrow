import { Address } from "@ton/core";

/**
 * Normalize any TON address to TonAPI-compatible bounceable format (EQ.../kQ...).
 * TonAPI's /blockchain/accounts/ endpoint requires this format — raw "0:<hex>" returns 404.
 */
export function toTonApiAccount(address: string): string {
  try {
    const parsed = address.startsWith("0:") || address.startsWith("-1:")
      ? Address.parseRaw(address)
      : Address.parse(address);
    return parsed.toString({ bounceable: true, urlSafe: true });
  } catch {
    return address; // fallback
  }
}
