import { useCallback, useMemo, useContext, useState, useEffect } from "react";
import { friendlyError, isUserCancellation } from "@/lib/friendlyErrors";
import {
  TonConnectUIContext,
} from "@tonconnect/ui-react";
import type { TonConnectUI, Wallet } from "@tonconnect/ui-react";
import { toast } from "sonner";
import {
  buildNftTransferPayloadBase64,
  tonToNano,
  addressesEqual,
} from "@/lib/ton/nftTransfer";
import { toTonConnectContractAddress } from "@/lib/ton/address";
import {
  calculateTonTransferFee,
  calculateNftTransferFee,
  calculateEffectiveFee,
  buildServiceFeeMessageAsync,
  type SubscriptionTier,
} from "@/lib/ton/serviceFee";
import { supabase } from "@/integrations/supabase/client";
import { useWalletSessions } from "@/hooks/useWalletSessions";
import { clearUIProviderStorage, walletSessionManager } from "@/lib/ton/walletSessionManager";
import { logTonTransfer, logNftTransfer } from "@/lib/transactionLogger";

const TON_API_BASES = {
  testnet: "https://testnet.tonapi.io/v2",
  mainnet: "https://tonapi.io/v2",
} as const;

const TONCENTER_BASES = {
  testnet: "https://testnet.toncenter.com/api/v2",
  mainnet: "https://toncenter.com/api/v2",
} as const;

function resolveNetwork(chain?: string): "testnet" | "mainnet" {
  if (chain === "-3") return "testnet";
  if (chain === "-239") return "mainnet";
  return "testnet";
}

/**
 * Broadcast a signed BOC to a TonAPI endpoint.
 */
async function tryBroadcastTonApi(boc: string, baseUrl: string): Promise<boolean> {
  try {
    const res = await fetch(`${baseUrl}/blockchain/message`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ boc }),
    });
    if (res.ok) {
      console.log(`[broadcastBoc] Successfully broadcast via ${baseUrl}`);
      return true;
    }

    const text = await res.text();
    const lower = text.toLowerCase();

    // TonAPI may return duplicate/already-exists with either 409 or 400.
    const isDuplicate =
      res.status === 409 ||
      (res.status === 400 && (lower.includes("duplicate") || lower.includes("already")));

    if (isDuplicate) {
      console.log(`[broadcastBoc] Transaction already known by network via ${baseUrl}`);
      return true;
    }

    console.warn(`[broadcastBoc] TonAPI broadcast via ${baseUrl} returned`, res.status, text);
    return false;
  } catch (err) {
    console.warn(`[broadcastBoc] TonAPI broadcast via ${baseUrl} failed:`, err);
    return false;
  }
}

/**
 * Broadcast a signed BOC via toncenter (official TON Foundation node).
 * More reliable than TonAPI for testnet.
 */
async function tryBroadcastToncenter(boc: string, baseUrl: string): Promise<boolean> {
  try {
    const res = await fetch(`${baseUrl}/sendBoc`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ boc }),
    });

    const json = await res.json().catch(() => null);

    if (json?.ok) {
      console.log(`[broadcastBoc] Successfully broadcast via toncenter ${baseUrl}`);
      return true;
    }

    const errorStr = JSON.stringify(json?.error ?? json ?? "").toLowerCase();

    // Toncenter returns "duplicate message" or "already applied" for known BOCs
    if (errorStr.includes("duplicate") || errorStr.includes("already")) {
      console.log(`[broadcastBoc] Transaction already known via toncenter ${baseUrl}`);
      return true;
    }

    console.warn(`[broadcastBoc] Toncenter broadcast via ${baseUrl} returned`, json);
    return false;
  } catch (err) {
    console.warn(`[broadcastBoc] Toncenter broadcast via ${baseUrl} failed:`, err);
    return false;
  }
}

/**
 * Broadcast with redundancy: try both TonAPI and toncenter on the target network.
 * This ensures the BOC reaches the validators even if one endpoint is unreliable.
 */
async function broadcastBoc(boc: string, chain?: string): Promise<boolean> {
  const network = resolveNetwork(chain);
  const tonApiBase = TON_API_BASES[network];
  const toncenterBase = TONCENTER_BASES[network];

  // Fire both broadcasts in parallel for maximum reliability
  const [tonApiOk, toncenterOk] = await Promise.all([
    tryBroadcastTonApi(boc, tonApiBase),
    tryBroadcastToncenter(boc, toncenterBase),
  ]);

  if (tonApiOk || toncenterOk) {
    console.log(`[broadcastBoc] Broadcast confirmed (tonapi=${tonApiOk}, toncenter=${toncenterOk})`);
    return true;
  }

  // Fallback: try the other network (unlikely but safe)
  const fallbackNetwork = network === "testnet" ? "mainnet" : "testnet";
  console.warn(`[broadcastBoc] Primary network failed, trying ${fallbackNetwork} fallback`);
  const fallbackOk = await tryBroadcastTonApi(boc, TON_API_BASES[fallbackNetwork]);
  return fallbackOk;
}

export interface NFTTransferParams {
  nftAddress: string;
  recipientAddress: string;
  forwardAmount?: string; // in TON, default 0.05
}

export interface TONTransferParams {
  recipientAddress: string;
  amount: string; // in TON, e.g. "1.5"
  comment?: string;
  subscriptionTier?: SubscriptionTier;
  /** The wallet address to send FROM (uses session manager) */
  fromWalletAddress?: string;
  /** User ID for transaction logging */
  userId?: string;
  /** Wallet DB ID for transaction logging */
  walletId?: string;
  /** Lifetime zero fees flag from referral rewards */
  lifetimeZeroFees?: boolean;
  /** Service fee credit in TON */
  serviceFeeCreditTon?: number;
}

export type BatchProgressStatus = "pending" | "active" | "done" | "failed";

export interface NftDetailForLog {
  address: string;
  name: string;
  image: string | null;
  collection?: string;
}

export interface NFTBatchTransferOptions {
  subscriptionTier?: SubscriptionTier;
  /** The wallet address to send FROM (uses session manager) */
  fromWalletAddress?: string;
  /** Called when a batch's status changes (for stepper UI) */
  onBatchStatus?: (batchIndex: number, status: BatchProgressStatus, totalBatches: number) => void;
  /** User ID for transaction logging */
  userId?: string;
  /** Wallet DB ID for transaction logging */
  walletId?: string;
  /** NFT details for transaction logging (name, image, collection) */
  nftDetails?: NftDetailForLog[];
  /** Lifetime zero fees flag from referral rewards */
  lifetimeZeroFees?: boolean;
  /** Service fee credit in TON */
  serviceFeeCreditTon?: number;
}

/**
 * Safe hook to read the TonConnect wallet state without calling useTonWallet()
 * conditionally. Always calls useState + useEffect (unconditional hooks).
 */
function useSafeTonWallet(tonConnectUI: TonConnectUI | null): Wallet | null {
  const [wallet, setWallet] = useState<Wallet | null>(tonConnectUI?.wallet ?? null);
  useEffect(() => {
    if (!tonConnectUI) {
      setWallet(null);
      return;
    }
    setWallet(tonConnectUI.wallet ?? null);
    const unsub = tonConnectUI.onStatusChange((w: Wallet | null) => setWallet(w));
    return () => unsub();
  }, [tonConnectUI]);
  return wallet;
}

// Safe hook that handles missing TonConnect context
export function useTonConnect() {
  // Always call useContext — returns null if provider is absent
  const tonConnectUI = useContext(TonConnectUIContext) as TonConnectUI | null;
  const hasTonConnect = tonConnectUI !== null && tonConnectUI !== undefined;

  // Always call wallet sessions hook (provider always wraps everything)
  const walletSessions = useWalletSessions();

  // Always call the safe wallet hook (unconditional hooks inside)
  const wallet = useSafeTonWallet(tonConnectUI);

  const isConnected = !!wallet;
  const connectedAddress = wallet?.account?.address;

  // Connect wallet — silently resets the UI provider (no disconnect RPC)
  // so previously-captured per-wallet sessions stay alive.
  const connectWallet = useCallback(async () => {
    if (!tonConnectUI) {
      toast.error("TON Connect is not available");
      return;
    }
    try {
      // Clear UI provider storage without sending disconnect RPC
      clearUIProviderStorage();

      // After captureSession moves storage keys, the UI provider's
      // in-memory _wallet is stale (connected === true). The SDK's
      // connect() throws WalletAlreadyConnectedError if connected.
      // Reset the in-memory wallet via the public setter — this fires
      // statusChangeSubscriptions (React hooks update) without sending
      // any disconnect RPC to the wallet app. Captured per-wallet
      // sessions are completely unaffected.
      if (tonConnectUI.connected) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (tonConnectUI.connector as any).wallet = null;
      }

      await new Promise((r) => setTimeout(r, 300));
      await tonConnectUI.openModal();
    } catch (error) {
      console.error("Failed to open connect modal:", error);
      toast.error("Failed to open wallet connection");
    }
  }, [tonConnectUI]);

  // Silent reset — clears UI provider storage without disconnect RPC.
  // Per-wallet sessions managed by WalletSessionManager are unaffected.
  const disconnectWallet = useCallback(async () => {
    clearUIProviderStorage();
  }, []);

  /**
   * Helper: send a transaction either through a per-wallet session (if available)
   * or fall back to the UI provider.
   */
  /**
   * Resolve the chain ID for broadcast. Prefers the session manager's
   * connector info (which is always available for per-wallet sessions)
   * over the UI provider's wallet (which may be disconnected).
   */
  const resolveChainForAddress = useCallback((address?: string): string | undefined => {
    // 1. Try session manager's connector
    if (address) {
      const connector = walletSessionManager.getConnector(address);
      if (connector?.connected && connector.wallet?.account?.chain) {
        return connector.wallet.account.chain;
      }
    }
    // 2. Fall back to UI provider
    return wallet?.account?.chain;
  }, [wallet]);

  const sendTransactionVia = useCallback(
    async (
      fromAddress: string | undefined,
      transaction: { validUntil: number; messages: { address: string; amount: string; payload?: string; stateInit?: string }[] },
      options?: { ensureBroadcast?: boolean; chain?: string }
    ) => {
      // Resolve chain from session connector or UI provider
      const resolvedChain = options?.chain ?? resolveChainForAddress(fromAddress);

      // Try per-wallet session first (unless this is the currently active UI wallet)
      const sessionActive = fromAddress ? walletSessions?.isConnected(fromAddress) : false;
      const useUiProviderForActiveWallet =
        !!fromAddress &&
        !!connectedAddress &&
        addressesEqual(connectedAddress, fromAddress);

      const shouldNudgeTelegramWallet =
        !!fromAddress &&
        (walletSessionManager.getWalletAppUrl(fromAddress)?.includes("t.me/wallet") ?? false);

      console.log("[sendTransactionVia]", {
        fromAddress,
        sessionActive,
        uiProviderConnected: !!wallet,
        uiProviderAddress: connectedAddress,
        messageCount: transaction.messages.length,
        ensureBroadcast: !!options?.ensureBroadcast,
        chain: resolvedChain,
        preferUiProvider: useUiProviderForActiveWallet,
        shouldNudgeTelegramWallet,
      });

      const sendViaUiProvider = async (): Promise<{ boc: string }> => {
        if (!tonConnectUI) throw new Error("TON Connect is not available");
        console.log("[sendTransactionVia] Using UI provider");

        // Wrap the UI provider call in a timeout to prevent hanging
        // indefinitely when the TonConnect bridge silently drops.
        const FALLBACK_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes
        const uiSendPromise = tonConnectUI.sendTransaction(transaction);
        const uiTimeoutPromise = new Promise<never>((_, reject) => {
          setTimeout(() => {
            reject(
              new Error(
                "Transaction request timed out. The wallet may not have received the request. " +
                "Please check your wallet app — if you already approved the transaction, " +
                "it may still be processing on-chain."
              )
            );
          }, FALLBACK_TIMEOUT_MS);
        });

        return await Promise.race([uiSendPromise, uiTimeoutPromise]);
      };

      const sendViaWalletSession = async (address: string): Promise<{ boc: string }> => {
        console.log("[sendTransactionVia] Using per-wallet session");

        // Start bridge request first, then open wallet with delayed nudges.
        // Telegram Wallet can open too early and miss the first pending request.
        const sendPromise = walletSessions.sendTransaction(address, transaction);

        const openDelays = shouldNudgeTelegramWallet ? [500, 1800, 3200] : [250];
        const timers: number[] = [];
        let settled = false;

        for (const delay of openDelays) {
          const timerId = window.setTimeout(() => {
            if (settled) return;
            const opened = walletSessionManager.openWalletApp(address);
            if (!opened) {
              console.warn("[sendTransactionVia] Could not auto-open wallet app for", address);
            }
          }, delay);
          timers.push(timerId);
        }

        try {
          return await sendPromise;
        } finally {
          settled = true;
          timers.forEach((timerId) => window.clearTimeout(timerId));
        }
      };

      let result: { boc: string } | undefined;

      // For the currently connected wallet, prefer UI provider path.
      // This avoids some wallet/provider compatibility issues (notably W5 flows).
      if (useUiProviderForActiveWallet) {
        result = await sendViaUiProvider();
      } else if (fromAddress && sessionActive) {
        result = await sendViaWalletSession(fromAddress);
      } else if (fromAddress && !sessionActive && connectedAddress) {
        // Auto-capture: if the UI provider is connected to this wallet but no
        // per-wallet session exists yet, capture it inline so the transaction
        // goes through the session-manager path (consistent UX).
        let capturedSuccessfully = false;
        try {
          if (addressesEqual(connectedAddress, fromAddress)) {
            console.log("[sendTransactionVia] Auto-capturing session inline for", fromAddress);
            const captured = await walletSessions.captureSession(connectedAddress);
            if (captured && walletSessions.isConnected(fromAddress)) {
              capturedSuccessfully = true;
            }
          }
        } catch (e) {
          console.warn("[sendTransactionVia] Inline capture failed:", e);
        }

        // Send via the captured session — OUTSIDE the capture try-catch
        // so that sendTransaction errors (timeout, user cancel) propagate
        // up to the caller instead of being silently swallowed.
        if (capturedSuccessfully) {
          console.log("[sendTransactionVia] Inline capture succeeded, using session manager");
          result = await sendViaWalletSession(fromAddress);
        }
      }

      if (!result) {
        result = await sendViaUiProvider();
      }

      if (options?.ensureBroadcast) {
        if (!result?.boc) {
          throw new Error("Transaction was signed but no BOC was returned for broadcast verification.");
        }

        const broadcastOk = await broadcastBoc(result.boc, resolvedChain);
        if (!broadcastOk) {
          throw new Error("Transaction was signed but network broadcast could not be confirmed.");
        }
      } else if (result?.boc) {
        // Legacy fire-and-forget fallback for non-critical flows
        broadcastBoc(result.boc, resolvedChain);
      }

      return result;
    },
    [tonConnectUI, walletSessions, wallet, connectedAddress, resolveChainForAddress]
  );

  // Send TON to another wallet (with service fee)
  const sendTON = useCallback(
    async ({ recipientAddress, amount, comment, subscriptionTier = "free", fromWalletAddress, userId, walletId, lifetimeZeroFees = false, serviceFeeCreditTon = 0 }: TONTransferParams) => {
      const senderAddress = fromWalletAddress ?? connectedAddress;

      if (!senderAddress) {
        toast.error("Please connect your wallet first");
        return null;
      }

      // Open wallet app IMMEDIATELY (while still in user-gesture chain)
      if (fromWalletAddress) {
        walletSessionManager.openWalletApp(fromWalletAddress);
      }

      try {
        const { toTonConnectWalletAddress } = await import("@/lib/ton/address");
        const friendlyAddress = toTonConnectWalletAddress(recipientAddress);
        const amountNano = tonToNano(amount);

        console.log("Sending TON transfer:", {
          recipientAddress,
          friendlyAddress,
          amount,
          amountNano,
          comment,
          subscriptionTier,
          fromWalletAddress,
          lifetimeZeroFees,
          serviceFeeCreditTon,
        });

        // Build main transfer message with optional comment
        let mainPayload: string | undefined;
        if (comment) {
          const { beginCell } = await import("@ton/core");
          const commentCell = beginCell()
            .storeUint(0, 32) // op = 0 for comment
            .storeStringTail(comment)
            .endCell();
          mainPayload = commentCell.toBoc().toString("base64");
        }

        const mainMessage = {
          address: friendlyAddress,
          amount: amountNano,
          ...(mainPayload && { payload: mainPayload }),
        };

        // Calculate and build service fee message (skip if zero or covered by credit/lifetime)
        const rawServiceFee = calculateTonTransferFee(amount, subscriptionTier);
        const { effectiveFee, creditUsed } = calculateEffectiveFee(rawServiceFee, {
          lifetimeZeroFees,
          serviceFeeCreditTon,
        }, "ton");
        const effectiveFeeNum = parseFloat(effectiveFee);

        console.log("Service fee:", rawServiceFee, "effective:", effectiveFee, "creditUsed:", creditUsed);

        const messages: { address: string; amount: string; payload?: string }[] = [mainMessage];

        if (effectiveFeeNum > 0) {
          const serviceFeeMessage = await buildServiceFeeMessageAsync(effectiveFee);
          messages.push(serviceFeeMessage);
        }

        const transaction = {
          validUntil: Math.floor(Date.now() / 1000) + 300,
          messages,
        };

        const result = await sendTransactionVia(fromWalletAddress, transaction, { ensureBroadcast: true, chain: wallet?.account?.chain });
        console.log("TON transfer sent successfully:", result);

        // Deduct credit from profile if used (fire-and-forget)
        if (creditUsed > 0 && userId) {
          supabase
            .from("profiles")
            .select("service_fee_credit_ton")
            .eq("user_id", userId)
            .single()
            .then(({ data: p }) => {
              if (p) {
                const newCredit = Math.max(0, Number(p.service_fee_credit_ton) - creditUsed);
                supabase.from("profiles").update({ service_fee_credit_ton: newCredit }).eq("user_id", userId).then(() => {
                  console.log("Service fee credit deducted:", creditUsed, "remaining:", newCredit);
                });
              }
            });
        }

        // Log transaction to history (fire-and-forget)
        if (userId) {
          logTonTransfer({
            userId,
            walletId,
            fromAddress: senderAddress,
            toAddress: recipientAddress,
            amountTon: parseFloat(amount),
            gasFee: 0.005,
            serviceFee: effectiveFeeNum,
            boc: result?.boc,
            metadata: comment ? { comment } : undefined,
          });
        }

        return result;
      } catch (error: unknown) {
        console.error("TON transfer failed:", error);

        toast.error(friendlyError(error, "Failed to send TON. Please try again."));
        return null;
      }
    },
    [connectedAddress, sendTransactionVia, wallet]
  );

  // Send single NFT with proper TEP-62 transfer message
  const sendNFT = useCallback(
    async ({ nftAddress, recipientAddress, forwardAmount }: NFTTransferParams) => {
      if (!connectedAddress) {
        toast.error("Please connect your wallet first");
        return null;
      }

      // Open wallet app IMMEDIATELY (in user-gesture chain) to avoid popup blockers
      walletSessionManager.openWalletApp(connectedAddress);

      try {
        const contractAddress = toTonConnectContractAddress(nftAddress);

        const payload = buildNftTransferPayloadBase64({
          newOwnerAddress: recipientAddress,
          responseAddress: connectedAddress,
          forwardAmountTon: forwardAmount ?? "0.01",
        });

        const transaction = {
          validUntil: Math.floor(Date.now() / 1000) + 360,
          messages: [
            {
              address: contractAddress,
              amount: tonToNano("0.05"),
              payload,
            },
          ],
        };

        const result = await sendTransactionVia(undefined, transaction, { ensureBroadcast: true, chain: wallet?.account?.chain });
        console.log("Transaction sent successfully:", result);
        return result;
      } catch (error: unknown) {
        console.error("NFT transfer failed:", error);
        
        toast.error(friendlyError(error, "Failed to send NFT. Please try again."));
        return null;
      }
    },
    [connectedAddress, sendTransactionVia, wallet]
  );

  // Send multiple NFTs in batch (up to 3 per transaction to leave room for service fee)
  const sendNFTsBatch = useCallback(
    async (
      transfers: NFTTransferParams[],
      onProgress?: (completed: number, total: number) => void,
      options?: NFTBatchTransferOptions
    ) => {
      const fromAddr = options?.fromWalletAddress;
      const senderAddress = fromAddr ?? connectedAddress;

      if (!senderAddress) {
        toast.error("Please connect your wallet first");
        return {
          success: false,
          results: [],
          successCount: 0,
          failCount: transfers.length,
        };
      }

      // Open wallet app for first batch (must be in user-gesture chain)
      if (fromAddr) {
        walletSessionManager.openWalletApp(fromAddr);
      }

      const subscriptionTier = options?.subscriptionTier ?? "free";
      const results: { nftAddress: string; success: boolean; boc?: string; error?: string }[] = [];
      const onBatchStatus = options?.onBatchStatus;

      const batchSize = 3;
      const totalBatches = Math.ceil(transfers.length / batchSize);

      for (let i = 0; i < transfers.length; i += batchSize) {
        const batchIndex = Math.floor(i / batchSize);
        const batch = transfers.slice(i, i + batchSize);
        const isFirstBatch = batchIndex === 0;

        // For subsequent batches: wait for wallet to fully settle after
        // previous approval, then re-open the wallet app so it's ready
        // to receive the next transaction request.
        if (!isFirstBatch) {
          console.log(`[sendNFTsBatch] Batch ${batchIndex} completed. Waiting for wallet to settle before batch ${batchIndex + 1}/${totalBatches}...`);
          
          // Longer initial wait — gives the wallet time to broadcast the
          // previous transaction and return to its "ready" state.
          await new Promise((r) => setTimeout(r, 3000));

          // Verify the session is still alive before attempting to send
          const sessionStillActive = fromAddr ? walletSessions?.isConnected(fromAddr) : false;
          console.log(`[sendNFTsBatch] Session still active: ${sessionStillActive}`);

          if (!sessionStillActive && fromAddr) {
            // Session was dropped after previous transaction — try to
            // re-capture from UI provider if it's still connected
            if (connectedAddress && addressesEqual(connectedAddress, fromAddr)) {
              try {
                console.log("[sendNFTsBatch] Re-capturing session for next batch");
                await walletSessions?.captureSession(connectedAddress);
              } catch (e) {
                console.warn("[sendNFTsBatch] Session re-capture failed:", e);
              }
            }
          }

          toast.info(`Approve transaction ${batchIndex + 1} of ${totalBatches} in your wallet.`);

          // Re-open the wallet app so the user sees the new request
          if (fromAddr) {
            walletSessionManager.openWalletApp(fromAddr);
          }
          
          // Small extra delay after opening app so the bridge reconnects
          await new Promise((r) => setTimeout(r, 1000));
        }

        // Mark this batch as active
        onBatchStatus?.(batchIndex, "active", totalBatches);

        try {
          const nftMessages = batch.map((transfer) => {
            const contractAddress = toTonConnectContractAddress(transfer.nftAddress);

            const payload = buildNftTransferPayloadBase64({
              newOwnerAddress: transfer.recipientAddress,
              responseAddress: senderAddress,
              forwardAmountTon: transfer.forwardAmount ?? "0.01",
            });

            return {
              address: contractAddress,
              amount: tonToNano("0.05"),
              payload,
            };
          });

          // Calculate and build service fee message for this batch (skip if zero or covered)
          const rawServiceFee = calculateNftTransferFee(batch.length, subscriptionTier);
          const { effectiveFee, creditUsed: _creditUsed } = calculateEffectiveFee(rawServiceFee, {
            lifetimeZeroFees: options?.lifetimeZeroFees ?? false,
            serviceFeeCreditTon: options?.serviceFeeCreditTon ?? 0,
          }, "nft");
          const serviceFeeNum = parseFloat(effectiveFee);

          const messages = [...nftMessages];
          if (serviceFeeNum > 0) {
            const serviceFeeMessage = await buildServiceFeeMessageAsync(effectiveFee);
            messages.push(serviceFeeMessage);
          }

          const transaction = {
            validUntil: Math.floor(Date.now() / 1000) + 300,
            messages,
          };

          console.log(`[sendNFTsBatch] Sending batch ${batchIndex + 1}/${totalBatches} with ${messages.length} messages`);
          const result = await sendTransactionVia(fromAddr, transaction, { ensureBroadcast: true, chain: wallet?.account?.chain });
          console.log(`[sendNFTsBatch] Batch ${batchIndex + 1} approved successfully`);

          // Mark batch as done
          onBatchStatus?.(batchIndex, "done", totalBatches);

          batch.forEach((transfer) => {
            results.push({
              nftAddress: transfer.nftAddress,
              success: true,
              boc: result.boc,
            });
          });

          // Log NFT batch transfer to history (fire-and-forget)
          if (options?.userId) {
            const batchNftDetails = batch.map((t) => {
              const detail = options.nftDetails?.find((d) => d.address === t.nftAddress);
              return {
                address: t.nftAddress,
                name: detail?.name || `NFT ${t.nftAddress.slice(0, 8)}`,
                image: detail?.image || null,
                collection: detail?.collection || null,
              };
            });

            logNftTransfer({
              userId: options.userId,
              walletId: options.walletId,
              fromAddress: senderAddress,
              toAddress: batch[0].recipientAddress,
              nftCount: batch.length,
              gasFee: batch.length * 0.05, // estimated gas per NFT
              serviceFee: serviceFeeNum,
              boc: result.boc,
              metadata: {
                batchIndex,
                totalBatches,
                nftAddresses: batch.map((t) => t.nftAddress),
                nftDetails: batchNftDetails,
              },
            });
          }
        } catch (error) {
          // Mark batch as failed
          onBatchStatus?.(batchIndex, "failed", totalBatches);
          console.error(`Batch ${batchIndex + 1} transfer failed:`, error);
          
          const errorMessage = error instanceof Error ? error.message : "Unknown error";
          
          batch.forEach((transfer) => {
            results.push({ 
              nftAddress: transfer.nftAddress, 
              success: false,
              error: errorMessage,
            });
          });
          
          // If user rejected, stop processing remaining batches
          toast.error(friendlyError(error, `Batch ${batchIndex + 1} failed. Please try again.`));
          if (isUserCancellation(error)) break;
          // Non-rejection errors: also stop remaining batches to avoid cascading failures
          break;
        }

        onProgress?.(Math.min(i + batchSize, transfers.length), transfers.length);
      }

      const successCount = results.filter((r) => r.success).length;
      return {
        success: successCount === transfers.length,
        results,
        successCount,
        failCount: transfers.length - successCount,
      };
    },
    [connectedAddress, sendTransactionVia, walletSessions, wallet]
  );

  // Send a raw transaction (for custom messages like Jetton transfers)
  const sendRawTransaction = useCallback(
    async (
      transaction: { validUntil: number; messages: { address: string; amount: string; payload?: string }[] },
      fromWalletAddress?: string,
      skipOpenWallet = false
    ) => {
      const senderAddress = fromWalletAddress ?? connectedAddress;
      if (!senderAddress) {
        toast.error("Please connect your wallet first");
        return null;
      }
      if (fromWalletAddress && !skipOpenWallet) {
        walletSessionManager.openWalletApp(fromWalletAddress);
      }
      try {
        return await sendTransactionVia(fromWalletAddress, transaction, { ensureBroadcast: true, chain: wallet?.account?.chain });
      } catch (error) {
        console.error("Raw transaction failed:", error);
        if (!isUserCancellation(error)) {
          toast.error(friendlyError(error, "Transaction failed. Please try again."));
        }
        return null;
      }
    },
    [connectedAddress, sendTransactionVia, wallet]
  );

  // Check if a wallet address matches the connected TON wallet
  const checkWalletMatch = useCallback(
    (trackedWalletAddress: string): boolean => {
      if (!connectedAddress) return false;
      
      try {
        return addressesEqual(connectedAddress, trackedWalletAddress);
      } catch (error) {
        console.error("Error comparing addresses:", error);
        return false;
      }
    },
    [connectedAddress]
  );

  // Check if a wallet is connected — via session manager OR the UI provider
  const isWalletConnectedToTonConnect = useCallback(
    (trackedWalletAddress: string): boolean => {
      // 1. Check per-wallet session manager first
      if (walletSessions?.isConnected(trackedWalletAddress)) {
        return true;
      }

      // 2. Fall back to checking the UI provider's active wallet
      if (!connectedAddress) return false;

      // Use proper cross-format address comparison
      try {
        return addressesEqual(connectedAddress, trackedWalletAddress);
      } catch {
        return false;
      }
    },
    [connectedAddress, walletSessions]
  );

  // Memoize the return object to prevent unnecessary re-renders
  return useMemo(() => ({
    isConnected: hasTonConnect ? isConnected : false,
    connectedAddress: hasTonConnect ? connectedAddress : undefined,
    wallet: hasTonConnect ? wallet : undefined,
    connectWallet,
    disconnectWallet,
    sendTON,
    sendNFT,
    sendNFTsBatch,
    sendRawTransaction,
    isWalletConnectedToTonConnect,
    checkWalletMatch,
    isAvailable: hasTonConnect,
  }), [
    hasTonConnect,
    isConnected,
    connectedAddress,
    wallet,
    connectWallet,
    disconnectWallet,
    sendTON,
    sendNFT,
    sendNFTsBatch,
    sendRawTransaction,
    isWalletConnectedToTonConnect,
    checkWalletMatch,
  ]);
}
