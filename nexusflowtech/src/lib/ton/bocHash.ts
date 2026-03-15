import { Cell } from "@ton/core";

/**
 * Extract the hex transaction hash from a base64-encoded BOC string.
 * Tonviewer URLs use this hash format: https://tonviewer.com/transaction/<hex>
 */
export function bocToHash(boc: string): string {
  try {
    const cells = Cell.fromBoc(Buffer.from(boc, "base64"));
    return cells[0].hash().toString("hex");
  } catch (e) {
    console.warn("[bocToHash] Failed to parse BOC, returning raw value:", e);
    return boc;
  }
}

/**
 * Check if a string looks like a hex hash (64 chars) vs a BOC (base64).
 * Used to handle legacy data that stored BOC instead of hash.
 */
export function isHexHash(value: string): boolean {
  return /^[0-9a-f]{64}$/i.test(value);
}

/**
 * Ensure a transaction_hash value is a proper hex hash.
 * Converts BOC to hash if needed, passes through existing hashes.
 */
export function ensureHash(value: string): string {
  if (isHexHash(value)) return value;
  return bocToHash(value);
}
