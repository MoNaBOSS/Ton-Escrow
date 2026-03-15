import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { Header } from "@/components/layout/Header";
import { useAuth } from "@/hooks/useAuth";
import { useEscrowOffers, type EscrowOffer } from "@/hooks/useEscrowOffers";
import { useUserWallets } from "@/hooks/useUserWallets";
import { useWalletAssets } from "@/hooks/useWalletAssets";
import { useTonConnect } from "@/hooks/useTonConnect";
import { useEscrowKey } from "@/hooks/useEscrowKey";
import { useLatestFloorPrices } from "@/hooks/useLatestFloorPrices";
import { useSubscription } from "@/hooks/useSubscription";
import { EscrowKeyBadge } from "@/components/ui/escrow-key-badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { motion } from "framer-motion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SkeletonLoader } from "@/components/ui/skeleton-loader";
import {
  Table,
  TableHeader,
  TableBody,
  TableHead,
  TableRow,
  TableCell,
} from "@/components/ui/table";
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "@/components/ui/pagination";
import {
  Shield,
  Plus,
  Clock,
  CheckCircle2,
  XCircle,
  Timer,
  ArrowRight,
  Coins,
  Image as ImageIcon,
  ExternalLink,
  Copy,
  ShoppingCart,
  Share2,
  Ban,
  Check,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Search,
  HelpCircle,
} from "lucide-react";
import { toast } from "sonner";
import { shortenFriendlyAddress, toTonConnectWalletAddress, toTonConnectContractAddress } from "@/lib/ton/address";
import { toTonApiAccount } from "@/lib/ton/tonApiAddress";
import { tonToNano, buildNftTransferPayloadBase64 } from "@/lib/ton/nftTransfer";
import { walletSessionManager } from "@/lib/ton/walletSessionManager";
import { bocToHash, ensureHash } from "@/lib/ton/bocHash";
import {
  FACTORY_ADDRESS,
  OPCODES,
  ESCROW_STATES,
  buildAcceptPayload,
  buildRetryPayload,
  buildEmergencyPayload,
  buildCancelPayload,
  buildRejectPayload,
  buildClaimPayload,
  generateSalt,
  getEscrowAddress,
  getEscrowVersion,
  checkEscrowContractHealth,
} from "@/lib/ton/escrowMessages";
import { CreateOfferDialog } from "@/components/escrow/CreateOfferDialog";
import { AcceptOfferDialog } from "@/components/escrow/AcceptOfferDialog";
import { CancelOfferDialog } from "@/components/escrow/CancelOfferDialog";
import { friendlyError, isUserCancellation } from "@/lib/friendlyErrors";
import { supabase } from "@/integrations/supabase/client";
import type { NFTData } from "@/components/wallets/types";

const STATUS_CONFIG: Record<string, { label: string; color: string; icon: typeof Clock }> = {
  initializing: { label: "Awaiting NFTs", color: "bg-yellow-500/15 text-yellow-400 border-yellow-500/25", icon: Timer },
  active: { label: "Active", color: "bg-primary/15 text-primary border-primary/25", icon: Clock },
  completed: { label: "Completed", color: "bg-green-500/15 text-green-400 border-green-500/25", icon: CheckCircle2 },
  rejected: { label: "Cancelled", color: "bg-destructive/15 text-destructive border-destructive/25", icon: XCircle },
  cancelled: { label: "Cancelled", color: "bg-destructive/15 text-destructive border-destructive/25", icon: XCircle },
  expired: { label: "Expired", color: "bg-muted-foreground/15 text-muted-foreground border-muted-foreground/25", icon: Timer },
  claimed: { label: "Claimed", color: "bg-muted-foreground/15 text-muted-foreground border-muted-foreground/25", icon: CheckCircle2 },
};

function getMinutesLeft(expirationTimestamp: string): number {
  const timeLeft = new Date(expirationTimestamp).getTime() - Date.now();
  return Math.max(0, Math.floor(timeLeft / (1000 * 60)));
}

const ITEMS_PER_PAGE = 10;

type SortField = "from" | "to" | "price" | "created" | "expires" | "status";
type SortDir = "asc" | "desc";

// ── Legacy offer detection ──────────────────────────────
// Offers created before the contract fix (salt vs deposited_count) are broken.
// All state-changing actions on these offers are disabled.
const LEGACY_CUTOFF = import.meta.env.VITE_LEGACY_ESCROW_CUTOFF;
function isLegacyOffer(offer: EscrowOffer): boolean {
  if (!LEGACY_CUTOFF) return false;
  return new Date(offer.created_at) < new Date(LEGACY_CUTOFF);
}

export default function Escrow() {
  const { user, setNavigationLock } = useAuth();
  const escrowKey = useEscrowKey(user?.id);
  const { offers, isLoading, createOffer, getOffer, updateStatus, fetchOffers } = useEscrowOffers();
  const { wallets, isLoading: walletsLoading, fetchWallets } = useUserWallets(user?.id);
  const { getWalletNfts, syncWalletAssets, nfts, removeNftsOptimistically, isLoading: isLoadingAssets } = useWalletAssets(user?.id, "testnet");
  const { getFloorPrice } = useLatestFloorPrices();
  const { tier: subscriptionTier } = useSubscription();

  useEffect(() => {
    if (user?.id) fetchWallets();
  }, [user?.id, fetchWallets]);

  useEffect(() => {
    if (wallets.length > 0) {
      syncWalletAssets(wallets);
    }
  }, [wallets, syncWalletAssets]);

  const { sendRawTransaction, isWalletConnectedToTonConnect, connectWallet, isConnected } = useTonConnect();
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useState("all");
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [creationStep, setCreationStep] = useState<string | null>(null);
  const pendingOfferParamsRef = useRef<null | Parameters<typeof handleCreateOffer>[0]>(null);
  const reconnectingForCreateRef = useRef(false);
  const [acceptOffer, setAcceptOffer] = useState<EscrowOffer | null>(null);
  const [isAccepting, setIsAccepting] = useState(false);
  const [isRejecting, setIsRejecting] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [cancelConfirmOffer, setCancelConfirmOffer] = useState<EscrowOffer | null>(null);
  const [deepLinkLoading, setDeepLinkLoading] = useState(false);
  const deepLinkHandled = useRef(false);

  // Pagination & sorting state
  const [currentPage, setCurrentPage] = useState(1);
  const [sortField, setSortField] = useState<SortField | null>(null);
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [searchCode, setSearchCode] = useState("");
  const [searchLoading, setSearchLoading] = useState(false);

  // ── Escrow key resolution for From/To display ─────────
  const [escrowKeyMap, setEscrowKeyMap] = useState<Record<string, string>>({});

  useEffect(() => {
    if (offers.length === 0) return;
    const userIds = new Set<string>();
    for (const o of offers) {
      userIds.add(o.user_id);
      if (o.receiver_user_id) userIds.add(o.receiver_user_id);
    }
    const toResolve = [...userIds].filter((id) => !escrowKeyMap[id]);
    if (toResolve.length === 0) return;

    supabase.functions
      .invoke("escrow-api", {
        body: { action: "resolve_user_escrow_keys", user_ids: toResolve },
      })
      .then(({ data }) => {
        if (data?.keys) {
          setEscrowKeyMap((prev) => ({ ...prev, ...data.keys }));
        }
      });
  }, [offers]);

  // ── Deep-link handler: /escrow?code=XXXX ───────────────
  useEffect(() => {
    const code = searchParams.get("code");
    if (!code || !user || deepLinkHandled.current) return;
    deepLinkHandled.current = true;

    (async () => {
      setDeepLinkLoading(true);
      try {
        const offer = await getOffer(undefined, code);
        if (offer) {
          if (offer.status === "initializing") {
            toast.info("This trade is still being set up. Try again shortly.");
          } else if (offer.user_id === user?.id) {
            toast.info("This is your own trade. You can manage it from the table.");
          } else if (offer.status === "active") {
            setAcceptOffer(offer);
          } else {
            toast.info(`Trade ${code.slice(0, 8)}… is ${offer.status}.`);
          }
        } else {
          toast.error("Trade not found. The code may be invalid or expired.");
        }
      } catch {
        toast.error("Failed to load trade from link.");
      } finally {
        setDeepLinkLoading(false);
        setSearchParams({}, { replace: true });
      }
    })();
  }, [searchParams, user, getOffer, setSearchParams]);

  const linkedWallets = useMemo(
    () => wallets.filter((w) => w.connection_type === "linked"),
    [wallets]
  );

  useEffect(() => {
    // Only re-open the dialog after a deliberate reconnect (user was sent to connect wallet)
    // and the dialog is not already open (avoid spurious triggers during active flows).
    if (!reconnectingForCreateRef.current || !isConnected || createDialogOpen || isCreating) return;
    reconnectingForCreateRef.current = false;
    setCreateDialogOpen(true);
    toast.success("Wallet connected! You can now submit your trade.");
  }, [isConnected, createDialogOpen, isCreating]);

  // Filter offers: hide open offers (no receiver) that aren't owned by user
  const filteredOffers = useMemo(() => {
    let result = offers.filter((o) => {
      // Open offers (no receiver_user_id) should only be visible to the creator
      if (!o.receiver_user_id && o.user_id !== user?.id) return false;
      // Initializing offers should only be visible to the creator (NFTs not yet deposited)
      if (o.status === "initializing" && o.user_id !== user?.id) return false;
      return true;
    });

    if (tab === "created") result = result.filter((o) => o.user_id === user?.id);
    else if (tab === "received") result = result.filter((o) => o.user_id !== user?.id);
    else if (tab === "active") result = result.filter((o) => o.status === "active");

    return result;
  }, [offers, tab, user?.id]);

  // Sorting
  const sortedOffers = useMemo(() => {
    if (!sortField) return filteredOffers;
    const sorted = [...filteredOffers];
    const dir = sortDir === "asc" ? 1 : -1;

    sorted.sort((a, b) => {
      switch (sortField) {
        case "from": {
          const aKey = a.user_id === user?.id ? "You" : (escrowKeyMap[a.user_id] || "");
          const bKey = b.user_id === user?.id ? "You" : (escrowKeyMap[b.user_id] || "");
          return aKey.localeCompare(bKey) * dir;
        }
        case "to": {
          const aTo = a.receiver_user_id ? (a.receiver_user_id === user?.id ? "You" : (escrowKeyMap[a.receiver_user_id] || "")) : "Open";
          const bTo = b.receiver_user_id ? (b.receiver_user_id === user?.id ? "You" : (escrowKeyMap[b.receiver_user_id] || "")) : "Open";
          return aTo.localeCompare(bTo) * dir;
        }
        case "price":
          return (a.asking_price_ton - b.asking_price_ton) * dir;
        case "created":
          return (new Date(a.created_at).getTime() - new Date(b.created_at).getTime()) * dir;
        case "expires":
          return (new Date(a.expiration_timestamp).getTime() - new Date(b.expiration_timestamp).getTime()) * dir;
        case "status":
          return a.status.localeCompare(b.status) * dir;
        default:
          return 0;
      }
    });
    return sorted;
  }, [filteredOffers, sortField, sortDir, user?.id, escrowKeyMap]);

  // Pagination
  const totalPages = Math.max(1, Math.ceil(sortedOffers.length / ITEMS_PER_PAGE));
  const paginatedOffers = useMemo(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    return sortedOffers.slice(start, start + ITEMS_PER_PAGE);
  }, [sortedOffers, currentPage]);

  // Reset page when filter/sort changes
  useEffect(() => { setCurrentPage(1); }, [tab, sortField, sortDir]);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDir("desc");
    }
  };

  const SortIcon = ({ field }: { field: SortField }) => {
    if (sortField !== field) return <ArrowUpDown className="h-3 w-3 ml-1 opacity-40" />;
    return sortDir === "asc"
      ? <ArrowUp className="h-3 w-3 ml-1 text-primary" />
      : <ArrowDown className="h-3 w-3 ml-1 text-primary" />;
  };

  // ── Search by offer code ──────────────────────────────
  const handleSearchCode = async () => {
    const code = searchCode.trim();
    if (!code) return;
    setSearchLoading(true);
    try {
      const offer = await getOffer(undefined, code);
      if (offer) {
        const isOwnOffer = offer.user_id === user?.id;
        if (isOwnOffer) {
          toast.info("This is your own trade. You can manage it from the table.");
        } else if (offer.status === "initializing") {
          toast.info("This trade is still being set up. Try again shortly.");
        } else if (offer.status === "active") {
          setAcceptOffer(offer);
        } else {
          toast.info(`Trade ${code.slice(0, 8)}… is ${offer.status}.`);
        }
      } else {
        toast.error("No trade found with that code.");
      }
    } catch {
      toast.error("Failed to search for trade.");
    } finally {
      setSearchLoading(false);
      setSearchCode("");
    }
  };

  const stats = useMemo(() => {
    const active = offers.filter((o) => o.status === "active").length;
    const completed = offers.filter((o) => o.status === "completed").length;
    const totalVolume = offers
      .filter((o) => o.status === "completed")
      .reduce((sum, o) => sum + o.asking_price_ton, 0);
    return { active, completed, totalVolume };
  }, [offers]);

  const getNftsForWallet = useCallback(
    (walletId: string): NFTData[] => getWalletNfts(walletId),
    [getWalletNfts]
  );

  // ── Share Offer ───────────────────────────────────────
  const handleShareOffer = (offer: EscrowOffer) => {
    const offerUrl = `${window.location.origin}/escrow?code=${offer.offer_code}`;
    navigator.clipboard.writeText(offerUrl);
    toast.success("Trade link copied to clipboard!", {
      description: "Share this link with the buyer to let them accept.",
    });
  };

  // ── Cancel Offer Flow ─────────────────────────────────
  // v2: send OP_CANCEL on-chain to return NFTs. v1: DB-only.
  const handleCancelOffer = (offer: EscrowOffer) => {
    if (isCancelling) return;
    setCancelConfirmOffer(offer);
  };

  const executeCancelOffer = async () => {
    const offer = cancelConfirmOffer;
    if (!offer) return;
    setCancelConfirmOffer(null);

    if (isLegacyOffer(offer)) {
      toast.error("This trade uses an older contract that can't process cancellations. It will auto-expire and your NFTs can be recovered after expiry by the updated system.", { duration: 12000 });
      return;
    }

    setIsCancelling(true);
    setNavigationLock(true);

    try {
      const isDeployedActive = !offer.offer_address.startsWith("pending:") && offer.status === "active";

      if (isDeployedActive) {
        // Check contract version
        const version = await getEscrowVersion(offer.offer_address);

        if (version >= 2) {
          // v2: send OP_CANCEL on-chain to return NFTs
          const wallet = linkedWallets.find((w) => w.wallet_address === offer.creator_wallet_address);
          if (!wallet || !isWalletConnectedToTonConnect(wallet.wallet_address)) {
            toast.error("Connect the creator wallet via TON Connect to cancel");
            connectWallet();
            return;
          }

          const nftCount = offer.nft_addresses?.length ?? 0;
          const gasAmount = Math.max(0.15, 0.07 * nftCount + 0.1);
          const payload = buildCancelPayload();
          const transaction = {
            validUntil: Math.floor(Date.now() / 1000) + 300,
            messages: [{
              address: toTonConnectContractAddress(offer.offer_address),
              amount: tonToNano(gasAmount.toString()),
              payload,
            }],
          };

          toast.info("Waiting for Tonkeeper confirmation…");
          const result = await sendRawTransaction(transaction, wallet.wallet_address);
          if (!result) {
            toast.error("Cancel transaction was not sent.");
            return;
          }

          // Poll on-chain for state 4 (CANCELLED) before updating DB
          const { pollEscrowState } = await import("@/lib/ton/escrowMessages");
          let confirmed = false;
          for (let i = 0; i < 10; i++) {
            await new Promise((r) => setTimeout(r, 3000));
            const onChain = await pollEscrowState(offer.offer_address);
            if (onChain && onChain.state === 4) {
              confirmed = true;
              break;
            }
          }
          if (!confirmed) {
            toast.warning("On-chain confirmation timed out. The cancel may still be processing.", { duration: 8000 });
            return;
          }
        }
      }

      await updateStatus(offer.id, "cancelled");
      toast.success("Trade cancelled.");
    } catch (err) {
      if (!isUserCancellation(err)) {
        console.error("Cancel offer error:", err);
        toast.error(friendlyError(err, "Failed to cancel trade"));
      }
    } finally {
      setIsCancelling(false);
      setNavigationLock(false);
    }
  };

  // ── Reject Offer Flow (receiver rejects) ──────────────
  // v2: send OP_REJECT on-chain. v1: DB-only.
  const handleRejectOffer = async (offer: EscrowOffer) => {
    if (isLegacyOffer(offer)) {
      toast.error("This trade uses an older contract version. Rejection is not available — the trade will auto-expire.", { duration: 12000 });
      return;
    }

    const confirmed = window.confirm(
      "Reject this trade? The creator's NFTs will be returned."
    );
    if (!confirmed) return;

    setIsRejecting(true);
    setNavigationLock(true);

    try {
      const isDeployed = !offer.offer_address.startsWith("pending:");
      const hasBuyerOnChain = offer.receiver_user_id !== null && offer.buyer_wallet_address !== null;

      if (isDeployed && offer.status === "active" && hasBuyerOnChain) {
        const version = await getEscrowVersion(offer.offer_address);

        if (version >= 2) {
          // Verify connected wallet matches buyer address (contract requires sender == buyer)
          const wallet = linkedWallets.find((w) =>
            w.wallet_address === offer.buyer_wallet_address &&
            isWalletConnectedToTonConnect(w.wallet_address)
          );
          if (!wallet) {
            toast.error("Connect the buyer wallet via TON Connect to reject. The wallet must match the offer's designated buyer.");
            connectWallet();
            return;
          }

          const nftCount = offer.nft_addresses?.length ?? 0;
          const gasAmount = Math.max(0.15, 0.07 * nftCount + 0.1);
          const payload = buildRejectPayload();
          const transaction = {
            validUntil: Math.floor(Date.now() / 1000) + 300,
            messages: [{
              address: toTonConnectContractAddress(offer.offer_address),
              amount: tonToNano(gasAmount.toString()),
              payload,
            }],
          };

          toast.info("Waiting for Tonkeeper confirmation…");
          const result = await sendRawTransaction(transaction, wallet.wallet_address);
          if (!result) {
            toast.error("Reject transaction was not sent.");
            return;
          }

          // Poll on-chain for state 4 (CANCELLED) before updating DB
          const { pollEscrowState } = await import("@/lib/ton/escrowMessages");
          let onChainConfirmed = false;
          for (let i = 0; i < 10; i++) {
            await new Promise((r) => setTimeout(r, 3000));
            const onChain = await pollEscrowState(offer.offer_address);
            if (onChain && onChain.state === 4) {
              onChainConfirmed = true;
              break;
            }
          }
          if (!onChainConfirmed) {
            toast.warning("On-chain confirmation timed out. The reject may still be processing.", { duration: 8000 });
            return;
          }
        }
      }
      // If no buyer set on-chain (open offer), skip on-chain reject — DB-only
      // This avoids exit code 710 (buyer not set)

      await updateStatus(offer.id, "rejected");
      toast.success("Trade rejected.", {
        description: hasBuyerOnChain ? "The creator's NFTs will be returned." : "Trade marked as rejected.",
      });
      setAcceptOffer(null);
    } catch (err) {
      if (!isUserCancellation(err)) {
        console.error("Reject offer error:", err);
        toast.error(friendlyError(err, "Failed to reject trade"));
      }
    } finally {
      setIsRejecting(false);
      setNavigationLock(false);
    }
  };

  // ── Claim NFTs (expired offers) ────────────────────────
  // v2: send OP_CLAIM on-chain. v1: emergency rescue only in TRANSFERRING state.
  const handleExpireOffer = async (offer: EscrowOffer) => {
    if (isLegacyOffer(offer)) {
      toast.error("This trade uses an older contract that can't process claims. Your NFTs will be recoverable once the contract expires and the system is upgraded.", { duration: 12000 });
      return;
    }

    const isUndeployed = offer.offer_address.startsWith("pending:");

    if (isUndeployed) {
      await updateStatus(offer.id, "expired");
      toast.success("Trade marked as expired.");
      return;
    }

    setIsCancelling(true);
    setNavigationLock(true);

    try {
      const version = await getEscrowVersion(offer.offer_address);
      const { pollEscrowState } = await import("@/lib/ton/escrowMessages");
      const onChain = await pollEscrowState(offer.offer_address);

      if (!onChain) {
        await updateStatus(offer.id, "expired");
        toast.info("Trade marked as expired. Contract not found on-chain.");
        return;
      }

      // ── v2 claim path ──────────────────────────────────
      if (version >= 2) {
        // v2: OP_CLAIM works for CANCELLED or READY+expired
        if (onChain.state === 1 && onChain.deposited === 0) {
          await updateStatus(offer.id, "expired");
          toast.info("No NFTs deposited on this contract. Marked as expired.");
          return;
        }

        const wallet = linkedWallets.find((w) => w.wallet_address === offer.creator_wallet_address);
        if (!wallet || !isWalletConnectedToTonConnect(wallet.wallet_address)) {
          toast.error("Connect the creator wallet via TON Connect to claim NFTs");
          connectWallet();
          return;
        }

        const nftCount = offer.nft_addresses?.length ?? 1;
        const gasAmount = Math.max(0.15, 0.07 * nftCount + 0.1);
        const payload = buildClaimPayload();
        const transaction = {
          validUntil: Math.floor(Date.now() / 1000) + 300,
          messages: [{
            address: toTonConnectContractAddress(offer.offer_address),
            amount: tonToNano(gasAmount.toString()),
            payload,
          }],
        };

        toast.info("Waiting for Tonkeeper confirmation…");
        const result = await sendRawTransaction(transaction, wallet.wallet_address);
        if (result) {
          // Poll on-chain for state 4 before updating DB to "claimed"
          const { pollEscrowState: pollClaim } = await import("@/lib/ton/escrowMessages");
          let claimConfirmed = false;
          for (let i = 0; i < 10; i++) {
            await new Promise((r) => setTimeout(r, 3000));
            const onChainClaim = await pollClaim(offer.offer_address);
            if (onChainClaim && onChainClaim.state === 4) {
              claimConfirmed = true;
              break;
            }
          }
          if (!claimConfirmed) {
            toast.warning("On-chain confirmation timed out. The claim may still be processing.", { duration: 8000 });
            return;
          }
          await updateStatus(offer.id, "claimed");
          toast.success("Claim confirmed — NFTs will be returned to your wallet.");
        }
        return;
      }

      // ── v1 legacy path ─────────────────────────────────
      if (onChain.state === 1) {
        await updateStatus(offer.id, "expired");
        toast.warning("NFTs deposited to this v1 escrow cannot be recovered automatically.", {
          description: "The contract is in READY state and has no withdrawal mechanism. A contract upgrade is needed. Contact support.",
          duration: 12000,
        });
        return;
      }

      if (onChain.state === 2) {
        const RESCUE_DELAY_MS = 604800 * 1000;
        const expirationTime = new Date(offer.expiration_timestamp).getTime();
        const rescueAvailableAt = expirationTime + RESCUE_DELAY_MS;

        if (Date.now() < rescueAvailableAt) {
          const daysLeft = Math.ceil((rescueAvailableAt - Date.now()) / (1000 * 60 * 60 * 24));
          await updateStatus(offer.id, "expired");
          toast.info(`Emergency rescue available in ~${daysLeft} day${daysLeft !== 1 ? "s" : ""}.`);
          return;
        }

        if (onChain.failureBitmap === 0) {
          toast.info("No failed transfers to rescue.");
          return;
        }

        const wallet = linkedWallets.find((w) => w.wallet_address === offer.creator_wallet_address);
        if (!wallet || !isWalletConnectedToTonConnect(wallet.wallet_address)) {
          toast.error("Connect the creator wallet via TON Connect to reclaim your NFTs");
          connectWallet();
          return;
        }

        const payload = buildEmergencyPayload();
        const claimAmount = Math.max(0.15, 0.08 * offer.nft_addresses.length);
        const transaction = {
          validUntil: Math.floor(Date.now() / 1000) + 300,
          messages: [{
            address: toTonConnectContractAddress(offer.offer_address),
            amount: tonToNano(claimAmount.toString()),
            payload,
          }],
        };

        const result = await sendRawTransaction(transaction, wallet.wallet_address);
        if (result) {
          await updateStatus(offer.id, "claimed");
          toast.success("Emergency rescue sent — NFTs will be returned.");
        }
        return;
      }

      const label = onChain.state === 3 ? "completed" : "cancelled";
      await updateStatus(offer.id, label);
      toast.info(`Trade is already ${label} on-chain.`);
    } catch (err) {
      if (!isUserCancellation(err)) {
        console.error("Expire/claim error:", err);
        toast.error(friendlyError(err, "Failed to claim NFTs"));
      }
    } finally {
      setIsCancelling(false);
      setNavigationLock(false);
    }
  };

  // ── Retry Transfer (recovery for stuck NFTs) ───────────
  // OP_RETRY requires state == STATE_TRANSFERRING (2) and failure_bitmap != 0.
  // The buyer sends the retry — they're the ones waiting for NFTs.
  const handleRetryTransfer = async (offer: EscrowOffer) => {
    if (isLegacyOffer(offer)) {
      toast.error("This trade uses an older contract version. Retry is not available for legacy trades.", { duration: 10000 });
      return;
    }

    setIsCancelling(true);
    setNavigationLock(true);

    try {
      // The buyer sends OP_RETRY — they are waiting to receive the NFTs
      const walletAddress = offer.buyer_wallet_address;

      if (!walletAddress) {
        toast.error("No buyer wallet address found for this offer");
        return;
      }

      const wallet = linkedWallets.find((w) => w.wallet_address === walletAddress);
      if (!wallet || !isWalletConnectedToTonConnect(wallet.wallet_address)) {
        toast.error("Connect your buyer wallet via TON Connect first");
        connectWallet();
        return;
      }

      // ── Pre-flight: verify contract is in TRANSFERRING state on-chain ──────
      // OP_RETRY only works when state == STATE_TRANSFERRING (2) and failure_bitmap != 0.
      // If the contract doesn't exist or is in the wrong state, the transaction will bounce.
      const { pollEscrowState } = await import("@/lib/ton/escrowMessages");
      const onChainState = await pollEscrowState(offer.offer_address);
      
      if (!onChainState) {
        toast.error("Could not verify contract state on-chain.", {
          description: "The escrow contract may not be deployed or the network is unreachable. If the problem persists, contact support.",
          duration: 8000,
        });
        return;
      }

      // State 2 = STATE_TRANSFERRING — the only state where OP_RETRY is valid
      if (onChainState.state !== 2) {
        const stateLabels: Record<number, string> = {
          1: "READY (awaiting buyer payment)",
          3: "COMPLETED (NFTs already delivered)",
          4: "CANCELLED",
        };
        const stateLabel = stateLabels[onChainState.state] ?? `state ${onChainState.state}`;
        toast.error(`Cannot retry: contract is in ${stateLabel}`, {
          description: onChainState.state === 3
            ? "The NFT transfer completed successfully. Check your wallet for the NFT."
            : "Retry is only available when NFT transfers are stuck mid-flight.",
          duration: 8000,
        });
        // If on-chain state is COMPLETED (3), sync DB
        if (onChainState.state === 3) {
          await updateStatus(offer.id, "completed");
        }
        return;
      }

      if (onChainState.failureBitmap === 0) {
        toast.info("No failed transfers to retry. If NFTs haven't arrived yet, please wait — they may still be in transit.", {
          duration: 6000,
        });
        return;
      }

      // NOTE: openWalletApp is called inside sendRawTransaction.

      const payload = buildRetryPayload();
      // Gas: 0.1 TON per NFT + 0.1 buffer for the retry op
      const gasAmount = 0.1 * offer.nft_addresses.length + 0.1;
      const transaction = {
        validUntil: Math.floor(Date.now() / 1000) + 300,
        messages: [
          {
            address: toTonConnectContractAddress(offer.offer_address),
            amount: tonToNano(gasAmount.toString()),
            payload,
          },
        ],
      };

      const result = await sendRawTransaction(transaction, wallet.wallet_address);
      if (result) {
        toast.success("Retry transfer sent! NFTs should arrive shortly.", {
          description: "The contract will re-attempt delivery of the failed NFTs.",
          duration: 6000,
        });
        syncWalletAssets(wallets);
      }
    } catch (err) {
      if (!isUserCancellation(err)) {
        console.error("Retry transfer error:", err);
        toast.error(friendlyError(err, "Failed to retry transfer"));
      }
    } finally {
      setIsCancelling(false);
      setNavigationLock(false);
    }
  };

  // ── Deposit NFTs (retry for initializing offers) ──────
  // Flow: Transfer NFTs to escrow → v2 ownership_assigned callback tracks deposits
  const handleDepositNfts = async (offer: EscrowOffer) => {
    if (isLegacyOffer(offer)) {
      toast.error("This trade uses an older contract version. NFT deposits are disabled for legacy trades.", { duration: 10000 });
      return;
    }

    if (offer.offer_address.startsWith("pending:")) {
      toast.error("Contract not yet deployed. Please wait and try again.");
      return;
    }

    setIsCreating(true);
    setCreationStep("Checking remaining NFTs...");
    setNavigationLock(true);

    try {
      const wallet = linkedWallets.find((w) => w.wallet_address === offer.creator_wallet_address);
      if (!wallet || !isWalletConnectedToTonConnect(wallet.wallet_address)) {
        toast.error("Connect the creator wallet via TON Connect first");
        connectWallet();
        return;
      }

      // ── Auto-heal BOC-hex address ─────────────────────────
      // If the stored offer_address is a raw BOC cell (b5ee...) instead of a proper
      // TON address, re-derive it from the factory using the stored salt and repair the DB.
      let resolvedOfferAddress = offer.offer_address;
      if (
        offer.offer_address.startsWith("b5ee") ||
        offer.offer_address.startsWith("B5EE")
      ) {
        if (!offer.factory_nonce) {
          toast.error("Cannot repair offer address: factory nonce missing. Please contact support.");
          return;
        }
        setCreationStep("Resolving contract address...");
        try {
          const repairedAddress = await getEscrowAddress(
            offer.creator_wallet_address,
            offer.factory_nonce,
          );
          resolvedOfferAddress = repairedAddress;
          // Persist the repaired address via the edge function (admin bypass)
          const { data: repairData } = await supabase.functions.invoke("escrow-api", {
            body: { action: "repair_offer_address", offer_id: offer.id, new_address: repairedAddress },
          });
          if (repairData?.offer) {
            await fetchOffers();
            toast.success("Trade address resolved. Proceeding with deposit...");
          }
        } catch (repairErr) {
          console.error("[escrow] Failed to repair offer address:", repairErr);
          toast.error("Could not resolve the escrow contract address. Please try again later.");
          return;
        }
      }

      // ── Pre-flight: verify the escrow contract is properly deployed ──────
      // Only block on DEFINITIVE failures (exit_code 9/11 = confirmed malformed storage).
      // If the contract is merely "not yet deployed" or the network is unreachable,
      // proceed optimistically — the contract may just be pending confirmation.
      // ── Wait for the escrow contract to become active on-chain ──────
      // The factory deploys the contract asynchronously. We must wait for it
      // to reach "active" status before sending NFT deposit transfers,
      // otherwise they bounce with cskip_no_state.
      // For offers already in "active" status, the contract is already deployed —
      // skip the health check and proceed directly to deposit.
      console.log("[deposit] health check for:", resolvedOfferAddress,
        "normalized:", toTonApiAccount(resolvedOfferAddress),
        "offer status:", offer.status);

      if (offer.status !== "active") {
        setCreationStep("Waiting for contract to deploy on-chain...");
        let contractHealth = await checkEscrowContractHealth(resolvedOfferAddress);

        if (!contractHealth.ok && contractHealth.definitive) {
          console.error("[escrow] Contract health check: definitive failure:", contractHealth.reason);
          toast.error("Escrow contract is permanently broken", {
            description: contractHealth.reason +
              " Please cancel this offer and create a new one.",
            duration: 12000,
          });
          // Status can't be "active" here (guarded above), but downgrade if somehow reached
          await updateStatus(offer.id, "initializing");
          return;
        }

        // Poll up to 60 seconds for the contract to become active
        if (!contractHealth.ok && !contractHealth.definitive) {
          let attempts = 0;
          const maxAttempts = 12; // 12 × 5s = 60s
          while (attempts < maxAttempts && !contractHealth.ok) {
            attempts++;
            setCreationStep(`Waiting for contract to deploy on-chain (${attempts * 5}s)...`);
            await new Promise((resolve) => setTimeout(resolve, 5000));
            contractHealth = await checkEscrowContractHealth(resolvedOfferAddress);
            if (contractHealth.ok) break;
            if (contractHealth.definitive) {
              toast.error("Escrow contract is permanently broken", {
                description: contractHealth.reason + " Please cancel this offer and create a new one.",
                duration: 12000,
              });
              return;
            }
          }

          if (!contractHealth.ok) {
            toast.error("Contract not yet deployed on-chain", {
              description: "The factory transaction may not have been confirmed. Please wait a minute and try 'Deposit NFTs' again.",
              duration: 10000,
            });
            return;
          }
        }

        // Wait for contract state to propagate to all TON nodes
        setCreationStep("Confirming contract is ready across the network...");
        await new Promise((resolve) => setTimeout(resolve, 5000));
      } else {
        console.log("[deposit] Offer already active, skipping health check");
      }

      // Re-sync wallet assets to get current ownership
      await syncWalletAssets(wallets);

      // Only deposit NFTs that are still in the creator's wallet
      const ownedNfts = getWalletNfts(wallet.id);
      const ownedAddresses = new Set(ownedNfts.map((n) => n.address.toLowerCase()));
      const remainingAddresses = offer.nft_addresses.filter((addr) =>
        ownedAddresses.has(addr.toLowerCase())
      );

      if (remainingAddresses.length === 0) {
        setCreationStep("Finalizing...");
        toast.success("All NFTs are already deposited! Activating trade.");
        await updateStatus(offer.id, "active");
        syncWalletAssets(wallets);
        return;
      }

      // Step 1: Verify NFT ownership off-chain via TonAPI before registering.
      // Standard TEP-62 NFT contracts do NOT support get_owner as an internal message,
      // so ownership must be verified off-chain before any on-chain interaction.
      setCreationStep("Verifying NFT ownership...");
      const tonApiBase = "https://testnet.tonapi.io/v2";
      const { fetchTonApi } = await import("@/lib/ton/tonApiClient");

      const verifiedAddresses: string[] = [];
      for (const addr of remainingAddresses) {
        try {
          const res = await fetchTonApi(`${tonApiBase}/nfts/${encodeURIComponent(addr)}`);
          if (res.ok) {
            const data = await res.json();
            const ownerRaw: string | undefined = data?.owner?.address;
            if (ownerRaw) {
              // TonAPI returns raw addresses (0:hex). Compare raw to raw.
              const { Address } = await import("@ton/core");
              const ownerRawNorm = ownerRaw.replace(/^0:/, "").toLowerCase();
              const walletRaw = Address.parse(wallet.wallet_address).toRawString().replace(/^0:/, "").toLowerCase();
              if (ownerRawNorm === walletRaw) {
                verifiedAddresses.push(addr);
              } else {
                console.warn(`[escrow] NFT ${addr} owner mismatch: expected ${walletRaw}, got ${ownerRawNorm}`);
                toast.warning(`One NFT is no longer in your wallet and will be skipped.`, { duration: 5000 });
              }
            } else {
              // If we can't determine owner, proceed optimistically
              verifiedAddresses.push(addr);
            }
          } else {
            // TonAPI unreachable — proceed optimistically
            verifiedAddresses.push(addr);
          }
        } catch {
          // Network error — proceed optimistically
          verifiedAddresses.push(addr);
        }
      }

      if (verifiedAddresses.length === 0) {
        toast.error("None of the NFTs are in your wallet.", {
          description: "The NFTs may have already been transferred or are not owned by the connected wallet.",
          duration: 8000,
        });
        return;
      }

      // Step 2: Transfer NFTs to escrow contract.
      // v2 contracts track deposits via ownership_assigned callback automatically.
      // v1 RegisterNFT is deprecated and skipped.
      setCreationStep("Confirm NFT deposit in your wallet");

      const TRANSFER_BATCH_SIZE = 4; // 4 NFT transfers per TonConnect tx (no register msg)
      const totalBatches = Math.ceil(verifiedAddresses.length / TRANSFER_BATCH_SIZE);
      let allSuccess = true;
      let totalSuccessCount = 0;
      const successAddrs: string[] = [];

      for (let batchIdx = 0; batchIdx < totalBatches; batchIdx++) {
        const batchAddrs = verifiedAddresses.slice(
          batchIdx * TRANSFER_BATCH_SIZE,
          (batchIdx + 1) * TRANSFER_BATCH_SIZE
        );

        // Send NFT transfers — escrow v2 tracks deposits via ownership_assigned
        const combinedMessages = batchAddrs.map((addr) => ({
          address: toTonConnectContractAddress(addr),
          amount: tonToNano("0.12"),
          payload: buildNftTransferPayloadBase64({
            newOwnerAddress: resolvedOfferAddress,
            responseAddress: wallet.wallet_address,
            forwardAmountTon: "0.03",
          }),
        }));

        if (batchIdx > 0) {
          await new Promise((r) => setTimeout(r, 3000));
          toast.info(`Approve transaction ${batchIdx + 1} of ${totalBatches} in your wallet.`);
        }

        try {
          const combinedTx = {
            validUntil: Math.floor(Date.now() / 1000) + 300,
            messages: combinedMessages,
          };
          console.log("[escrow-deposit] TonConnect tx:", JSON.stringify({
            messages: combinedMessages.map(m => ({
              address: m.address,
              amount: m.amount,
              payloadPrefix: m.payload?.slice(0, 40),
            })),
          }));
          const result = await sendRawTransaction(combinedTx, wallet.wallet_address);
          if (!result) {
            allSuccess = false;
            break;
          }
          totalSuccessCount += batchAddrs.length;
          successAddrs.push(...batchAddrs);
        } catch (batchErr) {
          if (isUserCancellation(batchErr)) throw batchErr;
          console.error(`[escrow] Deposit batch ${batchIdx + 1} failed:`, batchErr);
          allSuccess = false;
          break;
        }
      }

      if (totalSuccessCount > 0) {
        removeNftsOptimistically(successAddrs);
      }

      if (allSuccess && totalSuccessCount === verifiedAddresses.length) {
        setCreationStep("Finalizing...");
        toast.success("NFTs deposited! Offer will activate once confirmed on-chain (~30s).");
      } else if (totalSuccessCount > 0) {
        toast.warning(`Deposited ${totalSuccessCount}/${verifiedAddresses.length} NFTs. Some failed — click Deposit NFTs again to retry.`);
      } else {
        toast.error("NFT deposit was not sent. Please try again.");
      }

      syncWalletAssets(wallets);
    } catch (err) {
      if (!isUserCancellation(err)) {
        console.error("NFT deposit error:", err);
        toast.error(friendlyError(err, "Failed to deposit NFTs"));
      }
    } finally {
      setIsCreating(false);
      setCreationStep(null);
      setNavigationLock(false);
    }
  };

// ── Create Offer Flow ─────────────────────────────────
  // Single authoritative payload path — no dual-payload retry.
  // Factory address, deploy amount, and payload are all logged before send.

const handleCreateOffer = async (params: {
  walletId: string;
  walletAddress: string;
  selectedNfts: NFTData[];
  askingPrice: number;
  receiverEscrowKey: string | null;
  expirationMinutes: number;
}) => {
  setIsCreating(true);
  setCreationStep("Preparing trade...");
  setNavigationLock(true);

  try {
    // Guard: factory address must be set
    if (!FACTORY_ADDRESS) {
      toast.error("Factory address not configured. Set VITE_FACTORY_ADDRESS.");
      return;
    }
    console.log("[create-offer] factory:", FACTORY_ADDRESS);

    if (!isWalletConnectedToTonConnect(params.walletAddress)) {
      pendingOfferParamsRef.current = params;
      reconnectingForCreateRef.current = true;
      setCreateDialogOpen(false);
      toast.info("Please connect your wallet first");
      connectWallet();
      setIsCreating(false);
      setCreationStep(null);
      setNavigationLock(false);
      return;
    }

    const offerCode = `NF${Date.now().toString(36).toUpperCase()}${Math.random()
      .toString(36)
      .slice(2, 6)
      .toUpperCase()}`;

    const expirationTimestamp =
      Math.floor(Date.now() / 1000) + params.expirationMinutes * 60;

    const priceNano = BigInt(Math.round(params.askingPrice * 1e9));

    setCreationStep("Requesting deploy signature...");
    const salt = generateSalt();

    const { data: signData, error: signError } = await supabase.functions.invoke(
      "escrow-sign",
      {
        body: {
          action: "sign_deploy",
          seller_address: params.walletAddress,
          salt,
          price_nano: priceNano.toString(),
          expiration: expirationTimestamp,
        },
      }
    );

    const signErrorMsg = signData?.error ?? (signError ? signError.message : null);

    if (signErrorMsg) {
      const isFactoryError = signErrorMsg.includes("get_escrow_address") || signErrorMsg.includes("FACTORY_ADDRESS");
      toast.error(isFactoryError ? "Factory address invalid or contract not active" : signErrorMsg, {
        description: isFactoryError ? "The factory contract may not be deployed. Check FACTORY_ADDRESS configuration." : undefined,
        duration: isFactoryError ? 10000 : 5000,
      });
      return;
    }

    if (!signData?.signature || !signData?.message_body_boc) {
      toast.error("Failed to get deploy signature");
      return;
    }

    const deployTon = import.meta.env.VITE_FACTORY_DEPLOY_TON || "1";
    console.log("[create-offer] deploy amount:", deployTon, "TON");
    console.log("[create-offer] escrow_address:", signData.escrow_address ?? "pending");
    console.log("[create-offer] payload length:", signData.message_body_boc.length);

    setCreationStep(`Confirm contract creation in your wallet (${deployTon} TON)`);

    const payload: string = signData.message_body_boc;

    const factoryTx = {
      validUntil: Math.floor(Date.now() / 1000) + 300,
      messages: [
        {
          address: toTonConnectContractAddress(FACTORY_ADDRESS),
          amount: tonToNano(deployTon),
          payload,
        },
      ],
    };

    const factoryResult = await sendRawTransaction(factoryTx, params.walletAddress);

    if (!factoryResult) {
      toast.error("Transaction was not sent or failed in wallet. Please try again.");
      return;
    }


      setCreationStep("Deriving escrow address...");

      // Use address from sign_deploy if available, otherwise poll
      let offerAddress: string | null = signData.escrow_address || null;

      if (!offerAddress) {
        // Poll for up to 60s (12 attempts × 5s) until the backend can compute the address
        for (let attempt = 1; attempt <= 12; attempt++) {
          setCreationStep(`Deriving escrow address (attempt ${attempt}/12)...`);
          await new Promise((r) => setTimeout(r, 5000));
          try {
            offerAddress = await getEscrowAddress(params.walletAddress, salt);
            if (offerAddress) break;
          } catch (e) {
            console.warn(`[escrow] Address derivation attempt ${attempt} failed:`, e);
          }
        }
      }

      if (!offerAddress) {
        toast.error("Could not derive escrow address after 60s. The offer was not saved. Please try again.");
        return;
      }


      setCreationStep("Saving offer...");

      const offer = await createOffer({
        offer_address: offerAddress,
        offer_code: offerCode,
        creator_wallet_address: params.walletAddress,
        receiver_escrow_key: params.receiverEscrowKey || undefined,
        nft_addresses: params.selectedNfts.map((n) => n.address),
        nft_names: params.selectedNfts.map((n) => n.name),
        nft_images: params.selectedNfts.map((n) => n.image || ""),
        asking_price_ton: params.askingPrice,
        expiration_timestamp: expirationTimestamp,
        factory_nonce: salt,
      });

      {
        // Verify contract health before depositing NFTs.
        // Only block on DEFINITIVE failures (exit_code 9/11 = malformed storage).
        // "Not yet deployed" is expected immediately after factory tx — proceed optimistically.
        setCreationStep("Verifying contract deployment...");
        const health = await checkEscrowContractHealth(offerAddress);
        if (!health.ok && health.definitive) {
          // Permanent contract corruption — cannot proceed
          console.error("[escrow] New contract health check: definitive failure:", health.reason);
          toast.error("Contract deployment failed", {
            description: "The escrow contract has invalid storage and cannot be used. " +
              "Please cancel this offer and create a new one.",
            duration: 12000,
          });
          return;
        }
        if (!health.ok && !health.definitive) {
          // Soft failure (not yet confirmed) — poll every 5s for up to 60s
          console.warn("[escrow] Contract not yet confirmed, starting polling...");
          let pollHealth = health;
          for (let attempt = 1; attempt <= 12; attempt++) {
            setCreationStep(`Waiting for contract to deploy on-chain (${attempt * 5}s)...`);
            await new Promise((r) => setTimeout(r, 5000));
            pollHealth = await checkEscrowContractHealth(offerAddress);
            if (pollHealth.ok) break;
            if (pollHealth.definitive) {
              console.error("[escrow] Polling revealed definitive failure:", pollHealth.reason);
              toast.error("Contract deployment failed", {
                description: "The escrow contract has invalid storage and cannot be used.",
                duration: 12000,
              });
              return;
            }
          }
          if (!pollHealth.ok) {
            console.error("[escrow] Contract not confirmed after 60s of polling");
            toast.error("Contract not yet deployed", {
              description: "The escrow contract could not be confirmed on-chain after 60 seconds. " +
                "Click 'Deposit NFTs' on your offer to retry later.",
              duration: 10000,
            });
            syncWalletAssets(wallets);
            return;
          }
        }

        // Wait for contract state to propagate to all TON nodes (including wallet simulation backends)
        // Without this delay, Tonkeeper's simulation may fail with "Call contract - failed"
        // because its node hasn't received the newly deployed contract yet.
        setCreationStep("Confirming contract is ready across the network...");
        await new Promise((resolve) => setTimeout(resolve, 5000));

        // Transfer NFTs to escrow. v2 tracks deposits via ownership_assigned callback.
        setCreationStep("Confirm NFT deposit in your wallet");

        const TRANSFER_BATCH_SIZE = 4;
        const totalBatches = Math.ceil(params.selectedNfts.length / TRANSFER_BATCH_SIZE);
        let allSuccess = true;
        let totalSuccessCount = 0;
        const successAddrs: string[] = [];

        try {
          for (let batchIdx = 0; batchIdx < totalBatches; batchIdx++) {
            const batchNfts = params.selectedNfts.slice(
              batchIdx * TRANSFER_BATCH_SIZE,
              (batchIdx + 1) * TRANSFER_BATCH_SIZE
            );

            // NFT transfers only — escrow v2 tracks via ownership_assigned
            const combinedMessages = batchNfts.map((nft) => ({
              address: toTonConnectContractAddress(nft.address),
              amount: tonToNano("0.12"),
              payload: buildNftTransferPayloadBase64({
                newOwnerAddress: offerAddress,
                responseAddress: params.walletAddress,
                forwardAmountTon: "0.03",
              }),
            }));

            if (batchIdx > 0) {
              await new Promise((r) => setTimeout(r, 3000));
              toast.info(`Approve transaction ${batchIdx + 1} of ${totalBatches} in your wallet.`);
            }

            const combinedTx = {
              validUntil: Math.floor(Date.now() / 1000) + 300,
              messages: combinedMessages,
            };
            console.log("[escrow-deposit] TonConnect tx (create):", JSON.stringify({
              messages: combinedMessages.map(m => ({
                address: m.address,
                amount: m.amount,
                payloadPrefix: m.payload?.slice(0, 40),
              })),
            }));
            const result = await sendRawTransaction(combinedTx, params.walletAddress);
            if (!result) {
              allSuccess = false;
              break;
            }
            totalSuccessCount += batchNfts.length;
            successAddrs.push(...batchNfts.map((n) => n.address));
          }

          if (totalSuccessCount > 0) {
            removeNftsOptimistically(successAddrs);
          }

          if (allSuccess && totalSuccessCount === params.selectedNfts.length) {
            setCreationStep("Finalizing...");
            toast.success("NFTs deposited! Trade will activate once confirmed on-chain (~30s).");
            setCreateDialogOpen(false);
          } else if (totalSuccessCount > 0) {
            toast.warning(`Deposited ${totalSuccessCount}/${params.selectedNfts.length} NFTs. Some failed.`);
            setCreateDialogOpen(false);
          } else {
            toast.warning("Trade created but NFT deposit skipped. You can deposit later.");
            setCreateDialogOpen(false);
          }
        } catch (combinedErr) {
          if (!isUserCancellation(combinedErr)) {
            console.error("NFT registration+deposit failed:", combinedErr);
            toast.warning("Trade created but NFT deposit failed. You can deposit later.");
            setCreateDialogOpen(false);
          }
        }
      }

      syncWalletAssets(wallets);
    } catch (err) {
      console.error("Create offer error:", err);
      toast.error(friendlyError(err, "Failed to create trade"));
      throw err;
    } finally {
      setIsCreating(false);
      setCreationStep(null);
      setNavigationLock(false);
    }
  };

  // ── Accept Offer Flow ─────────────────────────────────
  const handleAcceptOffer = async (offer: EscrowOffer, walletAddress: string) => {
    setIsAccepting(true);
    setNavigationLock(true);

    try {
      if (isLegacyOffer(offer)) {
        toast.error("This trade uses an older contract version. Accepting is disabled for legacy trades.", { duration: 10000 });
        return;
      }

      if (!walletAddress) {
        toast.error("Please select a wallet to pay with");
        return;
      }

      if (!isWalletConnectedToTonConnect(walletAddress)) {
        toast.error("Please connect your wallet with TON Connect first");
        connectWallet();
        return;
      }

      // ── Authoritative freshness check ──────────────────
      // Fetch the latest offer state from DB to prevent accepting an offer
      // that is still initializing (NFTs not yet deposited on-chain).
      // This prevents false "completed" DB records when the contract rejects the payment.
      const freshOffer = await getOffer(offer.id);
      if (!freshOffer) {
        toast.error("Trade not found. It may have been cancelled.");
        return;
      }
      if (freshOffer.status === "initializing") {
        toast.error("NFTs not yet deposited on escrow contract.", {
          description: "The creator must deposit their NFTs before you can accept. Please try again later.",
          duration: 6000,
        });
        await fetchOffers();
        return;
      }
      if (freshOffer.status !== "active") {
        toast.error(`This trade is no longer available (status: ${freshOffer.status}).`);
        await fetchOffers();
        return;
      }

      // Get backend signature before opening wallet
      const { data: signData, error: signError } = await supabase.functions.invoke("escrow-sign", {
        body: { offer_id: offer.id },
      });

      // escrow-sign always returns HTTP 200 with { error } or { signature, nonce }
      // so signError only fires for actual network failures.
      const signErrorMsg: string | null =
        signData?.error ??
        (signError ? signError.message ?? "Failed to get settlement signature" : null);

      if (signErrorMsg || !signData?.signature) {
        toast.error(signErrorMsg || "Failed to get settlement signature", { duration: 10000 });
        return;
      }

      // NOTE: openWalletApp is called inside sendRawTransaction — no need to call it here.

      const sigBytes = Buffer.from(signData.signature, "hex");
      const acceptPayload = buildAcceptPayload({
        signature: sigBytes,
        tier: signData.tier ?? 0,
      });
      // Gas: price + 0.2 TON reserve (GAS_RESERVE in contract)
      const GAS_RESERVE = 0.2;
      const totalAmount = offer.asking_price_ton + GAS_RESERVE;

      console.log("[accept-offer] escrow:", offer.offer_address);
      console.log("[accept-offer] price:", offer.asking_price_ton, "TON, reserve:", GAS_RESERVE, "TON, total:", totalAmount, "TON");
      console.log("[accept-offer] total nano:", tonToNano(totalAmount.toString()));

      const transaction = {
        validUntil: Math.floor(Date.now() / 1000) + 300,
        messages: [
          {
            address: toTonConnectContractAddress(offer.offer_address),
            amount: tonToNano(totalAmount.toString()),
            payload: acceptPayload,
          },
        ],
      };

      const result = await sendRawTransaction(transaction, walletAddress);

      if (result) {
        // Mark offer as "active" with buyer info — NOT "completed" yet.
        // True completion is determined by on-chain polling: when the contract
        // reaches STATE_COMPLETED (3) the poller will flip the DB status.
        // Marking "completed" here immediately was the root cause of the
        // "buyer paid but never received NFT" bug — the contract may bounce
        // the payment if it's uninit/malformed, but we'd have already told
        // the DB it completed.
        toast.success("Payment sent! Waiting for on-chain confirmation...", {
          description: "Your NFTs will arrive once the blockchain confirms the transaction.",
          duration: 8000,
        });
        const txHash = bocToHash(result.boc);
        await updateStatus(
          offer.id,
          "active",   // stays "active" — on-chain poller will flip to "completed"
          walletAddress,
          txHash
        );
        setAcceptOffer(null);
        syncWalletAssets(wallets);
      }
    } catch (err) {
      if (!isUserCancellation(err)) {
        console.error("Accept offer error:", err);
        toast.error(friendlyError(err, "Failed to accept trade"));
      }
    } finally {
      setIsAccepting(false);
      setNavigationLock(false);
    }
  };

  return (
    <div className="min-h-screen overflow-x-hidden">
      <Header />

      <main className="container px-4 sm:px-6 lg:px-8 py-6 sm:py-8 overflow-hidden">
        {/* Page Header */}
        <div className="flex items-start sm:items-center justify-between gap-3 mb-6">
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-display font-bold flex items-center gap-2">
              <Shield className="h-5 w-5 sm:h-6 sm:w-6 text-primary flex-shrink-0" />
              Escrow
            </h1>
            <p className="text-xs sm:text-sm text-muted-foreground mt-1">
              Non-custodial private NFT trading
            </p>
            {escrowKey && (
              <div className="mt-2 flex items-center gap-1.5">
                <EscrowKeyBadge escrowKey={escrowKey} variant="compact" />
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="inline-flex items-center justify-center p-1 rounded-full cursor-pointer text-muted-foreground hover:text-foreground transition-colors">
                      <HelpCircle className="h-3.5 w-3.5" />
                    </span>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="max-w-[220px]">
                    <p className="text-xs">Your unique Escrow Key. Share it with others so they can send you private escrow trades directly.</p>
                  </TooltipContent>
                </Tooltip>
              </div>
            )}
          </div>
          <Button
            className="glow-effect relative z-10 flex-shrink-0"
            size="sm"
            disabled={linkedWallets.length === 0}
            onClick={() => setCreateDialogOpen(true)}
          >
            <Plus className="h-4 w-4 sm:mr-2" />
            <span className="hidden sm:inline">New Trade</span>
          </Button>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-3 gap-2 mb-6">
          {[
            { label: "Active Trades", value: stats.active, icon: Clock },
            { label: "Completed", value: stats.completed, icon: CheckCircle2 },
            { label: "Volume", value: `${stats.totalVolume.toFixed(2)} TON`, icon: Coins },
          ].map((stat, i) => (
            <motion.div
              key={stat.label}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.05 }}
              className="glass-card-hover px-3 py-2 rounded-lg"
            >
              <div className="flex items-center gap-2">
                <div className="w-5 h-5 rounded bg-primary/10 flex items-center justify-center shrink-0">
                  <stat.icon className="h-2.5 w-2.5 text-primary" />
                </div>
                <div className="min-w-0">
                  <span className="text-[10px] text-muted-foreground block">{stat.label}</span>
                  <span className="text-sm font-semibold">{stat.value}</span>
                </div>
              </div>
            </motion.div>
          ))}
        </div>

        {/* Offers Table */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-4">
          {/* Sliding pill tab selector */}
          <div className="relative flex items-center gap-0.5 sm:gap-1 rounded-lg bg-muted/50 p-1 overflow-x-auto">
            {[
              { value: "all", label: "All" },
              { value: "created", label: "Created" },
              { value: "received", label: "Received" },
              { value: "active", label: "Active" },
            ].map((t) => (
              <button
                key={t.value}
                onClick={() => setTab(t.value)}
                className="relative z-10 px-2 sm:px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap"
              >
                {tab === t.value && (
                  <motion.div
                    layoutId="escrow-tab-pill"
                    className="absolute inset-0 rounded-md bg-background shadow-sm border border-border/50"
                    transition={{ type: "spring", bounce: 0.15, duration: 0.4 }}
                  />
                )}
                <span className={`relative z-10 ${tab === t.value ? "text-foreground" : "text-muted-foreground hover:text-foreground"}`}>
                  {t.label}
                </span>
              </button>
            ))}
          </div>

          {/* Inline search */}
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <div className="relative flex-1 sm:flex-none">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                placeholder="Search by code..."
                value={searchCode}
                onChange={(e) => setSearchCode(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleSearchCode()}
                className="pl-8 h-8 text-xs w-full sm:w-[180px]"
              />
            </div>
            <Button
              size="sm"
              variant="outline"
              className="h-8 text-xs flex-shrink-0"
              disabled={!searchCode.trim() || searchLoading}
              onClick={handleSearchCode}
            >
              {searchLoading ? "…" : "Find"}
            </Button>
          </div>
        </div>

        {isLoading ? (
          <div className="space-y-2">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="glass-card rounded-lg p-3 flex gap-4">
                <SkeletonLoader className="h-4 w-20" />
                <SkeletonLoader className="h-4 w-32" />
                <SkeletonLoader className="h-4 w-16" />
              </div>
            ))}
          </div>
        ) : filteredOffers.length === 0 ? (
          <Card className="glass-card">
            <CardContent className="flex flex-col items-center justify-center py-12 text-center">
              <Shield className="h-12 w-12 text-muted-foreground/30 mb-4" />
              <h3 className="text-lg font-semibold mb-1">No trades yet</h3>
              <p className="text-sm text-muted-foreground mb-4">
                Create your first private NFT trade with on-chain escrow protection.
              </p>
              <Button
                variant="outline"
                className="relative z-10"
                disabled={linkedWallets.length === 0}
                onClick={() => setCreateDialogOpen(true)}
              >
                <Plus className="h-4 w-4 mr-2" />
                Create Trade
              </Button>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-3">
            <div className="glass-card rounded-xl overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-[10px] w-[100px]">Code</TableHead>
                    <TableHead className="text-[10px]">NFTs</TableHead>
                    <TableHead className="text-[10px] cursor-pointer select-none" onClick={() => handleSort("from")}>
                      <span className="inline-flex items-center">From <SortIcon field="from" /></span>
                    </TableHead>
                    <TableHead className="text-[10px] cursor-pointer select-none" onClick={() => handleSort("to")}>
                      <span className="inline-flex items-center">To <SortIcon field="to" /></span>
                    </TableHead>
                    <TableHead className="text-[10px] cursor-pointer select-none" onClick={() => handleSort("price")}>
                      <span className="inline-flex items-center">Price <SortIcon field="price" /></span>
                    </TableHead>
                    <TableHead className="text-[10px] cursor-pointer select-none" onClick={() => handleSort("created")}>
                      <span className="inline-flex items-center">Created <SortIcon field="created" /></span>
                    </TableHead>
                    <TableHead className="text-[10px] cursor-pointer select-none" onClick={() => handleSort("expires")}>
                      <span className="inline-flex items-center">Expires <SortIcon field="expires" /></span>
                    </TableHead>
                    <TableHead className="text-[10px] cursor-pointer select-none" onClick={() => handleSort("status")}>
                      <span className="inline-flex items-center">Status <SortIcon field="status" /></span>
                    </TableHead>
                    <TableHead className="text-[10px]">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paginatedOffers.map((offer) => (
                    <OfferRow
                      key={offer.id}
                      offer={offer}
                      userId={user?.id}
                      escrowKeyMap={escrowKeyMap}
                      onAccept={setAcceptOffer}
                      onCancel={handleCancelOffer}
                      onShare={handleShareOffer}
                      onReject={handleRejectOffer}
                      onExpire={handleExpireOffer}
                      onRetry={handleRetryTransfer}
                      onDeposit={handleDepositNfts}
                      isBusy={isCreating || isCancelling || isAccepting || isRejecting}
                    />
                  ))}
                </TableBody>
              </Table>
            </div>

            {/* Pagination */}
            {totalPages > 1 && (
              <Pagination>
                <PaginationContent>
                  <PaginationItem>
                    <PaginationPrevious
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      className={currentPage === 1 ? "pointer-events-none opacity-50" : "cursor-pointer"}
                    />
                  </PaginationItem>
                  {Array.from({ length: totalPages }, (_, i) => i + 1).map((page) => (
                    <PaginationItem key={page}>
                      <PaginationLink
                        isActive={page === currentPage}
                        onClick={() => setCurrentPage(page)}
                        className="cursor-pointer"
                      >
                        {page}
                      </PaginationLink>
                    </PaginationItem>
                  ))}
                  <PaginationItem>
                    <PaginationNext
                      onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                      className={currentPage === totalPages ? "pointer-events-none opacity-50" : "cursor-pointer"}
                    />
                  </PaginationItem>
                </PaginationContent>
              </Pagination>
            )}
          </div>
        )}

        {/* How It Works */}
        <Card className="glass-card mt-8">
          <CardHeader>
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <Shield className="h-4 w-4 text-primary" />
              How Escrow Works
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              {[
                { step: "1", title: "Create Trade", desc: "Select NFTs, set price & optional receiver" },
                { step: "2", title: "Deposit NFTs", desc: "Transfer NFTs to the escrow smart contract" },
                { step: "3", title: "Buyer Pays", desc: "Buyer sends exact payment to contract" },
                { step: "4", title: "Settlement", desc: "NFTs sent to buyer, payment to you (1% fee)" },
              ].map((item, i) => (
                <div key={i} className="flex items-start gap-3">
                  <div className="w-6 h-6 rounded-full bg-primary/20 flex items-center justify-center shrink-0">
                    <span className="text-[10px] font-bold text-primary">{item.step}</span>
                  </div>
                  <div>
                    <p className="text-xs font-medium">{item.title}</p>
                    <p className="text-[10px] text-muted-foreground">{item.desc}</p>
                  </div>
                  {i < 3 && (
                    <ArrowRight className="h-3 w-3 text-muted-foreground/30 hidden md:block mt-1.5 ml-auto" />
                  )}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </main>

      {/* Create Offer Dialog */}
      <CreateOfferDialog
        open={createDialogOpen}
        onOpenChange={(open) => {
          setCreateDialogOpen(open);
          if (!open) pendingOfferParamsRef.current = null;
        }}
        linkedWallets={linkedWallets}
        getNftsForWallet={getNftsForWallet}
        isLoadingNfts={isLoadingAssets}
        onSubmit={handleCreateOffer}
        isSubmitting={isCreating}
        creationStep={creationStep}
        isPro={subscriptionTier === "pro"}
        getFloorPrice={getFloorPrice}
        pendingParams={pendingOfferParamsRef.current}
      />

      {/* Accept Offer Dialog */}
      <AcceptOfferDialog
        open={!!acceptOffer}
        onOpenChange={(open) => !open && setAcceptOffer(null)}
        offer={acceptOffer}
        onAccept={handleAcceptOffer}
        onReject={handleRejectOffer}
        isAccepting={isAccepting}
        isRejecting={isRejecting}
        linkedWallets={linkedWallets}
        isReceiver={!!acceptOffer && acceptOffer.receiver_user_id === user?.id}
        escrowKeyMap={escrowKeyMap}
        currentUserId={user?.id}
      />

      {/* Cancel Offer Confirmation Dialog */}
      <CancelOfferDialog
        open={!!cancelConfirmOffer}
        onOpenChange={(open) => !open && setCancelConfirmOffer(null)}
        onConfirm={executeCancelOffer}
        isUndeployed={
          !!cancelConfirmOffer &&
          cancelConfirmOffer.offer_address.startsWith("pending:")
        }
        hasDepositedNfts={
          !!cancelConfirmOffer &&
          cancelConfirmOffer.status === "active" &&
          !cancelConfirmOffer.offer_address.startsWith("pending:")
        }
      />
    </div>
  );
}

// ── Separated OfferRow component (no hooks-in-loop issue) ──
function OfferRow({
  offer,
  userId,
  escrowKeyMap,
  onAccept,
  onCancel,
  onShare,
  onReject,
  onExpire,
  onRetry,
  onDeposit,
  isBusy,
}: {
  offer: EscrowOffer;
  userId: string | undefined;
  escrowKeyMap: Record<string, string>;
  onAccept: (offer: EscrowOffer) => void;
  onCancel: (offer: EscrowOffer) => void;
  onShare: (offer: EscrowOffer) => void;
  onReject: (offer: EscrowOffer) => Promise<void>;
  onExpire: (offer: EscrowOffer) => Promise<void>;
  onRetry: (offer: EscrowOffer) => Promise<void>;
  onDeposit: (offer: EscrowOffer) => Promise<void>;
  isBusy: boolean;
}) {
  const isOwner = offer.user_id === userId;
  const isReceiver = offer.receiver_user_id === userId;
  const legacy = isLegacyOffer(offer);
  const statusCfg = STATUS_CONFIG[offer.status] || STATUS_CONFIG.initializing;
  const StatusIcon = statusCfg.icon;
  const isExpired = new Date(offer.expiration_timestamp) < new Date() && (offer.status === "active" || offer.status === "rejected");
  const minutesLeft = getMinutesLeft(offer.expiration_timestamp);

  const canAccept = !legacy && offer.status === "active" && !isExpired && !isOwner;
  const canReject = !legacy && isReceiver && !isOwner && offer.status === "active" && !isExpired && offer.receiver_user_id !== null;
  const canCancel = !legacy && isOwner && (offer.status === "active" || offer.status === "initializing");
  const canShare = isOwner && offer.status === "active";
  const canClaimExpired = !legacy && isOwner && (isExpired || offer.status === "expired" || offer.status === "rejected") && offer.status !== "claimed" && offer.status !== "cancelled" && !offer.offer_address.startsWith("pending:");
  // Retry: available for completed offers (buyer or creator) and expired/rejected/cancelled (creator only)
  const canRetry = !legacy && (offer.status === "completed" || offer.status === "expired" || offer.status === "rejected" || offer.status === "cancelled") && !offer.offer_address.startsWith("pending:") && (isOwner || (offer.status === "completed" && offer.buyer_wallet_address));
  // Deposit: available for initializing offers owned by the creator when contract is deployed
  const canDeposit = !legacy && isOwner && offer.status === "initializing" && !offer.offer_address.startsWith("pending:");

  const fromKey = offer.user_id === userId ? "You" : escrowKeyMap[offer.user_id];
  const toKey = offer.receiver_user_id
    ? (offer.receiver_user_id === userId ? "You" : escrowKeyMap[offer.receiver_user_id])
    : null;

  const [codeCopied, setCodeCopied] = useState(false);
  const copyOfferCode = (e: React.MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard.writeText(offer.offer_code);
    setCodeCopied(true);
    toast.success("Trade code copied!");
    setTimeout(() => setCodeCopied(false), 2000);
  };

  return (
    <TableRow>
      {/* Code */}
      <TableCell className="font-mono text-xs">
        {offer.status === "initializing" ? (
          <span className="text-muted-foreground italic text-[10px]">Pending…</span>
        ) : (
          <button
            onClick={copyOfferCode}
            className="flex items-center gap-1 hover:text-primary transition-colors"
          >
            {offer.offer_code.slice(0, 8)}…
            {codeCopied ? <Check className="h-3 w-3 text-primary" /> : <Copy className="h-3 w-3" />}
          </button>
        )}
      </TableCell>

      {/* NFTs - full name always visible */}
      <TableCell>
        <div className="flex items-center gap-2">
          <div className="flex -space-x-1.5 shrink-0">
            {offer.nft_images.slice(0, 2).map((img, i) => (
              <div key={i} className="w-7 h-7 rounded border border-background overflow-hidden bg-muted">
                {img ? (
                  <img src={img} alt="" className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <ImageIcon className="h-3 w-3 text-muted-foreground" />
                  </div>
                )}
              </div>
            ))}
          </div>
          <span className="text-xs text-muted-foreground whitespace-normal break-words">
            {offer.nft_names.length > 0
              ? offer.nft_names.map((name, i) => (
                  <span key={i}>
                    {i > 0 && ", "}
                    <a
                      href={`https://tonviewer.com/${offer.nft_addresses[i]}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:text-primary hover:underline transition-colors"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {name}
                    </a>
                  </span>
                ))
              : `${offer.nft_addresses.length} NFT${offer.nft_addresses.length > 1 ? "s" : ""}`}
          </span>
        </div>
      </TableCell>

      {/* From */}
      <TableCell className="text-xs font-mono">
        {fromKey ? (
          <span className="text-primary">{fromKey}</span>
        ) : (
          <span className="text-muted-foreground">{shortenFriendlyAddress(offer.creator_wallet_address)}</span>
        )}
      </TableCell>

      {/* To */}
      <TableCell className="text-xs font-mono">
        {offer.receiver_user_id ? (
          toKey ? (
            <span className="text-primary">{toKey}</span>
          ) : (
            <span className="text-muted-foreground">Private</span>
          )
        ) : (
          <span className="text-muted-foreground italic">Open</span>
        )}
      </TableCell>

      {/* Price */}
      <TableCell>
        <span className="text-xs font-semibold flex items-center gap-1">
          <Coins className="h-3 w-3 text-primary" />
          {offer.asking_price_ton}
        </span>
      </TableCell>

      {/* Created */}
      <TableCell className="text-xs text-muted-foreground">
        {new Date(offer.created_at).toLocaleDateString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
      </TableCell>

      {/* Expires */}
      <TableCell className="text-xs text-muted-foreground">
        {offer.status === "active" && !offer.offer_address.startsWith("pending:") && !isExpired ? (
          <span>{minutesLeft}m</span>
        ) : isExpired && offer.status === "active" && !offer.offer_address.startsWith("pending:") ? (
          <span className="text-destructive">Expired</span>
        ) : (
          <span>—</span>
        )}
      </TableCell>

      {/* Status */}
      <TableCell>
        <Badge variant="outline" className={`text-[10px] ${statusCfg.color}`}>
          <StatusIcon className="h-3 w-3 mr-1" />
          {isExpired && offer.status === "active" ? "Expired" : statusCfg.label}
        </Badge>
        {legacy && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Badge variant="outline" className="text-[10px] bg-destructive/15 text-destructive border-destructive/25 ml-1">
                Legacy
              </Badge>
            </TooltipTrigger>
            <TooltipContent>
              <p className="text-xs max-w-[200px]">This trade was created with a broken contract version. All actions are disabled.</p>
            </TooltipContent>
          </Tooltip>
        )}
      </TableCell>

      {/* Actions */}
      <TableCell>
        <div className="flex items-center gap-1">
          {canAccept && (
            <Button
              size="sm"
              className="text-[10px] h-7 px-2 glow-effect"
              onClick={() => onAccept(offer)}
              disabled={isBusy}
            >
              <ShoppingCart className="h-3 w-3 mr-1" />
              Accept
            </Button>
          )}
          {canReject && (
            <Button
              size="sm"
              variant="destructive"
              className="text-[10px] h-7 px-2"
              onClick={() => onReject(offer)}
              disabled={isBusy}
            >
              <XCircle className="h-3 w-3 mr-1" />
              Reject
            </Button>
          )}
          {canShare && (
            <Button
              size="sm"
              variant="outline"
              className="text-[10px] h-7 px-2"
              onClick={() => onShare(offer)}
            >
              <Share2 className="h-3 w-3" />
            </Button>
          )}
          {canCancel && (
            <Button
              size="sm"
              variant="ghost"
              className="text-[10px] h-7 px-2 text-destructive hover:text-destructive"
              onClick={() => onCancel(offer)}
              disabled={isBusy}
            >
              <Ban className="h-3 w-3" />
            </Button>
          )}
          {canClaimExpired && (
            <Button
              size="sm"
              variant="outline"
              className="text-[10px] h-7 px-2 text-primary border-primary/30"
              onClick={() => onExpire(offer)}
              disabled={isBusy}
            >
              <ArrowRight className="h-3 w-3 mr-1" />
              Claim NFTs
            </Button>
          )}
          {canDeposit && (
            <Button
              size="sm"
              variant="outline"
              className="text-[10px] h-7 px-2 text-primary border-primary/30"
              onClick={() => onDeposit(offer)}
              disabled={isBusy}
            >
              <ArrowRight className="h-3 w-3 mr-1" />
              Deposit NFTs
            </Button>
          )}
          {canRetry && (
            <Button
              size="sm"
              variant="ghost"
              className="text-[10px] h-7 px-2 text-muted-foreground hover:text-foreground rounded-full"
              onClick={() => onRetry(offer)}
              disabled={isBusy}
            >
              <ArrowRight className="h-3 w-3 mr-1" />
              Retry Transfer
            </Button>
          )}
          {offer.status === "completed" && offer.transaction_hash && (
            <a
              href={`https://tonviewer.com/transaction/${ensureHash(offer.transaction_hash)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1 text-[10px] text-primary hover:text-primary/80 transition-colors ml-1 p-1"
            >
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      </TableCell>
    </TableRow>
  );
}
