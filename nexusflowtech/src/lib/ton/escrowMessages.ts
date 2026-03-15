/**
 * Escrow Message Builders — constructs binary payloads
 * matching the deployed FunC-based Factory + Escrow contracts.
 *
 * Opcodes are hardcoded hex constants matching the FunC contract source.
 */

import { beginCell, Address, Cell } from "@ton/core";
import { toTonApiAccount } from "@/lib/ton/tonApiAddress";

/** Deployed Factory contract — reads from env, fails loudly if missing */
const rawFactoryEnv =
  (typeof import.meta !== "undefined" ? import.meta.env?.VITE_FACTORY_ADDRESS : undefined) || "";

function resolveFactoryAddress(): string {
  if (!rawFactoryEnv) {
    console.error("[escrowMessages] VITE_FACTORY_ADDRESS not set. Escrow features will not work.");
    return "";
  }
  try {
    // Validate it parses as a real TON address
    const parsed = Address.parse(rawFactoryEnv);
    const normalized = parsed.toString({ urlSafe: true, bounceable: true });
    return normalized;
  } catch {
    console.error("[escrowMessages] VITE_FACTORY_ADDRESS is not a valid TON address:", rawFactoryEnv);
    return "";
  }
}

export const FACTORY_ADDRESS: string = resolveFactoryAddress();
if (FACTORY_ADDRESS) {
  console.log("[escrowMessages] FACTORY_ADDRESS:", FACTORY_ADDRESS);
} else {
  console.warn("[escrowMessages] No valid FACTORY_ADDRESS configured");
}

// ── FunC Opcodes ─────────────────────────────────────

export const OPCODES = {
  /** Factory: deploy a new escrow child (OP_DEPLOY_ESCROW) */
  Deploy: 0x22222222,
  /** Escrow: register an NFT for deposit (DEPRECATED — v1 only) */
  RegisterNFT: 0xbbbbbbb1,
  /** Escrow: accept offer (requires backend signature) */
  Accept: 0xaaaaaaa1,
  /** Escrow: retry failed NFT transfers */
  Retry: 0xaaaaaaa2,
  /** Escrow: emergency rescue after expiration + 7 days */
  Emergency: 0xeeeeeeee,
  /** v2: seller cancels offer */
  Cancel: 0xcccc0001,
  /** v2: buyer rejects directed offer */
  Reject: 0xcccc0002,
  /** v2: seller reclaims NFTs after cancel/expire */
  Claim: 0xcccc0003,
} as const;

// ── Escrow States ────────────────────────────────────

export const ESCROW_STATES = {
  READY: 1,
  TRANSFERRING: 2,
  COMPLETED: 3,
  CANCELLED: 4,
} as const;

// ── Tier constants ───────────────────────────────────

export const TIER_FREE = 0;
export const TIER_PRO = 1;
export const FEE_BPS_FREE = 150; // 1.5%
export const FEE_BPS_PRO = 100; // 1.0%

// ── Payload Builders ─────────────────────────────────

/**
 * Build an Accept message for the Escrow contract.
 * Layout: op(32) + signature(512) + tier(8)
 */
export function buildAcceptPayload(params: { signature: Buffer; tier: number }): string {
  return beginCell()
    .storeUint(OPCODES.Accept, 32)
    .storeBuffer(params.signature, 64)
    .storeUint(params.tier, 8)
    .endCell()
    .toBoc()
    .toString("base64");
}

/**
 * Build a Retry message for the Escrow contract.
 */
export function buildRetryPayload(): string {
  return beginCell().storeUint(OPCODES.Retry, 32).endCell().toBoc().toString("base64");
}

/**
 * Build an Emergency rescue message for the Escrow contract.
 * Only works for v1 after expiration + 7 days.
 */
export function buildEmergencyPayload(): string {
  return beginCell().storeUint(OPCODES.Emergency, 32).endCell().toBoc().toString("base64");
}

// ── v2 Payload Builders ──────────────────────────────

/**
 * Build a Cancel message (v2). Seller cancels offer.
 */
export function buildCancelPayload(): string {
  return beginCell().storeUint(OPCODES.Cancel, 32).endCell().toBoc().toString("base64");
}

/**
 * Build a Reject message (v2). Buyer rejects directed offer.
 */
export function buildRejectPayload(): string {
  return beginCell().storeUint(OPCODES.Reject, 32).endCell().toBoc().toString("base64");
}

/**
 * Build a Claim message (v2). Seller reclaims NFTs after cancel/expire.
 */
export function buildClaimPayload(): string {
  return beginCell().storeUint(OPCODES.Claim, 32).endCell().toBoc().toString("base64");
}

// ── Factory / Escrow Address Helpers ─────────────────

const TON_API_BASE = "https://testnet.tonapi.io/v2";

import { fetchTonApi } from "@/lib/ton/tonApiClient";

/**
 * Generate a random 64-bit salt for escrow deployment.
 */
export function generateSalt(): number {
  return Math.floor(Math.random() * Number.MAX_SAFE_INTEGER);
}

/**
 * Compute the deterministic escrow address via the backend edge function.
 */
export async function getEscrowAddress(sellerAddress: string, salt: number): Promise<string> {
  const { supabase } = await import("@/integrations/supabase/client");
  const { data, error } = await supabase.functions.invoke("escrow-sign", {
    body: { action: "compute_address", seller_address: sellerAddress, salt },
  });
  if (error || data?.error || !data?.escrow_address) {
    throw new Error(data?.error || "Failed to compute escrow address");
  }
  return data.escrow_address;
}

/**
 * Detect escrow contract version via TonAPI get_version getter.
 * Returns 1 for v1 (method not found), 2 for v2.
 */
export async function getEscrowVersion(escrowAddress: string): Promise<number> {
  try {
    const acct = toTonApiAccount(escrowAddress);
    const res = await fetchTonApi(
      `${TON_API_BASE}/blockchain/accounts/${acct}/methods/get_version`
    );
    if (!res.ok) return 1;
    const data = await res.json();
    if (data?.success === false) return 1;
    const version = data?.decoded?.version ?? data?.stack?.[0]?.num;
    if (version == null) return 1;
    const v = typeof version === "string" ? parseInt(version, version.startsWith("0x") ? 16 : 10) : Number(version);
    return v >= 2 ? v : 1;
  } catch {
    return 1;
  }
}

/**
 * Check whether an escrow contract has DEFINITIVELY broken storage.
 */
export async function checkEscrowContractHealth(escrowAddress: string): Promise<{
  ok: boolean;
  definitive?: boolean;
  reason?: string;
}> {
  try {
    const acct = toTonApiAccount(escrowAddress);
    console.log("[escrow] Health check address:", escrowAddress, "->", acct);
    const accountRes = await fetchTonApi(`${TON_API_BASE}/blockchain/accounts/${acct}`);
    if (!accountRes.ok) {
      return { ok: false, definitive: false, reason: "Could not reach the blockchain to verify contract status." };
    }
    const accountData = await accountRes.json();
    const status: string = accountData?.status ?? "nonexist";

    if (status !== "active") {
      return {
        ok: false,
        definitive: false,
        reason: `Escrow contract is not yet confirmed on-chain (status: "${status}").`,
      };
    }

    const stateRes = await fetchTonApi(`${TON_API_BASE}/blockchain/accounts/${acct}/methods/get_state`);
    if (!stateRes.ok) {
      return { ok: false, definitive: false, reason: "Could not query contract state." };
    }
    const stateData = await stateRes.json();

    if (stateData?.success === false) {
      const exitCode: number = stateData?.exit_code ?? -1;
      if (exitCode === 9 || exitCode === 11) {
        return {
          ok: false,
          definitive: true,
          reason: `Escrow contract has invalid storage (exit_code: ${exitCode}).`,
        };
      }
      return { ok: false, definitive: false, reason: `Contract returned exit_code: ${exitCode}.` };
    }

    return { ok: true };
  } catch (err) {
    console.error("[escrow] Health check failed:", err);
    return { ok: false, definitive: false, reason: "Could not verify contract status." };
  }
}

/** Small delay helper */
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Poll the escrow contract's on-chain state via TonAPI get methods.
 * Sequential calls with delays to avoid rate limiting.
 */
export async function pollEscrowState(escrowAddress: string): Promise<{
  state: number;
  deposited: number;
  price: number;
  expiration: number;
  confirmationBitmap: number;
  failureBitmap: number;
} | null> {
  try {
    const acct = toTonApiAccount(escrowAddress);

    // 1. get_state
    const stateRes = await fetchTonApi(`${TON_API_BASE}/blockchain/accounts/${acct}/methods/get_state`);
    if (!stateRes.ok) return null;
    const stateData = await stateRes.json();
    const stateVal = stateData?.decoded?.state ?? stateData?.stack?.[0]?.num;
    if (stateVal == null) return null;

    const parseNum = (v: unknown): number => {
      if (v == null) return 0;
      if (typeof v === "string") return parseInt(v, v.startsWith("0x") ? 16 : 10);
      return Number(v);
    };

    const state = parseNum(stateVal);

    // 2. get_deposited (300ms delay)
    await delay(300);
    let deposited = 0;
    try {
      const depositedRes = await fetchTonApi(`${TON_API_BASE}/blockchain/accounts/${acct}/methods/get_deposited`);
      if (depositedRes.ok) {
        const d = await depositedRes.json();
        deposited = parseNum(d?.decoded?.deposited ?? d?.stack?.[0]?.num);
      }
    } catch { /* non-critical */ }

    // 3. get_bitmaps only if TRANSFERRING (300ms delay)
    let confirmationBitmap = 0;
    let failureBitmap = 0;
    if (state === 2) {
      await delay(300);
      try {
        const bitmapsRes = await fetchTonApi(`${TON_API_BASE}/blockchain/accounts/${acct}/methods/get_bitmaps`);
        if (bitmapsRes.ok) {
          const b = await bitmapsRes.json();
          confirmationBitmap = parseNum(b?.decoded?.confirmation_bitmap ?? b?.stack?.[0]?.num);
          failureBitmap = parseNum(b?.decoded?.failure_bitmap ?? b?.stack?.[1]?.num);
        }
      } catch { /* non-critical */ }
    }

    return {
      state,
      deposited,
      price: 0,
      expiration: 0,
      confirmationBitmap,
      failureBitmap,
    };
  } catch (err) {
    console.error("[escrow] Failed to poll contract:", escrowAddress, err);
    return null;
  }
}
