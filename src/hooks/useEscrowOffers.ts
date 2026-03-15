import { useState, useEffect, useCallback, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { toTonApiAccount } from "@/lib/ton/tonApiAddress";

export interface EscrowOffer {
  id: string;
  user_id: string;
  offer_address: string;
  offer_code: string;
  creator_wallet_address: string;
  receiver_wallet_address: string | null;
  receiver_user_id: string | null;
  nft_addresses: string[];
  nft_names: string[];
  nft_images: string[];
  asking_price_ton: number;
  expiration_timestamp: string;
  status: "initializing" | "active" | "completed" | "rejected" | "expired" | "claimed" | "cancelled";
  buyer_wallet_address: string | null;
  fee_ton: number;
  factory_nonce: number | null;
  transaction_hash: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  metadata: Record<string, unknown> | null;
}

const TON_API_BASE = "https://testnet.tonapi.io/v2";

// Import shared TonAPI client with 401 fallback
import { fetchTonApi, tonApiHeaders } from "@/lib/ton/tonApiClient";

function getHeaders(): HeadersInit {
  return tonApiHeaders();
}

/** Small delay helper */
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Verify how many NFTs from a list are currently owned by the escrow address.
 * Uses TonAPI /nfts/{nftAddress} to check owner field off-chain.
 * Includes 500ms delay between requests to avoid rate limiting.
 */
async function verifyNftsAtEscrow(
  nftAddresses: string[],
  escrowAddress: string
): Promise<number> {
  const escrowAccount = toTonApiAccount(escrowAddress);
  let count = 0;
  for (let i = 0; i < nftAddresses.length; i++) {
    if (i > 0) await delay(500);
    try {
      const account = toTonApiAccount(nftAddresses[i]);
      const res = await fetchTonApi(
        `${TON_API_BASE}/nfts/${account}`
      );
      if (res.status === 429) throw new Error("RATE_LIMITED");
      if (!res.ok) continue;
      const data = await res.json();
      const ownerAddr = data?.owner?.address;
      if (ownerAddr) {
        const ownerAccount = toTonApiAccount(ownerAddr);
        if (ownerAccount === escrowAccount) count++;
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.message === "RATE_LIMITED") throw err;
      // skip on other errors
    }
  }
  return count;
}

/**
 * Poll on-chain contract state for an escrow offer.
 * Sequential requests with delays to stay under TonAPI rate limits.
 * v2: also polls get_deposited to confirm NFT custody.
 * Only fetches bitmaps if state is TRANSFERRING (2).
 */
async function pollContractStatus(offerAddress: string): Promise<{
  state: number;
  deposited: number;
  confirmationBitmap: number;
  failureBitmap: number;
} | null> {
  const parseNum = (v: unknown): number => {
    if (v == null) return 0;
    if (typeof v === "string") return parseInt(v, v.startsWith("0x") ? 16 : 10);
    return Number(v);
  };

  const acct = toTonApiAccount(offerAddress);

  // 1. Fetch get_state
  const stateRes = await fetchTonApi(
    `${TON_API_BASE}/blockchain/accounts/${acct}/methods/get_state`
  );
  if (stateRes.status === 429) throw new Error("RATE_LIMITED");
  if (!stateRes.ok) return null;
  const stateData = await stateRes.json();

  if (stateData?.success === false) return null;

  const stateValue = stateData?.decoded?.state ?? stateData?.stack?.[0]?.num ?? null;
  if (stateValue === null) return null;

  const state = parseNum(stateValue);

  // 2. Fetch get_deposited (v2 support — deposited_count on-chain)
  await delay(300);
  let deposited = 0;
  try {
    const depositedRes = await fetchTonApi(
      `${TON_API_BASE}/blockchain/accounts/${acct}/methods/get_deposited`
    );
    if (depositedRes.status === 429) throw new Error("RATE_LIMITED");
    if (depositedRes.ok) {
      const d = await depositedRes.json();
      deposited = parseNum(d?.decoded?.deposited ?? d?.stack?.[0]?.num);
    }
  } catch (err: unknown) {
    if (err instanceof Error && err.message === "RATE_LIMITED") throw err;
    // Non-critical
  }

  // 3. Only fetch bitmaps if state is TRANSFERRING (2) — no need otherwise
  let confirmationBitmap = 0;
  let failureBitmap = 0;
  if (state === 2) {
    await delay(300);
    try {
      const bitmapsRes = await fetchTonApi(
        `${TON_API_BASE}/blockchain/accounts/${acct}/methods/get_bitmaps`
      );
      if (bitmapsRes.ok) {
        const b = await bitmapsRes.json();
        confirmationBitmap = parseNum(b?.decoded?.confirmation_bitmap ?? b?.stack?.[0]?.num);
        failureBitmap = parseNum(b?.decoded?.failure_bitmap ?? b?.stack?.[1]?.num);
      }
    } catch {
      // Non-critical
    }
  }

  return { state, deposited, confirmationBitmap, failureBitmap };
}

// FunC contract states: 1=READY, 2=TRANSFERRING, 3=COMPLETED, 4=CANCELLED
const STATUS_MAP: Record<number, EscrowOffer["status"]> = {
  1: "active",        // READY (NFTs registered, awaiting buyer)
  2: "active",        // TRANSFERRING (NFTs being sent to buyer — still "active" from UI perspective)
  3: "completed",     // COMPLETED
  4: "cancelled",     // CANCELLED (emergency rescue)
};

export function useEscrowOffers() {
  const { user } = useAuth();
  const [offers, setOffers] = useState<EscrowOffer[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const pollingRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pollingInFlightRef = useRef(false);

  const fetchOffers = useCallback(async (filter: "created" | "received" | "all" = "all") => {
    if (!user) return;
    setIsLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("escrow-api", {
        body: { action: "list_offers", filter },
      });
      if (!error && data?.offers) {
        setOffers(data.offers);
      }
    } catch (err) {
      console.error("Failed to fetch escrow offers:", err);
    } finally {
      setIsLoading(false);
    }
  }, [user]);

  const createOffer = useCallback(async (params: {
    offer_address: string;
    offer_code: string;
    creator_wallet_address: string;
    receiver_escrow_key?: string;
    nft_addresses: string[];
    nft_names?: string[];
    nft_images?: string[];
    asking_price_ton: number;
    expiration_timestamp: number;
    factory_nonce?: number;
    transaction_hash?: string;
  }) => {
    const { data, error } = await supabase.functions.invoke("escrow-api", {
      body: { action: "create_offer", ...params },
    });
    if (error || data?.error) throw new Error(data?.error || "Failed to create offer");
    await fetchOffers();
    return data.offer as EscrowOffer;
  }, [fetchOffers]);

  const getOffer = useCallback(async (offerId?: string, offerCode?: string) => {
    const { data, error } = await supabase.functions.invoke("escrow-api", {
      body: { action: "get_offer", offer_id: offerId, offer_code: offerCode },
    });
    if (error || data?.error) throw new Error(data?.error || "Failed to get offer");
    return data.offer as EscrowOffer | null;
  }, []);

  const updateStatus = useCallback(async (
    offerId: string,
    status: string,
    buyerWallet?: string,
    txHash?: string
  ) => {
    const { data, error } = await supabase.functions.invoke("escrow-api", {
      body: {
        action: "update_status",
        offer_id: offerId,
        status,
        buyer_wallet_address: buyerWallet,
        transaction_hash: txHash,
      },
    });
    if (error || data?.error) throw new Error(data?.error || "Failed to update status");
    await fetchOffers();
    return data.offer as EscrowOffer;
  }, [fetchOffers]);

  // ── On-chain status polling (sequential with rate-limit protection) ─────
  const pollActiveOffers = useCallback(async () => {
    if (pollingInFlightRef.current) return; // prevent overlapping polls
    pollingInFlightRef.current = true;

    try {
      const pollable = offers.filter(
        (o) =>
          (o.status === "initializing" || o.status === "active") &&
          !o.offer_address.startsWith("pending:") &&
          !o.offer_address.startsWith("b5ee") &&
          !o.offer_address.startsWith("B5EE")
      );
      if (pollable.length === 0) return;

      for (const offer of pollable) {
        try {
          const onChain = await pollContractStatus(offer.offer_address);
          if (!onChain) {
            await delay(1500);
            continue;
          }

          const mappedStatus = STATUS_MAP[onChain.state];

          // Don't overwrite "claimed" or "rejected" with "cancelled" —
          // on-chain state 4 is expected after successful claim/reject
          if (
            (offer.status === "claimed" || offer.status === "rejected") &&
            onChain.state === 4
          ) {
            await delay(1500);
            continue;
          }

          if (!mappedStatus || mappedStatus === offer.status) {
            // For initializing → active: check on-chain deposited count (v2) or verify off-chain (v1)
            if (offer.status === "initializing" && mappedStatus === "active") {
              const expectedNfts = offer.nft_addresses?.length ?? 0;
              if (expectedNfts > 0) {
                // v2: use on-chain deposited count if available
                if (onChain.deposited >= expectedNfts) {
                  console.log(`[escrow] ${offer.offer_code}: on-chain deposited=${onChain.deposited} >= expected=${expectedNfts} — activating`);
                  await updateStatus(offer.id, "active");
                } else if (onChain.deposited > 0) {
                  console.log(`[escrow] ${offer.offer_code}: on-chain deposited=${onChain.deposited}/${expectedNfts} — waiting for more`);
                } else {
                  // deposited=0: fall back to off-chain NFT ownership check (v1 compat)
                  await delay(500);
                  const nftsAtEscrow = await verifyNftsAtEscrow(
                    offer.nft_addresses,
                    offer.offer_address
                  );
                  if (nftsAtEscrow >= expectedNfts) {
                    console.log(`[escrow] ${offer.offer_code}: all ${expectedNfts} NFTs verified at escrow — activating`);
                    await updateStatus(offer.id, "active");
                  } else {
                    console.log(`[escrow] ${offer.offer_code}: only ${nftsAtEscrow}/${expectedNfts} NFTs at escrow — staying initializing`);
                  }
                }
              }
            }
            await delay(1500);
            continue;
          }

          // For initializing → active, also verify NFTs before activating
          if (offer.status === "initializing" && mappedStatus === "active") {
            const expectedNfts = offer.nft_addresses?.length ?? 0;
            if (expectedNfts > 0) {
              // v2: trust on-chain deposited count
              if (onChain.deposited >= expectedNfts) {
                console.log(`[escrow] ${offer.offer_code}: on-chain deposited=${onChain.deposited} — activating`);
              } else if (onChain.deposited > 0) {
                console.log(`[escrow] ${offer.offer_code}: on-chain deposited=${onChain.deposited}/${expectedNfts} — waiting`);
                await delay(1500);
                continue;
              } else {
                await delay(500);
                const nftsAtEscrow = await verifyNftsAtEscrow(
                  offer.nft_addresses,
                  offer.offer_address
                );
                if (nftsAtEscrow < expectedNfts) {
                  console.log(`[escrow] ${offer.offer_code}: contract READY but only ${nftsAtEscrow}/${expectedNfts} NFTs at escrow — staying initializing`);
                  await delay(1500);
                  continue;
                }
                console.log(`[escrow] ${offer.offer_code}: all ${expectedNfts} NFTs verified at escrow — activating`);
              }
            }
          }

          // Status changed on-chain — sync to DB
          console.log(`[escrow] On-chain status change for ${offer.offer_code}: ${offer.status} → ${mappedStatus} (state=${onChain.state})`);
          await updateStatus(offer.id, mappedStatus);
        } catch (err: unknown) {
          if (err instanceof Error && err.message === "RATE_LIMITED") {
            console.warn("[escrow-poll] Rate limited, skipping remaining offers this cycle");
            break;
          }
          console.error("[escrow] Poll error for offer:", offer.id, err);
        }

        // Sequential delay between offers
        await delay(1500);
      }
    } finally {
      pollingInFlightRef.current = false;
    }
  }, [offers, updateStatus]);

  // Start/stop polling
  useEffect(() => {
    const hasPollable = offers.some(
      (o) => o.status === "initializing" || o.status === "active"
    );

    if (hasPollable && user) {
      // Poll every 30 seconds (sequential requests prevent rate limits)
      pollingRef.current = setInterval(pollActiveOffers, 30000);
      return () => {
        if (pollingRef.current) clearInterval(pollingRef.current);
      };
    } else {
      if (pollingRef.current) clearInterval(pollingRef.current);
    }
  }, [offers, user, pollActiveOffers]);

  // Note: Expired offers are detected client-side but NOT auto-updated
  // because the on-chain ExpireOffer transaction must be sent first
  // to return NFTs. The UI shows "Expired" status and a "Claim NFTs" button.

  useEffect(() => {
    if (user) fetchOffers();
  }, [user, fetchOffers]);

  // ── Realtime subscription: auto-update when DB changes ──────────────────
  useEffect(() => {
    if (!user) return;

    const channel = supabase
      .channel("escrow_offers_realtime")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "escrow_offers",
        },
        (payload) => {
          console.log("[escrow] Realtime update:", payload.eventType, (payload.new as Record<string, unknown>)?.offer_code ?? (payload.old as Record<string, unknown>)?.offer_code);
          fetchOffers();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user, fetchOffers]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (pollingRef.current) clearInterval(pollingRef.current);
    };
  }, []);

  return { offers, isLoading, fetchOffers, createOffer, getOffer, updateStatus };
}
