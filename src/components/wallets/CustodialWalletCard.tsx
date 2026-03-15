import React, { useState, useCallback, useMemo, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { CopyableAddress } from "@/components/ui/copyable-address";
import {
  Send,
  AlertCircle,
  Link,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  Image as ImageIcon,
  Package,
  Coins,
  Loader2,
  Sparkles,
  X,
  Clock,
  Trash2,
  ArrowLeft,
  ShieldCheck,
  Check,
  Lock,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { shortenFriendlyAddress, toFriendlyAddress } from "@/lib/ton/address";
import { calculateTonTransferFee, type SubscriptionTier } from "@/lib/ton/serviceFee";
import type { GoodiesWallet } from "@/hooks/useGoodiesWallets";
import type { GoodiesNftAsset, GoodiesOffchainAsset } from "@/hooks/useGoodiesAssets";

import type { QueueItem } from "@/hooks/useGoodiesActionQueue";
import type { WalletData } from "@/components/wallets/types";
import { UpgradeProDialog } from "@/components/subscription/UpgradeProDialog";
import { sortAssetsByCollection, getUniqueMarketplacesFromAssets, getUniqueCollectionsFromAssets } from "@/lib/nftSort";
import { NftCollectionFilters } from "@/components/wallets/NftCollectionFilters";

const BLINDBOX_FALLBACK_IMAGE = "https://firebasestorage.googleapis.com/v0/b/goodies-api-prod.firebasestorage.app/o/images%2Fblind-box%2FBlindbox_preview_img.png?alt=media&token=e07f905f-ebbe-4191-b4e2-ab268ab1f51e";

interface CustodialWalletCardProps {
  wallet: GoodiesWallet;
  formatUsdValue?: (tonAmount: number) => string | null;
  index?: number;
  dragHandle?: React.ReactNode;
  onConnectGoodies?: (telegramAccountId: string) => void | Promise<void>;
  onReconnectGoodies?: (telegramAccountId: string) => void;
  onRefresh?: () => void;
  // Expandable assets
  nftAssets?: GoodiesNftAsset[];
  offchainAssets?: GoodiesOffchainAsset[];
  isLoadingAssets?: boolean;
  onFetchAssets?: (telegramAccountId: string) => void;
  // Actions
  onMint?: (telegramAccountId: string, packId: string, assetName?: string) => void | Promise<void>;
  onWithdrawNft?: (telegramAccountId: string, packId: string, isExternal: boolean, recipientAddress: string, assetName?: string) => void | Promise<void>;
  onWithdrawTon?: (telegramAccountId: string, address: string, amount: string) => void | Promise<void>;
  onSyncNfts?: (telegramAccountId: string) => void;
  // Queue
  queueItems?: QueueItem[];
  onCancelQueueItem?: (telegramAccountId: string, queueItemId: string) => void;
  onCancelAllQueue?: (telegramAccountId: string) => void;
  estimatedTime?: number;
  hasActiveActions?: boolean;
  isPro?: boolean;
  // Recipient options
  linkedWallets?: WalletData[];
  otherGoodiesWallets?: GoodiesWallet[];
  getFloorPrice?: (collectionAddress: string) => number | undefined;
  /** Collection stats map for marketplace grouping */
  collectionStats?: Map<string, import("@/hooks/useLatestFloorPrices").CollectionStats>;
  /** If provided, called before opening Send TON / Send NFT dialogs. Must call the callback to proceed. */
  onRequestPasskeyAccess?: (onSuccess: () => void) => void;
}

function formatActionType(type: string): string {
  switch (type) {
    case "mint": return "Mint NFT";
    case "withdraw_nft": return "Send NFT";
    case "withdraw_external_nft": return "Send External NFT";
    case "withdraw_ton": return "Send TON";
    case "sync_nfts": return "Sync NFTs";
    default: return type;
  }
}

function formatEstimatedTime(seconds: number): string {
  if (seconds < 60) return `~${Math.ceil(seconds)}s`;
  const mins = Math.ceil(seconds / 60);
  return `~${mins}m`;
}

function getNftQueueKey(nft: GoodiesNftAsset): string {
  if (nft.isExternal === true) {
    return `external:${String(nft.id)}`;
  }
  return `pack:${String(nft.withdrawPackId ?? nft.id)}`;
}

function getQueueTransferKey(item: QueueItem): string | null {
  if (item.action_type === "withdraw_nft") {
    const packId = (item.action_params?.packId as string | undefined) ?? "";
    return packId ? `pack:${packId}` : null;
  }

  if (item.action_type === "withdraw_external_nft") {
    const externalNftId = (item.action_params?.externalNftId as string | undefined) ?? "";
    return externalNftId ? `external:${externalNftId}` : null;
  }

  return null;
}

function resolveGoodiesCollectionKey(asset: Record<string, unknown>): string | undefined {
  const col = asset.collection as Record<string, unknown> | undefined;
  const extCol = asset.externalCollection as Record<string, unknown> | undefined;
  const metadata = asset.metadata as Record<string, unknown> | undefined;
  const unwrapped = asset.unwrapped as Record<string, unknown> | undefined;
  const key =
    (asset.nftGetGemsCollectionId as string | undefined) ||
    (asset.collectionAddress as string | undefined) ||
    (asset.contractAddress as string | undefined) ||
    (asset.collection_address as string | undefined) ||
    (metadata?.nftGetGemsCollectionId as string | undefined) ||
    (metadata?.collectionAddress as string | undefined) ||
    (metadata?.collection_address as string | undefined) ||
    (col?.nftGetGemsCollectionId as string | undefined) ||
    (col?.address as string | undefined) ||
    (col?.collectionAddress as string | undefined) ||
    (col?.contractAddress as string | undefined) ||
    (extCol?.nftGetGemsCollectionId as string | undefined) ||
    (extCol?.collectionAddress as string | undefined) ||
    (extCol?.address as string | undefined) ||
    (unwrapped?.nftGetGemsCollectionId as string | undefined) ||
    (unwrapped?.collectionAddress as string | undefined) ||
    (unwrapped?.address as string | undefined);
  return typeof key === "string" && key.trim().length > 0 ? key : undefined;
}

export { resolveGoodiesCollectionKey };

function OauthRequiredCard({
  wallet,
  displayName,
  index,
  dragHandle,
  onRefresh,
  onConnectGoodies,
}: {
  wallet: GoodiesWallet;
  displayName: string;
  index: number;
  dragHandle?: React.ReactNode;
  onRefresh?: () => void;
  onConnectGoodies?: (telegramAccountId: string) => void;
}) {
  const [refreshAttempted, setRefreshAttempted] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);

  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    onRefresh?.();
    await new Promise((r) => setTimeout(r, 2000));
    setIsRefreshing(false);
    setRefreshAttempted(true);
  }, [onRefresh]);

  const handleConnect = useCallback(async () => {
    setIsConnecting(true);
    try {
      await onConnectGoodies?.(wallet.telegramAccountId);
    } finally {
      setIsConnecting(false);
    }
  }, [onConnectGoodies, wallet.telegramAccountId]);

  return (
    <motion.div
      initial={{ opacity: 0, x: -20 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ delay: index * 0.05 }}
      className="glass-card rounded-xl overflow-hidden"
    >
      <div className={`p-4 ${dragHandle ? "pl-2" : ""} flex items-center space-x-4`}>
        {dragHandle}
        <div className="w-12 h-12 rounded-xl bg-accent/10 flex items-center justify-center flex-shrink-0">
          <Link className="h-6 w-6 text-accent" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="font-medium truncate">{displayName}</p>
          <p className="text-xs text-muted-foreground">Goodies account not connected</p>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          {refreshAttempted ? (
            <Button
              size="sm"
              variant="outline"
              onClick={handleConnect}
              disabled={isConnecting}
            >
              {isConnecting && <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />}
              Connect
            </Button>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              onClick={handleRefresh}
              disabled={isRefreshing}
              className="h-8 px-2 text-xs text-muted-foreground hover:text-foreground"
            >
              <RefreshCw className={`h-3.5 w-3.5 mr-1 ${isRefreshing ? "animate-spin" : ""}`} />
              {isRefreshing ? "Checking…" : "Refresh"}
            </Button>
          )}
        </div>
      </div>
    </motion.div>
  );
}

export function CustodialWalletCard({
  wallet,
  formatUsdValue,
  index = 0,
  dragHandle,
  onConnectGoodies,
  onReconnectGoodies,
  onRefresh,
  nftAssets = [],
  offchainAssets = [],
  isLoadingAssets = false,
  onFetchAssets,
  onMint,
  onWithdrawNft,
  onWithdrawTon,
  onSyncNfts,
  queueItems = [],
  onCancelQueueItem,
  onCancelAllQueue,
  estimatedTime = 0,
  hasActiveActions = false,
  isPro = false,
  linkedWallets = [],
  otherGoodiesWallets = [],
  getFloorPrice,
  collectionStats,
  onRequestPasskeyAccess,
}: CustodialWalletCardProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [activeTab, setActiveTab] = useState("nfts");
  const [nftMarketplaceFilter, setNftMarketplaceFilter] = useState<string[]>([]);
  const [nftCollectionFilter, setNftCollectionFilter] = useState<string[]>([]);

  // Sort Goodies NFTs by marketplace → collection → item number
  const resolveKey = useCallback((asset: GoodiesNftAsset) => resolveGoodiesCollectionKey(asset as Record<string, unknown>), []);
  const sortedNftAssets = useMemo(
    () => sortAssetsByCollection(nftAssets, resolveKey, collectionStats, nftMarketplaceFilter.length > 0 ? nftMarketplaceFilter : undefined, nftCollectionFilter.length > 0 ? nftCollectionFilter : undefined),
    [nftAssets, resolveKey, collectionStats, nftMarketplaceFilter, nftCollectionFilter]
  );
  const nftMarketplaces = useMemo(
    () => getUniqueMarketplacesFromAssets(nftAssets, resolveKey, collectionStats),
    [nftAssets, resolveKey, collectionStats]
  );
  const nftCollections = useMemo(
    () => getUniqueCollectionsFromAssets(nftAssets, resolveKey, collectionStats, (asset) => (asset.name as string) || ""),
    [nftAssets, resolveKey, collectionStats]
  );

  // Sync cooldown (persisted via localStorage)
  const [syncCooldownRemaining, setSyncCooldownRemaining] = useState(() => {
    try {
      const until = Number(localStorage.getItem(`goodies-sync-cooldown-${wallet.telegramAccountId}`));
      if (!until) return 0;
      return Math.max(0, Math.ceil((until - Date.now()) / 1000));
    } catch { return 0; }
  });

  useEffect(() => {
    if (syncCooldownRemaining <= 0) return;
    const timer = setInterval(() => {
      setSyncCooldownRemaining((prev) => {
        if (prev <= 1) { clearInterval(timer); return 0; }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [syncCooldownRemaining]);
  
  // Send TON dialog state
  const [isSendTonOpen, setIsSendTonOpen] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [tonAmount, setTonAmount] = useState("");
  const [tonRecipientType, setTonRecipientType] = useState<"wallet" | "goodies" | "address">(() => {
    try { const v = localStorage.getItem("goodies_send_ton_recipient_type"); return (v === "wallet" || v === "goodies" || v === "address") ? v : "wallet"; } catch { return "wallet"; }
  });
  const [tonSelectedWallet, setTonSelectedWallet] = useState(() => {
    try { return localStorage.getItem("goodies_send_ton_selected_wallet") || ""; } catch { return ""; }
  });
  const [tonSelectedGoodies, setTonSelectedGoodies] = useState(() => {
    try { return localStorage.getItem("goodies_send_ton_selected_goodies") || ""; } catch { return ""; }
  });
  const [tonRecipientAddress, setTonRecipientAddress] = useState("");
  const [tonComment, setTonComment] = useState("");

  // Send NFT dialog state
  const [isSendNftOpen, setIsSendNftOpen] = useState(false);
  const [showNftConfirmation, setShowNftConfirmation] = useState(false);
  const [selectedNftIds, setSelectedNftIds] = useState<Set<string>>(new Set());
  const [isEnqueuing, setIsEnqueuing] = useState(false);
  const [enqueueProgress, setEnqueueProgress] = useState(0);
  const [nftRecipientType, setNftRecipientType] = useState<"wallet" | "goodies" | "address">(() => {
    try { const v = localStorage.getItem("goodies_send_nft_recipient_type"); return (v === "wallet" || v === "goodies" || v === "address") ? v : "wallet"; } catch { return "wallet"; }
  });
  const [nftSelectedWallet, setNftSelectedWallet] = useState(() => {
    try { return localStorage.getItem("goodies_send_nft_selected_wallet") || ""; } catch { return ""; }
  });
  const [nftSelectedGoodies, setNftSelectedGoodies] = useState(() => {
    try { return localStorage.getItem("goodies_send_nft_selected_goodies") || ""; } catch { return ""; }
  });
  const [nftRecipientAddress, setNftRecipientAddress] = useState("");

  // Off-chain selection state
  const [selectedOffchainIds, setSelectedOffchainIds] = useState<Set<string>>(new Set());
  const [showNftUsd, setShowNftUsd] = useState(false);
  const [showBalanceUsd, setShowBalanceUsd] = useState(false);
  const [showUpgradeDialog, setShowUpgradeDialog] = useState(false);

  // Cache off-chain asset metadata so minted NFTs can use images/drops as fallback
  const offchainMetaCacheRef = useRef<Map<string, { image?: string; possibleDrops?: GoodiesOffchainAsset["possibleDrops"]; source?: string }>>(new Map());
  useEffect(() => {
    for (const asset of offchainAssets) {
      offchainMetaCacheRef.current.set(asset.id, {
        image: asset.image as string | undefined,
        possibleDrops: asset.possibleDrops,
        source: asset._source,
      });
    }
  }, [offchainAssets]);

  const usdValue =
    wallet.balance && formatUsdValue
      ? formatUsdValue(wallet.balance)
      : null;

  // Compute total NFT floor value for this goodies account
  const goodiesNftFloorValue = useMemo(() => {
    if (!getFloorPrice) return 0;
    let total = 0;
    for (const nft of nftAssets) {
      const key = resolveGoodiesCollectionKey(nft as Record<string, unknown>);
      if (key) {
        const fp = getFloorPrice(key);
        if (fp) total += fp;
      }
    }
    return total;
  }, [nftAssets, getFloorPrice]);

  const displayName =
    wallet.telegramFirstName ||
    (wallet.telegramUsername ? `@${wallet.telegramUsername}` : "Goodies User");

  const handleToggleExpand = useCallback(() => {
    const next = !isExpanded;
    setIsExpanded(next);
    if (next && onFetchAssets) {
      onFetchAssets(wallet.telegramAccountId);
    }
  }, [isExpanded, onFetchAssets, wallet.telegramAccountId]);

  const activeQueueItems = useMemo(
    () => queueItems.filter((item) => item.action_type !== "sync_nfts" && (item.status === "pending" || item.status === "in_progress")),
    [queueItems]
  );

  const queuedNftTransferKeys = useMemo(
    () => new Set(activeQueueItems.map(getQueueTransferKey).filter((key): key is string => !!key)),
    [activeQueueItems]
  );

  const queuedNftIds = useMemo(
    () => new Set(nftAssets.filter((nft) => queuedNftTransferKeys.has(getNftQueueKey(nft))).map((nft) => nft.id)),
    [nftAssets, queuedNftTransferKeys]
  );

  // Off-chain assets currently queued for minting OR recently minted (completed)
  // Keep lock until the asset actually disappears from the offchain list
  const queuedOffchainIds = useMemo(() => {
    const ids = new Set<string>();
    for (const item of queueItems) {
      if (item.action_type !== "mint") continue;
      const packId = item.action_params?.packId as string | undefined;
      if (!packId) continue;
      // Lock for active items always
      if (item.status === "pending" || item.status === "in_progress") {
        ids.add(packId);
        continue;
      }
      // Lock for completed items while asset still appears in offchain list
      if (item.status === "completed") {
        const stillInOffchain = offchainAssets.some(a => a.id === packId);
        if (stillInOffchain) ids.add(packId);
      }
      // Failed/cancelled: don't lock — asset should be selectable again
    }
    return ids;
  }, [queueItems, offchainAssets]);

  useEffect(() => {
    setSelectedNftIds((prev) => {
      if (prev.size === 0) return prev;
      const next = new Set([...prev].filter((id) => !queuedNftIds.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [queuedNftIds]);

  // Auto-deselect off-chain assets that become queued
  useEffect(() => {
    setSelectedOffchainIds((prev) => {
      if (prev.size === 0) return prev;
      const next = new Set([...prev].filter((id) => !queuedOffchainIds.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [queuedOffchainIds]);

  // Persist recipient choices to localStorage
  useEffect(() => { try { localStorage.setItem("goodies_send_ton_recipient_type", tonRecipientType); } catch {} }, [tonRecipientType]);
  useEffect(() => { try { if (tonSelectedWallet) localStorage.setItem("goodies_send_ton_selected_wallet", tonSelectedWallet); } catch {} }, [tonSelectedWallet]);
  useEffect(() => { try { if (tonSelectedGoodies) localStorage.setItem("goodies_send_ton_selected_goodies", tonSelectedGoodies); } catch {} }, [tonSelectedGoodies]);
  useEffect(() => { try { localStorage.setItem("goodies_send_nft_recipient_type", nftRecipientType); } catch {} }, [nftRecipientType]);
  useEffect(() => { try { if (nftSelectedWallet) localStorage.setItem("goodies_send_nft_selected_wallet", nftSelectedWallet); } catch {} }, [nftSelectedWallet]);
  useEffect(() => { try { if (nftSelectedGoodies) localStorage.setItem("goodies_send_nft_selected_goodies", nftSelectedGoodies); } catch {} }, [nftSelectedGoodies]);

  const toggleNftSelection = useCallback((nftId: string) => {
    if (queuedNftIds.has(nftId)) return;
    setSelectedNftIds(prev => {
      const next = new Set(prev);
      if (next.has(nftId)) {
        next.delete(nftId);
      } else {
        if (!isPro && next.size >= 1) {
          setShowUpgradeDialog(true);
          return prev;
        }
        next.add(nftId);
      }
      return next;
    });
  }, [queuedNftIds, isPro]);

  const toggleOffchainSelection = useCallback((assetId: string) => {
    if (queuedOffchainIds.has(assetId)) return;
    // Check if asset is selectable (not locked, mintable, tradeable)
    const asset = offchainAssets.find(a => a.id === assetId);
    if (!asset) return;
    if (asset.stakedTill && new Date(asset.stakedTill).getTime() > Date.now()) return;
    if (asset.isMintable === false) return;
    if (asset.isNonTradeable === true) return;

    setSelectedOffchainIds(prev => {
      const next = new Set(prev);
      if (next.has(assetId)) {
        next.delete(assetId);
      } else {
        if (!isPro && next.size >= 1) {
          setShowUpgradeDialog(true);
          return prev;
        }
        next.add(assetId);
      }
      return next;
    });
  }, [offchainAssets, queuedOffchainIds, isPro]);

  const handleMintSelected = useCallback(() => {
    selectedOffchainIds.forEach(id => {
      const asset = offchainAssets.find(a => a.id === id);
      onMint?.(wallet.telegramAccountId, id, asset?.name);
    });
    setSelectedOffchainIds(new Set());
  }, [selectedOffchainIds, onMint, wallet.telegramAccountId, offchainAssets]);

  const selectedNfts = useMemo(
    () => nftAssets.filter(n => selectedNftIds.has(n.id)),
    [nftAssets, selectedNftIds]
  );
  if (wallet.error === "oauth_required") {
    return (
      <OauthRequiredCard
        wallet={wallet}
        displayName={displayName}
        index={index}
        dragHandle={dragHandle}
        onRefresh={onRefresh}
        onConnectGoodies={onConnectGoodies}
      />
    );
  }

  // Token expired — show reconnect button
  if (wallet.error === "token_expired") {
    return (
      <motion.div
        initial={{ opacity: 0, x: -20 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ delay: index * 0.05 }}
        className="glass-card rounded-xl overflow-hidden"
      >
        <div className={`p-4 ${dragHandle ? "pl-2" : ""} flex items-center space-x-4`}>
          {dragHandle}
          <div className="w-12 h-12 rounded-xl bg-destructive/10 flex items-center justify-center flex-shrink-0">
            <RefreshCw className="h-6 w-6 text-destructive" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="font-medium truncate">{displayName}</p>
            <p className="text-xs text-destructive">Session expired — reconnect to continue</p>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => (onReconnectGoodies ?? onConnectGoodies)?.(wallet.telegramAccountId)}
            className="flex-shrink-0"
          >
            <RefreshCw className="h-3 w-3 mr-1" />
            Reconnect
          </Button>
        </div>
      </motion.div>
    );
  }

  if (wallet.error) {
    return (
      <motion.div
        initial={{ opacity: 0, x: -20 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ delay: index * 0.05 }}
        className="glass-card rounded-xl overflow-hidden"
      >
        <div className={`p-4 ${dragHandle ? "pl-2" : ""} flex items-center space-x-4`}>
          {dragHandle}
          <div className="w-12 h-12 rounded-xl bg-destructive/10 flex items-center justify-center flex-shrink-0">
            <AlertCircle className="h-6 w-6 text-destructive" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="font-medium truncate">{displayName}</p>
            <p className="text-xs text-destructive">{wallet.error}</p>
          </div>
        </div>
      </motion.div>
    );
  }

  return (
    <>
    <div className="glass-card rounded-xl overflow-hidden">
      {/* Header - Clickable to expand */}
      <div
        className={`p-3 sm:p-4 ${dragHandle ? "pl-1 sm:pl-2" : ""} flex items-center space-x-3 sm:space-x-4 cursor-pointer hover:bg-muted/30 transition-colors`}
        onClick={handleToggleExpand}
      >
        {dragHandle}
        <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-xl bg-gradient-to-br from-primary to-accent flex items-center justify-center flex-shrink-0">
          <Send className="h-5 w-5 sm:h-6 sm:w-6 text-primary-foreground" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="font-medium truncate max-w-[100px] sm:max-w-none">{displayName}</p>
            <span className="text-[10px] font-normal text-muted-foreground bg-muted/50 px-1.5 py-0.5 rounded flex-shrink-0 hidden sm:inline">
              Goodies
            </span>
            {hasActiveActions && activeQueueItems.length > 0 && (
              <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4 bg-accent/20 text-accent-foreground border-accent/30 flex-shrink-0">
                <Loader2 className="h-2.5 w-2.5 mr-0.5 animate-spin" />
                {activeQueueItems.length} action{activeQueueItems.length !== 1 ? "s" : ""}
              </Badge>
            )}
          </div>
          {wallet.address && (
            <CopyableAddress address={wallet.address} className="text-sm" />
          )}
        </div>
        <div className="text-right ml-2 flex-shrink-0 min-w-0">
          <div className="flex items-center justify-end gap-1.5">
            {isLoadingAssets && (
              <RefreshCw className="h-3 w-3 animate-spin text-muted-foreground" />
            )}
            <p
              className="font-semibold cursor-pointer select-none hover:opacity-80 transition-opacity text-sm sm:text-base whitespace-nowrap"
              onClick={(e) => { e.stopPropagation(); setShowBalanceUsd(prev => !prev); }}
            >
              {showBalanceUsd && usdValue ? usdValue : `${wallet.balance.toFixed(2)} TON`}
            </p>
          </div>
          <p className="text-[10px] sm:text-xs text-muted-foreground whitespace-nowrap">
            {nftAssets.length} NFTs
          </p>
          {getFloorPrice && goodiesNftFloorValue > 0 && (() => {
            const nftUsd = formatUsdValue ? formatUsdValue(goodiesNftFloorValue) : null;
            return nftUsd ? (
              <p
                className="text-[10px] sm:text-xs text-primary/80 font-medium cursor-pointer select-none whitespace-nowrap"
                onClick={(e) => { e.stopPropagation(); setShowNftUsd(prev => !prev); }}
              >
                {showNftUsd ? `≈ ${nftUsd}` : `≈ ${goodiesNftFloorValue.toFixed(2)} TON`}
              </p>
            ) : (
              <p className="text-[10px] sm:text-xs text-primary/80 font-medium whitespace-nowrap">≈ {goodiesNftFloorValue.toFixed(2)} TON</p>
            );
          })()}
        </div>
        <div className="flex-shrink-0">
          {isExpanded ? (
            <ChevronUp className="h-5 w-5 text-muted-foreground" />
          ) : (
            <ChevronDown className="h-5 w-5 text-muted-foreground" />
          )}
        </div>
      </div>

      {/* Expandable Content */}
      <AnimatePresence>
        {isExpanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden"
          >
            <div className="border-t border-border">
              {/* Action Queue (if any) — active only */}
              {(() => {
                if (activeQueueItems.length === 0) return null;
                return (
                <div className="p-3 border-b border-border bg-accent/5">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <Clock className="h-3.5 w-3.5 text-accent" />
                      <span className="text-xs font-medium">Action Queue</span>
                      {estimatedTime > 0 && (
                        <span className="text-[10px] text-muted-foreground">
                          Est. {formatEstimatedTime(estimatedTime)}
                        </span>
                      )}
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 text-[10px] text-destructive hover:text-destructive"
                      onClick={(e) => {
                        e.stopPropagation();
                        onCancelAllQueue?.(wallet.telegramAccountId);
                      }}
                    >
                      Cancel All
                    </Button>
                  </div>
                  <div className="space-y-1">
                    {activeQueueItems.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between p-1.5 rounded bg-muted/30 text-xs"
                      >
                        <div className="flex items-center gap-2">
                          {item.status === "in_progress" ? (
                            <Loader2 className="h-3 w-3 animate-spin text-accent" />
                          ) : (
                            <Clock className="h-3 w-3 text-muted-foreground" />
                          )}
                          <span>{formatActionType(item.action_type)}</span>
                          {item.status === "in_progress" && (
                            <Badge variant="outline" className="text-[9px] px-1 py-0 h-3.5">
                              In Progress
                            </Badge>
                          )}
                        </div>
                        {(item.status === "pending" || item.status === "failed") && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-5 w-5 text-muted-foreground hover:text-destructive"
                            onClick={(e) => {
                              e.stopPropagation();
                              onCancelQueueItem?.(wallet.telegramAccountId, item.id);
                            }}
                          >
                            <X className="h-3 w-3" />
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
                );
              })()}

              {/* Asset Tabs */}
              <Tabs value={activeTab} onValueChange={setActiveTab}>
                <div className="px-3 pt-2">
                  <TabsList className="w-full h-8">
                    <TabsTrigger value="nfts" className="flex-1 text-xs h-7">
                      <ImageIcon className="h-3 w-3 mr-1" />
                      NFTs {nftAssets.length > 0 && `(${nftAssets.length})`}
                    </TabsTrigger>
                    <TabsTrigger value="offchain" className="flex-1 text-xs h-7">
                      <Package className="h-3 w-3 mr-1" />
                      Off-chain {offchainAssets.length > 0 && `(${offchainAssets.length})`}
                    </TabsTrigger>
                  </TabsList>
                </div>

              {/* NFTs Tab */}
                <TabsContent value="nfts" className="mt-0">
                  {isLoadingAssets ? (
                    <div className="py-6 text-center">
                      <Loader2 className="h-6 w-6 mx-auto mb-2 animate-spin text-muted-foreground" />
                      <p className="text-xs text-muted-foreground">Loading NFTs...</p>
                    </div>
                  ) : nftAssets.length === 0 ? (
                    <div className="py-4 text-center">
                      <p className="text-xs text-muted-foreground">No NFTs in this account</p>
                    </div>
                  ) : (
                    <>
                      {/* Collection Header — matches WalletCard */}
                      <div className="p-3 border-b border-border bg-muted/20">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <h4 className="font-medium text-sm flex items-center space-x-2">
                              <ImageIcon className="h-4 w-4" />
                              <span>Your Collection</span>
                            </h4>
                            <NftCollectionFilters
                              marketplaces={nftMarketplaces}
                              collections={nftCollections}
                              selectedMarketplaces={nftMarketplaceFilter}
                              selectedCollections={nftCollectionFilter}
                              onMarketplacesChange={setNftMarketplaceFilter}
                              onCollectionsChange={setNftCollectionFilter}
                            />
                          </div>
                          <AnimatePresence>
                            {selectedNftIds.size > 0 && (
                              <motion.div
                                initial={{ opacity: 0, scale: 0.9 }}
                                animate={{ opacity: 1, scale: 1 }}
                                exit={{ opacity: 0, scale: 0.9 }}
                                className="flex items-center space-x-2"
                              >
                                <span className="text-xs text-muted-foreground">
                                  {selectedNftIds.size} selected
                                </span>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-6 w-6"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedNftIds(new Set());
                                  }}
                                >
                                  <X className="h-3 w-3" />
                                </Button>
                                <Button
                                  size="sm"
                                  className="h-6 text-xs glow-effect"
                                   onClick={(e) => {
                                    e.stopPropagation();
                                    if (onRequestPasskeyAccess) {
                                      onRequestPasskeyAccess(() => setIsSendNftOpen(true));
                                    } else {
                                      setIsSendNftOpen(true);
                                    }
                                  }}
                                  disabled={hasActiveActions && !isPro}
                                >
                                  <Send className="h-3 w-3 mr-1" />
                                  Send
                                </Button>
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </div>
                      </div>

                      {/* NFT Grid — matches WalletCard style */}
                      <div className="p-3">
                        <div className="grid grid-cols-4 md:grid-cols-6 gap-2">
                          <TooltipProvider>
                          {sortedNftAssets.map((nft) => {
                            const isSelected = selectedNftIds.has(nft.id);
                            const isQueued = queuedNftTransferKeys.has(getNftQueueKey(nft));
                            const isStaked = nft.stakedTill
                              ? new Date(nft.stakedTill as string).getTime() > Date.now()
                              : false;
                            const stakedRemaining = isStaked && nft.stakedTill
                              ? (() => {
                                  const diff = new Date(nft.stakedTill as string).getTime() - Date.now();
                                  const hours = Math.floor(diff / 3600000);
                                  const days = Math.floor(hours / 24);
                                  if (days > 0) return `${days}d ${hours % 24}h`;
                                  const mins = Math.floor((diff % 3600000) / 60000);
                                  return hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;
                                })()
                              : null;
                            const isLocked = isStaked || isQueued;

                            // Fallback to cached off-chain metadata for image & blindbox drops
                            const cachedMeta = offchainMetaCacheRef.current.get(nft.id) || offchainMetaCacheRef.current.get(nft.withdrawPackId || "");
                            const displayImage = (nft.image as string) || cachedMeta?.image || null;
                            const isBlindbox = (nft as Record<string, unknown>).nftType === "BLINDBOX";
                            const blindboxDrops = cachedMeta?.possibleDrops || [];

                            const nftCard = (
                              <motion.div
                                key={nft.id}
                                initial={{ opacity: 0, scale: 0.9 }}
                                animate={{ opacity: 1, scale: 1 }}
                                className={`relative p-1.5 rounded-lg transition-all ${
                                  isLocked
                                    ? "opacity-60 cursor-not-allowed"
                                    : "cursor-pointer"
                                } ${
                                  isSelected
                                    ? "ring-2 ring-primary bg-primary/10"
                                    : isLocked
                                    ? "bg-muted/30"
                                    : "hover:bg-muted/50"
                                }`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (isLocked) return;
                                  toggleNftSelection(nft.id);
                                }}
                              >
                                <div className="relative aspect-square rounded-md overflow-hidden bg-gradient-to-br from-primary/20 to-accent/20">
                                  {displayImage ? (
                                    <img
                                      src={displayImage}
                                      alt={nft.name as string || "NFT"}
                                      className="w-full h-full object-cover"
                                      loading="lazy"
                                    />
                                  ) : (
                                    <div className="w-full h-full flex items-center justify-center">
                                      <ImageIcon className="h-5 w-5 text-muted-foreground" />
                                    </div>
                                  )}
                                  {isBlindbox && (
                                    <Badge
                                      variant="default"
                                      className="absolute top-0.5 left-0.5 text-[8px] px-1 py-0 h-3 bg-accent text-accent-foreground"
                                    >
                                      <Sparkles className="h-2 w-2" />
                                    </Badge>
                                  )}
                                  {isQueued && (
                                    <Badge variant="outline" className="absolute top-1 left-1 h-4 px-1 text-[9px] bg-background/90">
                                      Queued
                                    </Badge>
                                  )}
                                  {/* Staked/locked overlay */}
                                  {isStaked && (
                                    <div className="absolute inset-0 bg-black/40 flex flex-col items-center justify-center">
                                      <Lock className="h-4 w-4 text-white mb-0.5" />
                                      <span className="text-[8px] text-white font-medium">{stakedRemaining}</span>
                                    </div>
                                  )}
                                  {/* Selection indicator — matches WalletCard */}
                                  {!isLocked && (
                                    <div
                                      className={`absolute top-1 right-1 w-4 h-4 rounded-full border-2 flex items-center justify-center transition-all ${
                                        isSelected
                                          ? "bg-primary border-primary"
                                          : "border-white/50 bg-black/30"
                                      }`}
                                    >
                                      {isSelected && (
                                        <Check className="h-2 w-2 text-primary-foreground" />
                                      )}
                                    </div>
                                  )}
                                </div>
                                <p className="text-[10px] font-medium mt-1 px-0.5 leading-tight break-words">
                                  {nft.name as string || "Unnamed"}
                                </p>
                                {getFloorPrice && (() => {
                                  const collectionKey = resolveGoodiesCollectionKey(nft);
                                  const fp = collectionKey ? getFloorPrice(collectionKey) : undefined;
                                  return fp != null ? (
                                    <p className="text-[9px] text-primary/70 px-0.5">{fp.toFixed(2)} TON</p>
                                  ) : null;
                                })()}
                              </motion.div>
                            );

                            if (isBlindbox && blindboxDrops.length > 0) {
                              return (
                                <Tooltip key={nft.id}>
                                  <TooltipTrigger asChild>
                                    {nftCard}
                                  </TooltipTrigger>
                                  <TooltipContent side="top" className="max-w-xs p-3">
                                    <p className="text-xs font-medium mb-2">Possible Contents:</p>
                                    <div className="grid grid-cols-3 gap-1.5 max-h-40 overflow-y-auto">
                                      {blindboxDrops.map((drop, di) => (
                                        <div key={di} className="text-center">
                                          {drop.image ? (
                                            <img
                                              src={drop.image as string}
                                              alt={drop.name as string || "Drop"}
                                              className="w-10 h-10 rounded object-cover mx-auto"
                                            />
                                          ) : (
                                            <div className="w-10 h-10 rounded bg-muted flex items-center justify-center mx-auto">
                                              <Package className="h-4 w-4 text-muted-foreground" />
                                            </div>
                                          )}
                                          <p className="text-[9px] mt-0.5 leading-tight break-words whitespace-normal">
                                            {drop.name as string || "?"}
                                          </p>
                                          {drop.probability !== undefined && (
                                            <p className="text-[8px] text-muted-foreground">
                                              {(Number(drop.probability) * 100).toFixed(0)}%
                                            </p>
                                          )}
                                        </div>
                                      ))}
                                    </div>
                                  </TooltipContent>
                                </Tooltip>
                              );
                            }

                            return nftCard;
                          })}
                          </TooltipProvider>
                        </div>
                      </div>
                    </>
                  )}
                </TabsContent>

                {/* Off-chain Tab */}
                <TabsContent value="offchain" className="mt-0">
                  {isLoadingAssets ? (
                    <div className="py-6 text-center">
                      <Loader2 className="h-6 w-6 mx-auto mb-2 animate-spin text-muted-foreground" />
                      <p className="text-xs text-muted-foreground">Loading assets...</p>
                    </div>
                  ) : offchainAssets.length === 0 ? (
                    <div className="py-4 text-center">
                      <p className="text-xs text-muted-foreground">No off-chain assets in this account</p>
                    </div>
                  ) : (
                    <>
                      {/* Off-chain Header — matches WalletCard collection header */}
                      <div className="p-3 border-b border-border bg-muted/20">
                        <div className="flex items-center justify-between">
                          <h4 className="font-medium text-sm flex items-center space-x-2">
                            <Package className="h-4 w-4" />
                            <span>Off-chain Assets</span>
                          </h4>
                          <AnimatePresence>
                            {selectedOffchainIds.size > 0 && (
                              <motion.div
                                initial={{ opacity: 0, scale: 0.9 }}
                                animate={{ opacity: 1, scale: 1 }}
                                exit={{ opacity: 0, scale: 0.9 }}
                                className="flex items-center space-x-2"
                              >
                                <span className="text-xs text-muted-foreground">
                                  {selectedOffchainIds.size} selected
                                </span>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-6 w-6"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedOffchainIds(new Set());
                                  }}
                                >
                                  <X className="h-3 w-3" />
                                </Button>
                                <Button
                                  size="sm"
                                  className="h-6 text-xs glow-effect"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleMintSelected();
                                  }}
                                  disabled={hasActiveActions && !isPro}
                                >
                                  <Sparkles className="h-3 w-3 mr-1" />
                                  Mint
                                </Button>
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </div>
                      </div>

                      {/* Off-chain Grid — matches WalletCard NFT grid style */}
                      <div className="p-3">
                        <div className="grid grid-cols-4 md:grid-cols-6 gap-2">
                          <TooltipProvider>
                            {offchainAssets.map((asset) => {
                              const isBlindbox = asset._source === "blindbox";
                              const drops = asset.possibleDrops || [];
                              const isSelected = selectedOffchainIds.has(asset.id);
                              const assetImage = asset.image || (isBlindbox ? BLINDBOX_FALLBACK_IMAGE : null);

                              // Locked/non-mintable checks
                              const isStaked = asset.stakedTill ? new Date(asset.stakedTill).getTime() > Date.now() : false;
                              const stakedRemaining = isStaked && asset.stakedTill
                                ? (() => {
                                    const diff = new Date(asset.stakedTill!).getTime() - Date.now();
                                    const hours = Math.floor(diff / 3600000);
                                    const days = Math.floor(hours / 24);
                                    if (days > 0) return `${days}d ${hours % 24}h`;
                                    const mins = Math.floor((diff % 3600000) / 60000);
                                    return hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;
                                  })()
                                : null;
                              const isQueued = queuedOffchainIds.has(asset.id);
                              const cannotMint = isStaked || isQueued || asset.isMintable === false || asset.isNonTradeable === true;

                              const assetCard = (
                                <motion.div
                                  key={asset.id}
                                  initial={{ opacity: 0, scale: 0.9 }}
                                  animate={{ opacity: 1, scale: 1 }}
                                  className={`relative p-1.5 rounded-lg transition-all ${
                                    cannotMint ? "opacity-60 cursor-not-allowed" : "cursor-pointer"
                                  } ${
                                    isSelected
                                      ? "ring-2 ring-primary bg-primary/10"
                                      : cannotMint ? "" : "hover:bg-muted/50"
                                  }`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (!cannotMint) toggleOffchainSelection(asset.id);
                                  }}
                                >
                                  <div className="relative aspect-square rounded-md overflow-hidden bg-gradient-to-br from-accent/20 to-primary/20">
                                    {assetImage ? (
                                      <img
                                        src={assetImage as string}
                                        alt={asset.name as string || "Asset"}
                                        className="w-full h-full object-cover"
                                        loading="lazy"
                                      />
                                    ) : (
                                      <div className="w-full h-full flex items-center justify-center">
                                        <Package className="h-5 w-5 text-muted-foreground" />
                                      </div>
                                    )}
                                    {isBlindbox && (
                                      <Badge
                                        variant="default"
                                        className="absolute top-0.5 left-0.5 text-[8px] px-1 py-0 h-3 bg-accent text-accent-foreground"
                                      >
                                        <Sparkles className="h-2 w-2" />
                                      </Badge>
                                    )}
                                    {/* Locked overlay */}
                                    {isStaked && (
                                      <div className="absolute inset-0 bg-black/40 flex flex-col items-center justify-center">
                                        <Lock className="h-4 w-4 text-white mb-0.5" />
                                        <span className="text-[8px] text-white font-medium">{stakedRemaining}</span>
                                      </div>
                                    )}
                                    {/* Queued overlay */}
                                    {!isStaked && isQueued && (
                                      <div className="absolute inset-0 bg-black/40 flex flex-col items-center justify-center">
                                        <Clock className="h-3.5 w-3.5 text-white mb-0.5" />
                                        <span className="text-[8px] text-white font-medium">Queued</span>
                                      </div>
                                    )}
                                    {/* Non-mintable indicator (not staked, not queued, but can't mint) */}
                                    {!isStaked && !isQueued && cannotMint && (
                                      <div className="absolute inset-0 bg-black/30 flex items-center justify-center">
                                        <Lock className="h-4 w-4 text-white/70" />
                                      </div>
                                    )}
                                    {/* Selection indicator — matches WalletCard */}
                                    {!cannotMint && (
                                      <div
                                        className={`absolute top-1 right-1 w-4 h-4 rounded-full border-2 flex items-center justify-center transition-all ${
                                          isSelected
                                            ? "bg-primary border-primary"
                                            : "border-white/50 bg-black/30"
                                        }`}
                                      >
                                        {isSelected && (
                                          <Check className="h-2 w-2 text-primary-foreground" />
                                        )}
                                      </div>
                                    )}
                                  </div>
                                  <p className="text-[10px] font-medium mt-1 px-0.5 leading-tight break-words">
                                    {asset.name as string || "Unnamed"}
                                  </p>
                                  {getFloorPrice && (() => {
                                    const assetRecord = asset as Record<string, unknown>;
                                    const coll = assetRecord.collection as Record<string, unknown> | undefined;
                                    const extCol = assetRecord.externalCollection as Record<string, unknown> | undefined;
                                    const metadata = assetRecord.metadata as Record<string, unknown> | undefined;
                                    const unwrapped = assetRecord.unwrapped as Record<string, unknown> | undefined;
                                    const collectionKey =
                                      (assetRecord.nftGetGemsCollectionId as string | undefined) ||
                                      (assetRecord.collectionAddress as string | undefined) ||
                                      (assetRecord.contractAddress as string | undefined) ||
                                      (assetRecord.collection_address as string | undefined) ||
                                      (metadata?.nftGetGemsCollectionId as string | undefined) ||
                                      (metadata?.collectionAddress as string | undefined) ||
                                      (metadata?.collection_address as string | undefined) ||
                                      (coll?.nftGetGemsCollectionId as string | undefined) ||
                                      (coll?.address as string | undefined) ||
                                      (coll?.collectionAddress as string | undefined) ||
                                      (coll?.contractAddress as string | undefined) ||
                                      (extCol?.nftGetGemsCollectionId as string | undefined) ||
                                      (extCol?.collectionAddress as string | undefined) ||
                                      (extCol?.address as string | undefined) ||
                                      (unwrapped?.nftGetGemsCollectionId as string | undefined) ||
                                      (unwrapped?.collectionAddress as string | undefined) ||
                                      (unwrapped?.address as string | undefined);
                                    const fp = collectionKey ? getFloorPrice(collectionKey) : undefined;
                                    return fp != null ? (
                                      <p className="text-[9px] text-muted-foreground px-0.5">{fp.toFixed(2)} TON</p>
                                    ) : null;
                                  })()}
                                </motion.div>
                              );

                              if (isBlindbox && drops.length > 0) {
                                return (
                                  <Tooltip key={asset.id}>
                                    <TooltipTrigger asChild>
                                      {assetCard}
                                    </TooltipTrigger>
                                    <TooltipContent
                                      side="top"
                                      className="max-w-xs p-3"
                                    >
                                      <p className="text-xs font-medium mb-2">Possible Contents:</p>
                                      <div className="grid grid-cols-3 gap-1.5 max-h-40 overflow-y-auto">
                                        {drops.map((drop, di) => (
                                          <div key={di} className="text-center">
                                            {drop.image ? (
                                              <img
                                                src={drop.image as string}
                                                alt={drop.name as string || "Drop"}
                                                className="w-10 h-10 rounded object-cover mx-auto"
                                              />
                                            ) : (
                                              <div className="w-10 h-10 rounded bg-muted flex items-center justify-center mx-auto">
                                                <Package className="h-4 w-4 text-muted-foreground" />
                                              </div>
                                            )}
                                            <p className="text-[9px] mt-0.5 leading-tight break-words whitespace-normal">
                                              {drop.name as string || "?"}
                                            </p>
                                            {drop.probability !== undefined && (
                                              <p className="text-[8px] text-muted-foreground">
                                                {(Number(drop.probability) * 100).toFixed(0)}%
                                              </p>
                                            )}
                                          </div>
                                        ))}
                                      </div>
                                    </TooltipContent>
                                  </Tooltip>
                                );
                              }

                              return assetCard;
                            })}
                          </TooltipProvider>
                        </div>
                      </div>
                    </>
                  )}
                </TabsContent>
              </Tabs>

              {/* Footer Actions */}
              <div className="p-2 border-t border-border bg-muted/10 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 text-xs"
                    disabled={syncCooldownRemaining > 0}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSyncNfts?.(wallet.telegramAccountId);
                      const until = Date.now() + 60_000;
                      localStorage.setItem(`goodies-sync-cooldown-${wallet.telegramAccountId}`, String(until));
                      setSyncCooldownRemaining(60);
                    }}
                  >
                    <RefreshCw className="h-3 w-3 mr-1" />
                    {syncCooldownRemaining > 0 ? `Sync (${syncCooldownRemaining}s)` : "Sync"}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 text-xs"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (onRequestPasskeyAccess) {
                        onRequestPasskeyAccess(() => setIsSendTonOpen(true));
                      } else {
                        setIsSendTonOpen(true);
                      }
                    }}
                    disabled={hasActiveActions && !isPro}
                  >
                    <Coins className="h-3 w-3 mr-1" />
                    Send TON
                  </Button>
                </div>
                {wallet.address && (
                  <a
                    href={`https://tonviewer.com/${wallet.address}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center text-xs text-muted-foreground hover:text-primary transition-colors"
                    onClick={(e) => e.stopPropagation()}
                  >
                    Tonviewer
                    <Send className="h-3 w-3 ml-1 rotate-45" />
                  </a>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>

      {/* Send TON Dialog */}
      <Dialog open={isSendTonOpen} onOpenChange={(open) => {
        setIsSendTonOpen(open);
        if (!open) {
          setTonAmount("");
          setTonRecipientAddress("");
          setTonRecipientType("wallet");
          setTonSelectedWallet("");
          setTonSelectedGoodies("");
          setTonComment("");
          setShowConfirmation(false);
        }
      }}>
        <DialogContent className="glass-card border-border sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display flex items-center space-x-2">
              {showConfirmation && (
                <button
                  onClick={() => setShowConfirmation(false)}
                  className="mr-1 p-0.5 rounded hover:bg-muted/50 transition-colors"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
              )}
              <Coins className="h-5 w-5" />
              <span>{showConfirmation ? "Confirm Transaction" : "Send TON"}</span>
            </DialogTitle>
            <DialogDescription>
              {showConfirmation
                ? "Review and confirm your transaction details"
                : `Send TON from ${displayName} custodial wallet`}
            </DialogDescription>
          </DialogHeader>

          {!showConfirmation ? (
            <SendTonForm
              wallet={wallet}
              usdValue={usdValue}
              tonAmount={tonAmount}
              setTonAmount={setTonAmount}
              tonRecipientType={tonRecipientType}
              setTonRecipientType={setTonRecipientType}
              tonSelectedWallet={tonSelectedWallet}
              setTonSelectedWallet={setTonSelectedWallet}
              tonSelectedGoodies={tonSelectedGoodies}
              setTonSelectedGoodies={setTonSelectedGoodies}
              tonRecipientAddress={tonRecipientAddress}
              setTonRecipientAddress={setTonRecipientAddress}
              tonComment={tonComment}
              setTonComment={setTonComment}
              linkedWallets={linkedWallets}
              otherGoodiesWallets={otherGoodiesWallets}
              hasActiveActions={hasActiveActions}
              isPro={isPro}
              onContinue={() => setShowConfirmation(true)}
            />
          ) : (
            <SendTonConfirmation
              wallet={wallet}
              tonAmount={tonAmount}
              tonRecipientType={tonRecipientType}
              tonSelectedWallet={tonSelectedWallet}
              tonSelectedGoodies={tonSelectedGoodies}
              tonRecipientAddress={tonRecipientAddress}
              tonComment={tonComment}
              linkedWallets={linkedWallets}
              otherGoodiesWallets={otherGoodiesWallets}
              isPro={isPro}
              formatUsdValue={formatUsdValue}
              hasActiveActions={hasActiveActions}
              onConfirm={() => {
                const rawAddr =
                  tonRecipientType === "wallet" ? tonSelectedWallet :
                  tonRecipientType === "goodies" ? tonSelectedGoodies :
                  tonRecipientAddress;
                if (!rawAddr) return;
                const recipientAddr = toFriendlyAddress(rawAddr);
                onWithdrawTon?.(wallet.telegramAccountId, recipientAddr, tonAmount);
                setIsSendTonOpen(false);
                setTonAmount("");
                setTonRecipientAddress("");
                setTonComment("");
                setShowConfirmation(false);
              }}
              onBack={() => setShowConfirmation(false)}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Send NFT Dialog */}
      <Dialog open={isSendNftOpen} onOpenChange={(open) => {
        setIsSendNftOpen(open);
        if (!open) {
          setNftRecipientAddress("");
          setShowNftConfirmation(false);
        }
      }}>
        <DialogContent className="glass-card border-border sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display flex items-center space-x-2">
              {showNftConfirmation && (
                <button
                  onClick={() => setShowNftConfirmation(false)}
                  className="mr-1 p-0.5 rounded hover:bg-muted/50 transition-colors"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
              )}
              <Send className="h-5 w-5" />
              <span>{showNftConfirmation ? "Confirm Send" : `Send ${selectedNfts.length} NFT${selectedNfts.length !== 1 ? "s" : ""}`}</span>
            </DialogTitle>
            <DialogDescription>
              {showNftConfirmation
                ? "Review and confirm your NFT transfer"
                : `Send NFTs from ${displayName} custodial wallet`}
            </DialogDescription>
          </DialogHeader>

          {!showNftConfirmation ? (
            <SendNftForm
              selectedNfts={selectedNfts}
              nftRecipientType={nftRecipientType}
              setNftRecipientType={setNftRecipientType}
              nftSelectedWallet={nftSelectedWallet}
              setNftSelectedWallet={setNftSelectedWallet}
              nftSelectedGoodies={nftSelectedGoodies}
              setNftSelectedGoodies={setNftSelectedGoodies}
              nftRecipientAddress={nftRecipientAddress}
              setNftRecipientAddress={setNftRecipientAddress}
              linkedWallets={linkedWallets}
              otherGoodiesWallets={otherGoodiesWallets}
              hasActiveActions={hasActiveActions}
              isPro={isPro}
              onContinue={() => setShowNftConfirmation(true)}
            />
          ) : (
            <SendNftConfirmation
              wallet={wallet}
              selectedNfts={selectedNfts}
              nftRecipientType={nftRecipientType}
              nftSelectedWallet={nftSelectedWallet}
              nftSelectedGoodies={nftSelectedGoodies}
              nftRecipientAddress={nftRecipientAddress}
              linkedWallets={linkedWallets}
              otherGoodiesWallets={otherGoodiesWallets}
              hasActiveActions={hasActiveActions}
              isPro={isPro}
              isEnqueuing={isEnqueuing}
              enqueueProgress={enqueueProgress}
              enqueueTotal={selectedNfts.length}
              onConfirm={async () => {
                const rawAddr =
                  nftRecipientType === "wallet" ? nftSelectedWallet :
                  nftRecipientType === "goodies" ? nftSelectedGoodies :
                  nftRecipientAddress;

                if (!rawAddr) return;
                setIsEnqueuing(true);
                const recipientAddr = toFriendlyAddress(rawAddr);

                for (const nft of selectedNfts) {
                  const isExternal = nft.isExternal === true;
                  const actionId = isExternal ? String(nft.id) : String(nft.withdrawPackId ?? nft.id);
                  try {
                    await onWithdrawNft?.(wallet.telegramAccountId, actionId, isExternal, recipientAddr, nft.name);
                  } catch (error) {
                    console.error("Failed to enqueue NFT transfer action:", error);
                  }
                  setEnqueueProgress(prev => prev + 1);
                }
                setIsEnqueuing(false);
                setEnqueueProgress(0);
                setIsSendNftOpen(false);
                setSelectedNftIds(new Set());
                setNftRecipientAddress("");
                setShowNftConfirmation(false);
              }}
              onBack={() => setShowNftConfirmation(false)}
            />
          )}
        </DialogContent>
      </Dialog>

      <UpgradeProDialog
        open={showUpgradeDialog}
        onOpenChange={setShowUpgradeDialog}
        feature="queue"
      />
    </>
  );
}

/* ─── Send TON Form (Step 1) ─────────────────────────────────────── */

interface SendTonFormProps {
  wallet: GoodiesWallet;
  usdValue: string | null;
  tonAmount: string;
  setTonAmount: (v: string) => void;
  tonRecipientType: "wallet" | "goodies" | "address";
  setTonRecipientType: (v: "wallet" | "goodies" | "address") => void;
  tonSelectedWallet: string;
  setTonSelectedWallet: (v: string) => void;
  tonSelectedGoodies: string;
  setTonSelectedGoodies: (v: string) => void;
  tonRecipientAddress: string;
  setTonRecipientAddress: (v: string) => void;
  tonComment: string;
  setTonComment: (v: string) => void;
  linkedWallets: WalletData[];
  otherGoodiesWallets: GoodiesWallet[];
  hasActiveActions: boolean;
  isPro: boolean;
  onContinue: () => void;
}

function SendTonForm({
  wallet,
  usdValue,
  tonAmount,
  setTonAmount,
  tonRecipientType,
  setTonRecipientType,
  tonSelectedWallet,
  setTonSelectedWallet,
  tonSelectedGoodies,
  setTonSelectedGoodies,
  tonRecipientAddress,
  setTonRecipientAddress,
  tonComment,
  setTonComment,
  linkedWallets,
  otherGoodiesWallets,
  hasActiveActions,
  isPro,
  onContinue,
}: SendTonFormProps) {
  const canContinue =
    !!tonAmount && parseFloat(tonAmount) > 0 &&
    !(tonRecipientType === "wallet" && !tonSelectedWallet) &&
    !(tonRecipientType === "goodies" && !tonSelectedGoodies) &&
    !(tonRecipientType === "address" && !tonRecipientAddress) &&
    !(hasActiveActions && !isPro);

  return (
    <div className="space-y-4 py-4">
      {/* Available Balance */}
      <div className="p-3 rounded-lg bg-muted/30 border border-border">
        <p className="text-xs text-muted-foreground mb-1">Available Balance</p>
        <p className="font-semibold text-lg">{wallet.balance.toFixed(4)} TON</p>
        {usdValue && (
          <p className="text-xs text-muted-foreground">≈ {usdValue}</p>
        )}
      </div>

      {/* Amount Input */}
      <div className="space-y-2">
        <Label>Amount (TON)</Label>
        <div className="flex gap-2">
          <Input
            type="number"
            placeholder="0.00"
            value={tonAmount}
            onChange={(e) => setTonAmount(e.target.value)}
            step="0.01"
            min="0"
            className="flex-1"
          />
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              const maxAmount = Math.max(0, wallet.balance - 0.05);
              setTonAmount(maxAmount.toFixed(4));
            }}
          >
            Max
          </Button>
        </div>
      </div>

      <RecipientSelector
        recipientType={tonRecipientType}
        setRecipientType={setTonRecipientType}
        selectedWallet={tonSelectedWallet}
        setSelectedWallet={setTonSelectedWallet}
        selectedGoodies={tonSelectedGoodies}
        setSelectedGoodies={setTonSelectedGoodies}
        recipientAddress={tonRecipientAddress}
        setRecipientAddress={setTonRecipientAddress}
        linkedWallets={linkedWallets}
        otherGoodiesWallets={otherGoodiesWallets}
      />

      {/* Comment (optional) */}
      <div className="space-y-2">
        <Label>Comment (optional)</Label>
        <Input
          placeholder="Add a message..."
          value={tonComment}
          onChange={(e) => setTonComment(e.target.value)}
          maxLength={120}
        />
      </div>

      {/* Continue Button */}
      <Button
        onClick={onContinue}
        className="w-full glow-effect"
        disabled={!canContinue}
      >
        Continue
      </Button>
    </div>
  );
}

/* ─── Recipient Selector (reused for Send TON and Send NFT) ────── */

function RecipientSelector({
  recipientType,
  setRecipientType,
  selectedWallet,
  setSelectedWallet,
  selectedGoodies,
  setSelectedGoodies,
  recipientAddress,
  setRecipientAddress,
  linkedWallets,
  otherGoodiesWallets,
}: {
  recipientType: "wallet" | "goodies" | "address";
  setRecipientType: (v: "wallet" | "goodies" | "address") => void;
  selectedWallet: string;
  setSelectedWallet: (v: string) => void;
  selectedGoodies: string;
  setSelectedGoodies: (v: string) => void;
  recipientAddress: string;
  setRecipientAddress: (v: string) => void;
  linkedWallets: WalletData[];
  otherGoodiesWallets: GoodiesWallet[];
}) {
  return (
    <>
      <div className="space-y-2">
        <Label>Send to</Label>
        <Select
          value={recipientType}
          onValueChange={(v) => setRecipientType(v as "wallet" | "goodies" | "address")}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="wallet">Linked Wallet</SelectItem>
            <SelectItem value="goodies">Goodies Account</SelectItem>
            <SelectItem value="address">External Address</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {recipientType === "wallet" && (
        <div className="space-y-2">
          <Label>Select Wallet</Label>
          {linkedWallets.length === 0 ? (
            <p className="text-sm text-muted-foreground">No linked wallets available.</p>
          ) : (
            <Select value={selectedWallet} onValueChange={setSelectedWallet}>
              <SelectTrigger>
                <SelectValue placeholder="Select recipient wallet" />
              </SelectTrigger>
              <SelectContent>
                {linkedWallets.map((w) => (
                  <SelectItem key={w.id} value={w.wallet_address}>
                    <span className="flex items-center gap-2">
                      <span>{w.wallet_name || "Unnamed"}</span>
                      <span className="text-muted-foreground font-mono text-xs">
                        {shortenFriendlyAddress(w.wallet_address)}
                      </span>
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      )}

      {recipientType === "goodies" && (
        <div className="space-y-2">
          <Label>Select Account</Label>
          {otherGoodiesWallets.filter(g => g.address).length === 0 ? (
            <p className="text-sm text-muted-foreground">No other Goodies accounts available.</p>
          ) : (
            <Select value={selectedGoodies} onValueChange={setSelectedGoodies}>
              <SelectTrigger>
                <SelectValue placeholder="Select Goodies account" />
              </SelectTrigger>
              <SelectContent>
                {otherGoodiesWallets.filter(g => g.address).map((g) => (
                  <SelectItem key={g.telegramAccountId} value={g.address!}>
                    <span className="flex items-center gap-2">
                      <span>{g.telegramFirstName || (g.telegramUsername ? `@${g.telegramUsername}` : "Goodies User")}</span>
                      <span className="text-muted-foreground font-mono text-xs">
                        {shortenFriendlyAddress(g.address!)}
                      </span>
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <div className="rounded-md border border-destructive/50 bg-destructive/10 p-3 mt-2">
            <p className="text-xs text-destructive font-medium">⚠️ Important</p>
            <p className="text-xs text-muted-foreground mt-1">
              Only send NFTs that originated in Goodies or are part of a Goodies Workshop event. Non-compatible NFTs may get locked and remain inaccessible.
            </p>
          </div>
        </div>
      )}

      {recipientType === "address" && (
        <div className="space-y-2">
          <Label>Recipient Address</Label>
          <Input
            placeholder="UQ... or EQ..."
            value={recipientAddress}
            onChange={(e) => setRecipientAddress(e.target.value)}
            className="font-mono"
          />
          <p className="text-xs text-muted-foreground">Enter a valid TON wallet address</p>
        </div>
      )}
    </>
  );
}

/* ─── Send TON Confirmation (Step 2) ─────────────────────────────── */

interface SendTonConfirmationProps {
  wallet: GoodiesWallet;
  tonAmount: string;
  tonRecipientType: "wallet" | "goodies" | "address";
  tonSelectedWallet: string;
  tonSelectedGoodies: string;
  tonRecipientAddress: string;
  tonComment: string;
  linkedWallets: WalletData[];
  otherGoodiesWallets: GoodiesWallet[];
  isPro: boolean;
  formatUsdValue?: (tonAmount: number) => string | null;
  hasActiveActions: boolean;
  onConfirm: () => void;
  onBack: () => void;
}

function SendTonConfirmation({
  wallet,
  tonAmount,
  tonRecipientType,
  tonSelectedWallet,
  tonSelectedGoodies,
  tonRecipientAddress,
  tonComment,
  linkedWallets,
  otherGoodiesWallets,
  isPro,
  formatUsdValue,
  hasActiveActions,
  onConfirm,
}: SendTonConfirmationProps) {
  const recipientAddr =
    tonRecipientType === "wallet" ? tonSelectedWallet :
    tonRecipientType === "goodies" ? tonSelectedGoodies :
    tonRecipientAddress;

  const recipientLabel = useMemo(() => {
    if (tonRecipientType === "wallet") {
      const w = linkedWallets.find(w => w.wallet_address === tonSelectedWallet);
      return w?.wallet_name || "Linked Wallet";
    }
    if (tonRecipientType === "goodies") {
      const g = otherGoodiesWallets.find(g => g.address === tonSelectedGoodies);
      return g?.telegramFirstName || (g?.telegramUsername ? `@${g.telegramUsername}` : "Goodies Account");
    }
    return "External Address";
  }, [tonRecipientType, tonSelectedWallet, tonSelectedGoodies, linkedWallets, otherGoodiesWallets]);

  const tier: SubscriptionTier = isPro ? "pro" : "free";
  const serviceFee = calculateTonTransferFee(tonAmount || "0", tier);
  const serviceFeeNum = parseFloat(serviceFee);
  const amountNum = parseFloat(tonAmount || "0");
  const totalDeducted = amountNum + serviceFeeNum;
  const amountUsd = formatUsdValue?.(amountNum);
  const totalUsd = formatUsdValue?.(totalDeducted);

  const displayName =
    wallet.telegramFirstName ||
    (wallet.telegramUsername ? `@${wallet.telegramUsername}` : "Goodies User");

  return (
    <div className="space-y-4 py-4">
      <div className="rounded-lg border border-border overflow-hidden">
        <div className="p-3 border-b border-border">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">From</p>
          <p className="text-sm font-medium">{displayName}</p>
          {wallet.address && (
            <p className="text-xs font-mono text-muted-foreground">{shortenFriendlyAddress(wallet.address)}</p>
          )}
        </div>
        <div className="p-3 border-b border-border">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">To</p>
          <p className="text-sm font-medium">{recipientLabel}</p>
          <p className="text-xs font-mono text-muted-foreground">{shortenFriendlyAddress(recipientAddr, 8, 6)}</p>
        </div>
        <div className="p-3 border-b border-border">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">Amount</p>
          <p className="text-lg font-semibold">{amountNum.toFixed(4)} TON</p>
          {amountUsd && <p className="text-xs text-muted-foreground">≈ {amountUsd}</p>}
        </div>
        <div className="p-3 border-b border-border bg-muted/20">
          <div className="flex justify-between items-center">
            <p className="text-xs text-muted-foreground">Service Fee</p>
            <p className="text-xs font-medium">{serviceFeeNum > 0 ? `${serviceFeeNum.toFixed(4)} TON` : "Free"}</p>
          </div>
          <div className="flex justify-between items-center mt-1">
            <p className="text-xs text-muted-foreground">Network Fee</p>
            <p className="text-xs font-medium text-muted-foreground">~0.005 TON</p>
          </div>
        </div>
        <div className="p-3 bg-muted/30">
          <div className="flex justify-between items-center">
            <p className="text-sm font-medium">Total</p>
            <div className="text-right">
              <p className="text-sm font-semibold">{totalDeducted.toFixed(4)} TON</p>
              {totalUsd && <p className="text-[10px] text-muted-foreground">≈ {totalUsd}</p>}
            </div>
          </div>
        </div>
      </div>

      {tonComment && (
        <div className="p-2.5 rounded-lg bg-muted/20 border border-border">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-0.5">Comment</p>
          <p className="text-xs">{tonComment}</p>
        </div>
      )}

      <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/20">
        <p className="text-xs text-destructive">
          ⚠️ Please verify the recipient address and amount carefully. Transactions cannot be reversed.
        </p>
      </div>

      <Button onClick={onConfirm} className="w-full glow-effect" disabled={hasActiveActions && !isPro}>
        <ShieldCheck className="h-4 w-4 mr-2" />
        Confirm & Send {amountNum.toFixed(4)} TON
      </Button>
    </div>
  );
}

/* ─── Send NFT Form (Step 1) ─────────────────────────────────────── */

interface SendNftFormProps {
  selectedNfts: GoodiesNftAsset[];
  nftRecipientType: "wallet" | "goodies" | "address";
  setNftRecipientType: (v: "wallet" | "goodies" | "address") => void;
  nftSelectedWallet: string;
  setNftSelectedWallet: (v: string) => void;
  nftSelectedGoodies: string;
  setNftSelectedGoodies: (v: string) => void;
  nftRecipientAddress: string;
  setNftRecipientAddress: (v: string) => void;
  linkedWallets: WalletData[];
  otherGoodiesWallets: GoodiesWallet[];
  hasActiveActions: boolean;
  isPro: boolean;
  onContinue: () => void;
}

function SendNftForm({
  selectedNfts,
  nftRecipientType,
  setNftRecipientType,
  nftSelectedWallet,
  setNftSelectedWallet,
  nftSelectedGoodies,
  setNftSelectedGoodies,
  nftRecipientAddress,
  setNftRecipientAddress,
  linkedWallets,
  otherGoodiesWallets,
  hasActiveActions,
  isPro,
  onContinue,
}: SendNftFormProps) {
  const canContinue =
    !(nftRecipientType === "wallet" && !nftSelectedWallet) &&
    !(nftRecipientType === "goodies" && !nftSelectedGoodies) &&
    !(nftRecipientType === "address" && !nftRecipientAddress) &&
    !(hasActiveActions && !isPro);

  return (
    <div className="space-y-4 py-4">
      {/* NFT preview */}
      <div className="p-3 rounded-lg bg-muted/30 border border-border">
        <p className="text-xs text-muted-foreground mb-2">Selected NFTs ({selectedNfts.length})</p>
        <div className="flex gap-2 flex-wrap">
          {selectedNfts.slice(0, 6).map(nft => (
            <div key={nft.id} className="w-10 h-10 rounded overflow-hidden bg-muted">
              {nft.image ? (
                <img src={nft.image as string} alt={nft.name as string || "NFT"} className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full flex items-center justify-center">
                  <ImageIcon className="h-4 w-4 text-muted-foreground" />
                </div>
              )}
            </div>
          ))}
          {selectedNfts.length > 6 && (
            <div className="w-10 h-10 rounded bg-muted flex items-center justify-center text-xs text-muted-foreground">
              +{selectedNfts.length - 6}
            </div>
          )}
        </div>
      </div>

      <RecipientSelector
        recipientType={nftRecipientType}
        setRecipientType={setNftRecipientType}
        selectedWallet={nftSelectedWallet}
        setSelectedWallet={setNftSelectedWallet}
        selectedGoodies={nftSelectedGoodies}
        setSelectedGoodies={setNftSelectedGoodies}
        recipientAddress={nftRecipientAddress}
        setRecipientAddress={setNftRecipientAddress}
        linkedWallets={linkedWallets}
        otherGoodiesWallets={otherGoodiesWallets}
      />

      <Button onClick={onContinue} className="w-full glow-effect" disabled={!canContinue}>
        Continue
      </Button>
    </div>
  );
}

/* ─── Send NFT Confirmation (Step 2) ──────────────────────────────── */

function SendNftConfirmation({
  wallet,
  selectedNfts,
  nftRecipientType,
  nftSelectedWallet,
  nftSelectedGoodies,
  nftRecipientAddress,
  linkedWallets,
  otherGoodiesWallets,
  hasActiveActions,
  isPro,
  isEnqueuing,
  enqueueProgress,
  enqueueTotal,
  onConfirm,
}: {
  wallet: GoodiesWallet;
  selectedNfts: GoodiesNftAsset[];
  nftRecipientType: "wallet" | "goodies" | "address";
  nftSelectedWallet: string;
  nftSelectedGoodies: string;
  nftRecipientAddress: string;
  linkedWallets: WalletData[];
  otherGoodiesWallets: GoodiesWallet[];
  hasActiveActions: boolean;
  isPro: boolean;
  isEnqueuing?: boolean;
  enqueueProgress?: number;
  enqueueTotal?: number;
  onConfirm: () => void;
  onBack: () => void;
}) {
  const recipientAddr =
    nftRecipientType === "wallet" ? nftSelectedWallet :
    nftRecipientType === "goodies" ? nftSelectedGoodies :
    nftRecipientAddress;

  const recipientLabel = useMemo(() => {
    if (nftRecipientType === "wallet") {
      const w = linkedWallets.find(w => w.wallet_address === nftSelectedWallet);
      return w?.wallet_name || "Linked Wallet";
    }
    if (nftRecipientType === "goodies") {
      const g = otherGoodiesWallets.find(g => g.address === nftSelectedGoodies);
      return g?.telegramFirstName || (g?.telegramUsername ? `@${g.telegramUsername}` : "Goodies Account");
    }
    return "External Address";
  }, [nftRecipientType, nftSelectedWallet, nftSelectedGoodies, linkedWallets, otherGoodiesWallets]);

  const displayName =
    wallet.telegramFirstName ||
    (wallet.telegramUsername ? `@${wallet.telegramUsername}` : "Goodies User");

  return (
    <div className="space-y-4 py-4">
      <div className="rounded-lg border border-border overflow-hidden">
        <div className="p-3 border-b border-border">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">From</p>
          <p className="text-sm font-medium">{displayName}</p>
          {wallet.address && (
            <p className="text-xs font-mono text-muted-foreground">{shortenFriendlyAddress(wallet.address)}</p>
          )}
        </div>
        <div className="p-3 border-b border-border">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">To</p>
          <p className="text-sm font-medium">{recipientLabel}</p>
          <p className="text-xs font-mono text-muted-foreground">{shortenFriendlyAddress(recipientAddr, 8, 6)}</p>
        </div>
        <div className="p-3 border-b border-border">
          <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-2">NFTs ({selectedNfts.length})</p>
          <div className="flex gap-2 flex-wrap">
            {selectedNfts.map(nft => (
              <div key={nft.id} className="flex items-center gap-1.5 bg-muted/30 rounded px-1.5 py-1">
                {nft.image ? (
                  <img src={nft.image as string} alt="" className="w-6 h-6 rounded object-cover" />
                ) : (
                  <div className="w-6 h-6 rounded bg-muted flex items-center justify-center">
                    <ImageIcon className="h-3 w-3 text-muted-foreground" />
                  </div>
                )}
                <span className="text-[10px] max-w-[80px] truncate">{nft.name as string || "NFT"}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/20">
        <p className="text-xs text-destructive">
          ⚠️ Please verify the recipient address carefully. NFT transfers cannot be reversed.
        </p>
      </div>

      <Button onClick={onConfirm} className="w-full glow-effect" disabled={(hasActiveActions && !isPro) || isEnqueuing}>
        {isEnqueuing ? (
          <>
            <Loader2 className="h-4 w-4 mr-2 animate-spin" />
            Building queue... {enqueueProgress}/{enqueueTotal}
          </>
        ) : (
          <>
            <ShieldCheck className="h-4 w-4 mr-2" />
            Confirm & Send {selectedNfts.length} NFT{selectedNfts.length !== 1 ? "s" : ""}
          </>
        )}
      </Button>
    </div>
  );
}
