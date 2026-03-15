import React, { useState, useMemo, useEffect, useRef } from "react";
import { friendlyError } from "@/lib/friendlyErrors";
import { motion, AnimatePresence } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CopyableAddress } from "@/components/ui/copyable-address";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Wallet,
  Image as ImageIcon,
  Send,
  Check,
  X,
  Sparkles,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Link,
  Unlink,
  Coins,
  Info,
  Star,
  Eye,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import type { WalletData, NFTData, WalletBalance } from "./types";
import { useTonConnect } from "@/hooks/useTonConnect";
import { useSubscription } from "@/hooks/useSubscription";
import { useWalletSessions } from "@/hooks/useWalletSessions";
import {
  calculateTonTransferFee,
  calculateNftTransferFee,
  calculateEffectiveFee,
  getTonTransferFeeInfo,
  getNftTransferFeeInfo,
  MIN_TON_TRANSFER_AMOUNT,
} from "@/lib/ton/serviceFee";
import { addressesEqual } from "@/lib/ton/nftTransfer";
import { shortenFriendlyAddress, toFriendlyAddress } from "@/lib/ton/address";
import { usePasskeyGuard } from "@/hooks/usePasskeyGuard";
import { useAuth } from "@/hooks/useAuth";
import { PasskeyVerifyDialog } from "@/components/settings/PasskeyVerifyDialog";
import { UpgradeProDialog } from "@/components/subscription/UpgradeProDialog";
import { GracePeriodOverlay } from "@/components/subscription/GracePeriodOverlay";
import { BatchProgressStepper, createBatchStepperState, updateBatchStatus, type BatchStepperState } from "@/components/wallets/BatchProgressStepper";
import type { CollectionStats } from "@/hooks/useLatestFloorPrices";
import { sortNftsByMarketplaceAndCollection, getUniqueMarketplaces, getUniqueCollections } from "@/lib/nftSort";
import { NftCollectionFilters } from "@/components/wallets/NftCollectionFilters";

const walletAddressSchema = z
  .string()
  .min(48, "TON address must be at least 48 characters")
  .max(66, "TON address is too long");

interface GoodiesWalletRef {
  telegramAccountId: string;
  address: string | null;
  displayName: string;
}

interface WalletCardProps {
  wallet: WalletData;
  balance?: WalletBalance;
  nfts: NFTData[];
  allWallets: WalletData[];
  isNftNew: (nft: NFTData) => boolean;
  formatUsdValue?: (tonAmount: number) => string | null;
  isSelected?: boolean;
  onSelect?: () => void;
  isTrackedWallet?: boolean;
  onToggleFavourite?: (walletId: string, isFavourite: boolean) => void;
  onSyncAssets?: () => void;
  /** Set of wallet IDs that are excess during grace period */
  gracePeriodExcessIds?: Set<string>;
  gracePeriodEndsAt?: string | null;
  onSetPrimary?: (walletId: string) => void;
  onRenew?: () => void;
  /** Get floor price for a collection address (Pro feature) */
  getFloorPrice?: (collectionAddress: string) => number | undefined;
  /** Collection stats map for marketplace grouping */
  collectionStats?: Map<string, CollectionStats>;
  /** Optional drag handle element rendered inside the card */
  dragHandle?: React.ReactNode;
  /** Returns true when a drag is in progress — card click should be suppressed */
  shouldSuppressClick?: () => boolean;
  /** When true, uses a plain div wrapper to avoid animation conflicts with Reorder.Item */
  inDragContext?: boolean;
  /** Goodies wallets for recipient selection */
  goodiesWallets?: GoodiesWalletRef[];
  /** Called after a successful transfer with the recipient address for cross-refresh */
  onTransferComplete?: (recipientAddress: string) => void;
  /** Optimistically remove NFTs from local state after successful send */
  onRemoveNfts?: (nftAddresses: string[]) => void;
  /** Whether wallet assets are currently being synced */
  isSyncing?: boolean;
}

export function WalletCard({
  wallet,
  balance,
  nfts,
  allWallets,
  isNftNew,
  formatUsdValue,
  isSelected = false,
  onSelect,
  isTrackedWallet = false,
  onToggleFavourite,
  onSyncAssets,
  gracePeriodExcessIds,
  gracePeriodEndsAt,
  onSetPrimary,
  onRenew,
  getFloorPrice,
  collectionStats,
  dragHandle,
  shouldSuppressClick,
  inDragContext = false,
  goodiesWallets = [],
  onTransferComplete,
  onRemoveNfts,
  isSyncing = false,
}: WalletCardProps) {
  const { user } = useAuth();
  const [isExpanded, setIsExpanded] = useState(false);
  const [selectedNFTs, setSelectedNFTs] = useState<string[]>([]);
  const [isSendDialogOpen, setIsSendDialogOpen] = useState(false);
  const [recipientType, setRecipientType] = useState<"wallet" | "goodies" | "address">("wallet");
  const [selectedRecipientWallet, setSelectedRecipientWallet] = useState<string>("");
  const [selectedRecipientGoodies, setSelectedRecipientGoodies] = useState<string>("");
  const [recipientAddress, setRecipientAddress] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [sendProgress, setSendProgress] = useState<{ completed: number; total: number } | null>(null);
  const [batchStepper, setBatchStepper] = useState<BatchStepperState | null>(null);
  const [upgradeDialogOpen, setUpgradeDialogOpen] = useState(false);

  // NFT pagination & marketplace filter
  const CARD_NFTS_PER_PAGE = 24;
  const [cardNftPage, setCardNftPage] = useState(0);
  const [marketplaceFilter, setMarketplaceFilter] = useState<string[]>([]);
  const [collectionFilter, setCollectionFilter] = useState<string[]>([]);

  // Sort and filter NFTs
  const sortedNfts = useMemo(
    () => sortNftsByMarketplaceAndCollection(nfts, collectionStats, marketplaceFilter.length > 0 ? marketplaceFilter : undefined, collectionFilter.length > 0 ? collectionFilter : undefined),
    [nfts, collectionStats, marketplaceFilter, collectionFilter]
  );
  const marketplaces = useMemo(
    () => getUniqueMarketplaces(nfts, collectionStats),
    [nfts, collectionStats]
  );
  const collections = useMemo(
    () => getUniqueCollections(nfts, collectionStats),
    [nfts, collectionStats]
  );

  const totalCardNftPages = Math.max(1, Math.ceil(sortedNfts.length / CARD_NFTS_PER_PAGE));
  const clampedCardPage = Math.min(cardNftPage, totalCardNftPages - 1);
  if (clampedCardPage !== cardNftPage) setCardNftPage(clampedCardPage);
  const paginatedCardNfts = sortedNfts.slice(clampedCardPage * CARD_NFTS_PER_PAGE, (clampedCardPage + 1) * CARD_NFTS_PER_PAGE);

  // TON Transfer state
  const [isSendTonDialogOpen, setIsSendTonDialogOpen] = useState(false);
  const [tonAmount, setTonAmount] = useState("");
  const [tonRecipientType, setTonRecipientType] = useState<"wallet" | "goodies" | "address">("wallet");
  const [tonSelectedRecipientWallet, setTonSelectedRecipientWallet] = useState<string>("");
  const [tonSelectedGoodiesAccount, setTonSelectedGoodiesAccount] = useState<string>("");
  const [tonRecipientAddress, setTonRecipientAddress] = useState("");
  const [tonComment, setTonComment] = useState("");
  const [isSendingTon, setIsSendingTon] = useState(false);
  const [showUsd, setShowUsd] = useState(false);
  const [showNftUsd, setShowNftUsd] = useState(false);

  const { 
    connectWallet,
    connectedAddress,
    isConnected: isUIConnected,
    sendNFTsBatch,
    sendTON,
    isWalletConnectedToTonConnect,
  } = useTonConnect();

  const { isConnected: isSessionConnected, captureSession } = useWalletSessions();

  const { tier: subscriptionTier, lifetimeZeroFees, serviceFeeCreditTon } = useSubscription();
  const { setNavigationLock } = useAuth();

  const {
    isDialogOpen: isPasskeyDialogOpen,
    requestAccess,
    closeDialog: closePasskeyDialog,
    handleVerify: handlePasskeyVerify,
  } = usePasskeyGuard();

  // --- Reconnect flow: capture session after TonConnect modal approval ---
  const [isReconnecting, setIsReconnecting] = useState(false);
  const reconnectingRef = useRef(false);

  useEffect(() => {
    if (!reconnectingRef.current) return;
    if (!isUIConnected || !connectedAddress) return;

    // The user just approved a reconnection — capture the session
    reconnectingRef.current = false;
    setIsReconnecting(false);

    captureSession(connectedAddress).then((ok) => {
      if (ok) {
        toast.success("Wallet reconnected!");
      } else {
        toast.error("Failed to capture wallet session");
      }
    });
  }, [isUIConnected, connectedAddress, captureSession]);

  const handleReconnect = (e: React.MouseEvent) => {
    e.stopPropagation();
    reconnectingRef.current = true;
    setIsReconnecting(true);
    connectWallet();
  };
  // ---

  const usdValue = balance?.balance && formatUsdValue ? formatUsdValue(balance.balance) : null;
  
  // Calculate fees for display
  const tonFeePercentage = getTonTransferFeeInfo(subscriptionTier);
  const nftFeePerItem = getNftTransferFeeInfo(subscriptionTier);
  
  const calculatedTonFee = useMemo(() => {
    if (!tonAmount || isNaN(parseFloat(tonAmount))) return { raw: "0", effective: "0", creditUsed: 0 };
    const raw = calculateTonTransferFee(tonAmount, subscriptionTier);
    const { effectiveFee, creditUsed } = calculateEffectiveFee(raw, { lifetimeZeroFees, serviceFeeCreditTon }, "ton");
    return { raw, effective: effectiveFee, creditUsed };
  }, [tonAmount, subscriptionTier, lifetimeZeroFees, serviceFeeCreditTon]);

  const calculatedNftFee = useMemo(() => {
    const raw = calculateNftTransferFee(selectedNFTs.length, subscriptionTier);
    const { effectiveFee, creditUsed } = calculateEffectiveFee(raw, { lifetimeZeroFees, serviceFeeCreditTon }, "nft");
    return { raw, effective: effectiveFee, creditUsed };
  }, [selectedNFTs.length, subscriptionTier, lifetimeZeroFees, serviceFeeCreditTon]);
  
  // Filter out current wallet and tracked wallets from recipient options
  const isThisExcess = gracePeriodExcessIds?.has(wallet.id) ?? false;
  
  // Filter out current wallet, tracked wallets, and grace-period-excess wallets from recipient options
  const otherWallets = allWallets.filter(w => 
    w.id !== wallet.id && 
    w.connection_type === "linked" && 
    !(gracePeriodExcessIds?.has(w.id))
  );
  
  // Check if THIS wallet is connected via session manager OR UI provider
  const isThisWalletConnected = isSessionConnected(wallet.wallet_address) || isWalletConnectedToTonConnect(wallet.wallet_address);

  // Auto-capture: if this wallet is connected via the UI provider but has no
  // per-wallet session, transparently capture it so the send flow always uses
  // the consistent session-manager path (direct wallet-app opening, no modal).
  useEffect(() => {
    if (isTrackedWallet) return;
    if (!isUIConnected || !connectedAddress) return;
    if (isSessionConnected(wallet.wallet_address)) return;

    try {
      if (addressesEqual(connectedAddress, wallet.wallet_address)) {
        console.log("[WalletCard] Auto-capturing session for", wallet.wallet_address);
        captureSession(connectedAddress);
      }
    } catch {
      // ignore comparison errors
    }
  }, [isUIConnected, connectedAddress, wallet.wallet_address, isSessionConnected, captureSession, isTrackedWallet]);

  const toggleNFTSelection = (nftId: string) => {
    setSelectedNFTs((prev) => {
      if (prev.includes(nftId)) {
        return prev.filter((id) => id !== nftId);
      }
      // Free tier: max 1 NFT selected at a time
      if (subscriptionTier !== "pro" && prev.length >= 1) {
        setUpgradeDialogOpen(true);
        return prev;
      }
      return [...prev, nftId];
    });
  };

  const handleOpenSendDialog = () => {
    if (selectedNFTs.length === 0) {
      toast.error("Select at least one NFT to send");
      return;
    }
    requestAccess(() => setIsSendDialogOpen(true));
  };

  const handleOpenSendTonDialog = () => {
    requestAccess(() => setIsSendTonDialogOpen(true));
  };

  const getRecipientAddress = (): string | null => {
    if (recipientType === "wallet") {
      const selectedWallet = otherWallets.find(w => w.id === selectedRecipientWallet);
      return selectedWallet?.wallet_address || null;
    }
    if (recipientType === "goodies") {
      const selectedGoodies = goodiesWallets.find(g => g.telegramAccountId === selectedRecipientGoodies);
      return selectedGoodies?.address || null;
    }
    return recipientAddress || null;
  };

  const handleSendNFTs = async () => {
    const recipient = getRecipientAddress();
    
    if (!recipient) {
      toast.error("Please select or enter a recipient address");
      return;
    }

    if (recipientType === "address") {
      const validation = walletAddressSchema.safeParse(recipient);
      if (!validation.success) {
        toast.error(validation.error.errors[0].message);
        return;
      }
    }

    // Check if this wallet is connected to TON Connect
    if (!isThisWalletConnected) {
      toast.error("Please connect this wallet with TON Connect first");
      return;
    }

    setIsSending(true);
    setNavigationLock(true);
    setSendProgress({ completed: 0, total: selectedNFTs.length });

    const totalBatches = Math.ceil(selectedNFTs.length / 3);
    if (totalBatches > 1) {
      setBatchStepper(createBatchStepperState(selectedNFTs.length, 3));
    } else {
      setBatchStepper(null);
    }

    try {
      // Build transfer params for each selected NFT
      const selectedNftItems = nfts.filter(nft => selectedNFTs.includes(nft.id));
      const transfers = selectedNftItems.map(nft => ({
        nftAddress: nft.address,
        recipientAddress: recipient,
      }));

      // Execute batch transfer with progress tracking and service fee
      const result = await sendNFTsBatch(
        transfers, 
        (completed, total) => {
          setSendProgress({ completed, total });
        },
        {
          subscriptionTier,
          fromWalletAddress: wallet.wallet_address,
          onBatchStatus: (batchIndex, status, total) => {
            setBatchStepper(prev => prev ? updateBatchStatus(prev, batchIndex, status) : prev);
          },
          userId: user?.id,
          walletId: wallet.id,
          nftDetails: selectedNftItems.map((nft) => ({
            address: nft.address,
            name: nft.name,
            image: nft.image,
            collection: nft.collection,
          })),
          lifetimeZeroFees,
          serviceFeeCreditTon,
        }
      );

      if (result.success) {
        const selectedNftNames = selectedNftItems
          .map(nft => nft.name)
          .slice(0, 3)
          .join(", ");
        
        const moreCount = selectedNFTs.length > 3 ? ` and ${selectedNFTs.length - 3} more` : "";

        const friendlyRecipient = toFriendlyAddress(recipient);
        toast.success(
          `Successfully sent ${selectedNftNames}${moreCount} to ${friendlyRecipient.slice(0, 8)}...${friendlyRecipient.slice(-6)}`
        );

        // Reset state
        setSelectedNFTs([]);
        setIsSendDialogOpen(false);
        setRecipientAddress("");
        setSelectedRecipientWallet("");
        setSelectedRecipientGoodies("");
        
        // Optimistically remove sent NFTs from UI
        onRemoveNfts?.(selectedNftItems.map(n => n.address));

        // Re-sync wallets to update balances and assets
        onSyncAssets?.();
        onTransferComplete?.(recipient);
      } else if (result.successCount > 0) {
        toast.warning(`Sent ${result.successCount} of ${result.successCount + result.failCount} NFTs. Some transfers failed.`);
        // Optimistically remove successfully sent NFTs
        const successAddrs = result.results?.filter(r => !r.error).map(r => r.nftAddress).filter(Boolean) as string[];
        if (successAddrs?.length) onRemoveNfts?.(successAddrs);
        setSelectedNFTs([]);
        setIsSendDialogOpen(false);
        
        // Re-sync wallets even on partial success
        onSyncAssets?.();
        onTransferComplete?.(recipient);
      } else {
        // Check if there are any error details in results
        const firstError = result.results?.find(r => r.error)?.error;
        if (firstError) {
          console.error("Transfer error details:", firstError);
          toast.error(friendlyError(firstError, "Transfer failed. Please check your wallet connection."));
        } else {
          toast.error("Failed to send NFTs. Please check your wallet connection.");
        }
      }
    } catch (error) {
      console.error("Send NFTs error:", error);
      toast.error(friendlyError(error, "Failed to send NFTs. Please try again."));
    } finally {
      setIsSending(false);
      setNavigationLock(false);
      setSendProgress(null);
      setBatchStepper(null);
    }
  };

  const clearSelection = () => {
    setSelectedNFTs([]);
  };

  const getTonRecipientAddress = (): string | null => {
    if (tonRecipientType === "wallet") {
      const selectedWallet = otherWallets.find(w => w.id === tonSelectedRecipientWallet);
      return selectedWallet?.wallet_address || null;
    }
    if (tonRecipientType === "goodies") {
      const selectedGoodies = goodiesWallets.find(g => g.telegramAccountId === tonSelectedGoodiesAccount);
      return selectedGoodies?.address || null;
    }
    return tonRecipientAddress || null;
  };

  const handleSendTon = async () => {
    const recipient = getTonRecipientAddress();
    
    if (!recipient) {
      toast.error("Please select or enter a recipient address");
      return;
    }

    if (tonRecipientType === "address") {
      const validation = walletAddressSchema.safeParse(recipient);
      if (!validation.success) {
        toast.error(validation.error.errors[0].message);
        return;
      }
    }

    const amountNum = parseFloat(tonAmount);
    if (isNaN(amountNum) || amountNum <= 0) {
      toast.error("Please enter a valid amount");
      return;
    }

    if (amountNum < MIN_TON_TRANSFER_AMOUNT) {
      toast.error(`Minimum transfer amount is ${MIN_TON_TRANSFER_AMOUNT} TON`);
      return;
    }

    if (balance && amountNum > balance.balance) {
      toast.error("Insufficient balance");
      return;
    }

    // Debug: log connection state
    const sessionConnected = isSessionConnected(wallet.wallet_address);
    const tonConnectConnected = isWalletConnectedToTonConnect(wallet.wallet_address);
    console.log("[handleSendTon] Connection check:", {
      walletAddress: wallet.wallet_address,
      sessionConnected,
      tonConnectConnected,
      isThisWalletConnected,
      connectedAddress,
      isUIConnected,
    });

    if (!isThisWalletConnected) {
      toast.error("Please connect this wallet with TON Connect first");
      return;
    }

    setIsSendingTon(true);
    setNavigationLock(true);

    try {
      const result = await sendTON({
        recipientAddress: recipient,
        amount: tonAmount,
        comment: tonComment || undefined,
        subscriptionTier,
        fromWalletAddress: wallet.wallet_address,
        userId: user?.id,
        walletId: wallet.id,
        lifetimeZeroFees,
        serviceFeeCreditTon,
      });

      if (result) {
        const friendlyRecipient = toFriendlyAddress(recipient);
        toast.success(
          `Successfully sent ${tonAmount} TON to ${friendlyRecipient.slice(0, 8)}...${friendlyRecipient.slice(-6)}`
        );

        // Reset state
        setTonAmount("");
        setTonComment("");
        setTonRecipientAddress("");
        setTonSelectedRecipientWallet("");
        setIsSendTonDialogOpen(false);
        
        // Re-sync wallets to update balances
        onSyncAssets?.();
        onTransferComplete?.(recipient);
      }
    } catch (error) {
      console.error("Send TON error:", error);
      const errorMessage = error instanceof Error ? error.message : "Unknown error";
      toast.error(`Failed to send TON: ${errorMessage}`);
    } finally {
      setIsSendingTon(false);
      setNavigationLock(false);
    }
  };

  const handleCardClick = () => {
    if (shouldSuppressClick?.()) return;
    if (onSelect) {
      onSelect();
    }
    setIsExpanded(!isExpanded);
  };

  const cardClassName = `glass-card rounded-xl overflow-hidden relative ${isThisExcess ? "pointer-events-none" : ""}`;

  const cardContent = (
    <>
      {isThisExcess && <GracePeriodOverlay gracePeriodEndsAt={gracePeriodEndsAt ?? null} onRenew={onRenew} />}
      {/* Wallet Header - Clickable */}
      <div
        className={`p-3 sm:p-4 ${dragHandle ? "pl-1 sm:pl-2" : ""} flex items-center space-x-3 sm:space-x-4 cursor-pointer transition-colors ${
          isSelected ? "bg-primary/10" : "hover:bg-muted/30"
        } ${isThisExcess ? "blur-sm select-none" : ""}`}
        onClick={handleCardClick}
      >
        {dragHandle}
        <div className={`w-10 h-10 sm:w-12 sm:h-12 rounded-xl flex items-center justify-center flex-shrink-0 ${
          isTrackedWallet 
            ? "bg-muted/50" 
            : "bg-gradient-to-br from-primary to-accent"
        }`}>
          {isTrackedWallet ? (
            <Eye className="h-6 w-6 text-muted-foreground" />
          ) : (
            <Wallet className="h-6 w-6 text-primary-foreground" />
          )}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="font-medium truncate max-w-[120px] sm:max-w-none">
              {wallet.wallet_name || `Wallet ${wallet.wallet_address.slice(0, 8)}...`}
            </p>
            {!isTrackedWallet && wallet.is_primary && (
              <span className="px-2 py-0.5 rounded-full bg-primary/20 text-primary text-xs font-medium flex-shrink-0">
                Primary
              </span>
            )}
            {!isTrackedWallet && isThisWalletConnected ? (
              <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4 bg-accent/20 text-accent-foreground border-accent/30 flex-shrink-0 hidden sm:inline-flex">
                <Link className="h-2.5 w-2.5 mr-0.5" />
                Connected
              </Badge>
            ) : !isTrackedWallet && !isThisWalletConnected ? (
              <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4 bg-muted text-muted-foreground flex-shrink-0 hidden sm:inline-flex">
                <Unlink className="h-2.5 w-2.5 mr-0.5" />
                Not linked
              </Badge>
            ) : null}
          </div>
          <CopyableAddress address={wallet.wallet_address} className="text-sm" />
        </div>
        <div className="text-right ml-2 flex-shrink-0 min-w-0">
          <div className="flex items-center justify-end gap-1.5">
            {isSyncing && (
              <RefreshCw className="h-3 w-3 animate-spin text-muted-foreground" />
            )}
            {usdValue ? (
              <p
                className="font-semibold cursor-pointer select-none text-sm sm:text-base whitespace-nowrap"
                onClick={(e) => { e.stopPropagation(); setShowUsd(prev => !prev); }}
              >
                {showUsd ? usdValue : `${(balance?.balance || 0).toFixed(2)} TON`}
              </p>
            ) : (
              <p className="font-semibold text-sm sm:text-base whitespace-nowrap">
                {(balance?.balance || 0).toFixed(2)} TON
              </p>
            )}
          </div>
          <p className="text-[10px] sm:text-xs text-muted-foreground whitespace-nowrap">
            {balance?.nftCount ?? nfts.length} NFTs
          </p>
          {getFloorPrice && (() => {
              let total = 0;
              nfts.forEach(nft => {
                if (nft.collectionAddress) {
                  const fp = getFloorPrice(nft.collectionAddress);
                  if (fp) total += fp;
                }
              });
              if (total <= 0) return null;
              const nftUsd = formatUsdValue ? formatUsdValue(total) : null;
              return nftUsd ? (
                <p
                  className="text-[10px] sm:text-xs text-primary/80 font-medium cursor-pointer select-none whitespace-nowrap"
                  onClick={(e) => { e.stopPropagation(); setShowNftUsd(prev => !prev); }}
                >
                  {showNftUsd ? `≈ ${nftUsd}` : `≈ ${total.toFixed(2)} TON`}
                </p>
              ) : (
                <p className="text-[10px] sm:text-xs text-primary/80 font-medium whitespace-nowrap">≈ {total.toFixed(2)} TON</p>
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

      {/* Expandable NFT Collection */}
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
              {/* Collection Header */}
              <div className="p-3 border-b border-border bg-muted/20">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <h4 className="font-medium text-sm flex items-center space-x-2">
                      <ImageIcon className="h-4 w-4" />
                      <span>{isTrackedWallet ? "Collection" : "Your Collection"}</span>
                    </h4>
                    {!isTrackedWallet && (
                      <NftCollectionFilters
                        marketplaces={marketplaces}
                        collections={collections}
                        selectedMarketplaces={marketplaceFilter}
                        selectedCollections={collectionFilter}
                        onMarketplacesChange={(v) => { setMarketplaceFilter(v); setCardNftPage(0); }}
                        onCollectionsChange={(v) => { setCollectionFilter(v); setCardNftPage(0); }}
                      />
                    )}
                  </div>
                  {!isTrackedWallet && (
                    <AnimatePresence>
                      {selectedNFTs.length > 0 && (
                        <motion.div
                          initial={{ opacity: 0, scale: 0.9 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.9 }}
                          className="flex items-center space-x-2"
                        >
                          <span className="text-xs text-muted-foreground">
                            {selectedNFTs.length} selected
                          </span>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6"
                            onClick={(e) => {
                              e.stopPropagation();
                              clearSelection();
                            }}
                          >
                            <X className="h-3 w-3" />
                          </Button>
                          <Button
                            size="sm"
                            className="h-6 text-xs glow-effect"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleOpenSendDialog();
                            }}
                          >
                            <Send className="h-3 w-3 mr-1" />
                            Send
                          </Button>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  )}
                </div>
              </div>

              {/* NFT Grid */}
              <div className="p-3">
                {nfts.length === 0 ? (
                  <div className="py-3 text-center">
                    <p className="text-xs text-muted-foreground">
                      No NFTs in this wallet
                    </p>
                  </div>
                 ) : (
                  <>
                    <div className="grid grid-cols-4 md:grid-cols-6 gap-2">
                      {paginatedCardNfts.map((nft) => {
                        const isNftSelected = !isTrackedWallet && selectedNFTs.includes(nft.id);
                        const isNew = isNftNew(nft);
                        const canSelect = !isTrackedWallet;
                        return (
                          <motion.div
                            key={nft.id}
                            initial={{ opacity: 0, scale: 0.9 }}
                            animate={{ opacity: 1, scale: 1 }}
                            className={`relative p-1.5 rounded-lg transition-all ${
                              canSelect ? "cursor-pointer" : ""
                            } ${
                              isNftSelected
                                ? "ring-2 ring-primary bg-primary/10"
                                : canSelect ? "hover:bg-muted/50" : ""
                            }`}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (canSelect) {
                                toggleNFTSelection(nft.id);
                              }
                            }}
                          >
                            <div className="relative aspect-square rounded-md overflow-hidden bg-gradient-to-br from-primary/20 to-accent/20">
                              {nft.image ? (
                                <img
                                  src={nft.image}
                                  alt={nft.name}
                                  className="w-full h-full object-cover"
                                  loading="lazy"
                                />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center">
                                  <ImageIcon className="h-5 w-5 text-muted-foreground" />
                                </div>
                              )}

                              {canSelect && (
                                <div
                                  className={`absolute top-1 right-1 w-4 h-4 rounded-full border-2 flex items-center justify-center transition-all ${
                                    isNftSelected
                                      ? "bg-primary border-primary"
                                      : "border-white/50 bg-black/30"
                                  }`}
                                >
                                  {isNftSelected && (
                                    <Check className="h-2 w-2 text-primary-foreground" />
                                  )}
                                </div>
                              )}

                              {isNew && (
                                <Badge
                                  variant="default"
                                  className="absolute top-1 left-1 text-[8px] px-1 py-0 h-3 bg-accent text-accent-foreground"
                                >
                                  <Sparkles className="h-2 w-2" />
                                </Badge>
                              )}
                            </div>
                            <p className="text-[10px] font-medium mt-1 px-0.5 leading-tight break-words">
                              {nft.name}
                            </p>
                            {getFloorPrice && nft.collectionAddress && (() => {
                              const fp = getFloorPrice(nft.collectionAddress);
                              return fp ? (
                                <p className="text-[9px] text-primary/70 px-0.5">{fp.toFixed(2)} TON</p>
                              ) : null;
                            })()}
                          </motion.div>
                        );
                      })}
                    </div>

                    {/* Pagination controls */}
                    {totalCardNftPages > 1 && (
                      <div className="flex items-center justify-center gap-2 mt-2 pb-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6"
                          disabled={clampedCardPage === 0}
                          onClick={(e) => { e.stopPropagation(); setCardNftPage((p) => Math.max(0, p - 1)); }}
                        >
                          <ChevronLeft className="h-3.5 w-3.5" />
                        </Button>
                        <span className="text-[10px] text-muted-foreground">
                          {clampedCardPage + 1} / {totalCardNftPages}
                        </span>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6"
                          disabled={clampedCardPage >= totalCardNftPages - 1}
                          onClick={(e) => { e.stopPropagation(); setCardNftPage((p) => Math.min(totalCardNftPages - 1, p + 1)); }}
                        >
                          <ChevronRight className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Footer with TON Connect and Actions - only show actions for linked wallets */}
              <div className="p-2 border-t border-border bg-muted/10 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                  {!isTrackedWallet && (
                    <>
                      {!wallet.is_primary && onSetPrimary && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 text-xs text-muted-foreground hover:text-foreground"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSetPrimary(wallet.id);
                          }}
                        >
                          Set Primary
                        </Button>
                      )}
                      {!isThisWalletConnected && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 text-xs"
                          onClick={handleReconnect}
                          disabled={isReconnecting}
                        >
                          {isReconnecting ? (
                            <RefreshCw className="h-3 w-3 mr-1 animate-spin" />
                          ) : (
                            <Link className="h-3 w-3 mr-1" />
                          )}
                          {isReconnecting ? "Reconnecting..." : "Reconnect"}
                        </Button>
                      )}
                      {isThisWalletConnected && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 text-xs"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenSendTonDialog();
                          }}
                        >
                          <Coins className="h-3 w-3 mr-1" />
                          Send TON
                        </Button>
                      )}
                    </>
                  )}
                  {isTrackedWallet && (
                    <span className="text-xs text-muted-foreground">Watch-only wallet</span>
                  )}
                </div>
                <a
                  href={`https://tonviewer.com/${wallet.wallet_address}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center text-xs text-muted-foreground hover:text-primary transition-colors"
                  onClick={(e) => e.stopPropagation()}
                >
                  Tonviewer
                  <ExternalLink className="h-3 w-3 ml-1" />
                </a>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );

  return (
    <>
      {inDragContext ? (
        <div className={cardClassName}>{cardContent}</div>
      ) : (
        <motion.div
          initial={{ opacity: 0, x: -20 }}
          animate={{ opacity: 1, x: 0 }}
          className={cardClassName}
        >
          {cardContent}
        </motion.div>
      )}

      {/* Send NFT Dialog */}
      <Dialog open={isSendDialogOpen} onOpenChange={(open) => {
        setIsSendDialogOpen(open);
        if (!open) {
          setIsSending(false);
          setNavigationLock(false);
          setSendProgress(null);
          setBatchStepper(null);
        }
      }}>
        <DialogContent className="glass-card border-border sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display flex items-center space-x-2">
              <Send className="h-5 w-5" />
              <span>Send NFTs</span>
            </DialogTitle>
            <DialogDescription>
              Send {selectedNFTs.length} selected NFT{selectedNFTs.length > 1 ? "s" : ""} to another wallet
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            {/* Selected NFTs Preview */}
            <div className="space-y-2">
              <Label className="text-sm text-muted-foreground">Selected NFTs</Label>
              <div className="flex flex-wrap gap-2">
                {nfts
                  .filter(nft => selectedNFTs.includes(nft.id))
                  .slice(0, 4)
                  .map((nft) => (
                    <div
                      key={nft.id}
                      className="w-12 h-12 rounded-lg overflow-hidden bg-gradient-to-br from-primary/20 to-accent/20"
                    >
                      {nft.image ? (
                        <img src={nft.image} alt={nft.name} className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center">
                          <ImageIcon className="h-4 w-4 text-muted-foreground" />
                        </div>
                      )}
                    </div>
                  ))}
                {selectedNFTs.length > 4 && (
                  <div className="w-12 h-12 rounded-lg bg-muted flex items-center justify-center">
                    <span className="text-xs text-muted-foreground">+{selectedNFTs.length - 4}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Recipient Selection */}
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
                {otherWallets.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No linked wallets available.</p>
                ) : (
                  <Select value={selectedRecipientWallet} onValueChange={setSelectedRecipientWallet}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select recipient wallet" />
                    </SelectTrigger>
                    <SelectContent>
                      {otherWallets.map((w) => (
                        <SelectItem key={w.id} value={w.id}>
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
                {goodiesWallets.filter(g => !!g.address).length === 0 ? (
                  <p className="text-sm text-muted-foreground">No other Goodies accounts available.</p>
                ) : (
                  <Select value={selectedRecipientGoodies} onValueChange={setSelectedRecipientGoodies}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select Goodies account" />
                    </SelectTrigger>
                    <SelectContent>
                      {goodiesWallets.filter(g => !!g.address).map((g) => (
                        <SelectItem key={g.telegramAccountId} value={g.telegramAccountId}>
                          <span className="flex items-center gap-2">
                            <span>{g.displayName}</span>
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

            {/* Connection Requirement Notice */}
            {!isThisWalletConnected && (
              <div className="p-3 rounded-lg bg-primary/10 border border-primary/20">
                <p className="text-xs text-primary mb-2">
                  🔗 To send NFTs, you need to connect this wallet with TON Connect
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full"
                  onClick={() => {
                    setIsSendDialogOpen(false);
                    connectWallet();
                  }}
                >
                  <Link className="h-4 w-4 mr-2" />
                  Connect Wallet
                </Button>
              </div>
            )}

            {/* Batch Transaction Info / Stepper */}
            {selectedNFTs.length > 3 && (
              batchStepper ? (
                <BatchProgressStepper
                  state={batchStepper}
                  batchSize={3}
                  totalItems={selectedNFTs.length}
                />
              ) : (
                <div className="p-3 rounded-lg bg-accent/10 border border-accent/20">
                  <p className="text-xs text-accent-foreground">
                    📦 Sending {selectedNFTs.length} NFTs requires{" "}
                    <span className="font-semibold">{Math.ceil(selectedNFTs.length / 3)} separate transactions</span>{" "}
                    (max 3 NFTs per transaction). You'll need to approve each transaction in your wallet app.
                  </p>
                </div>
              )
            )}

            {/* Service Fee Info */}
            <div className="p-3 rounded-lg bg-muted/30 border border-border">
              <div className="flex items-center gap-2 mb-1">
                <Info className="h-3.5 w-3.5 text-muted-foreground" />
                <p className="text-xs font-medium">Service Fee</p>
              </div>
              <p className="text-sm font-semibold">
                {parseFloat(calculatedNftFee.effective) === 0 ? "0" : parseFloat(calculatedNftFee.effective).toFixed(4)} TON
                {parseFloat(calculatedNftFee.effective) < parseFloat(calculatedNftFee.raw) && (
                  <span className="text-xs text-muted-foreground line-through ml-2">{parseFloat(calculatedNftFee.raw).toFixed(4)} TON</span>
                )}
              </p>
              <p className="text-xs text-muted-foreground">
                {nftFeePerItem} per NFT • {subscriptionTier === "pro" ? "Pro" : "Free"} plan
                {calculatedNftFee.creditUsed > 0 && (
                  <span className="text-primary ml-1">• {calculatedNftFee.creditUsed.toFixed(4)} TON covered by credit</span>
                )}
                {parseFloat(calculatedNftFee.effective) === 0 && calculatedNftFee.creditUsed === 0 && parseFloat(calculatedNftFee.raw) > 0 && (
                  <span className="text-primary ml-1">• Waived (lifetime zero fees)</span>
                )}
              </p>
            </div>

            {/* Warning */}
            {isThisWalletConnected && (
              <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/20">
                <p className="text-xs text-destructive">
                  ⚠️ Please verify the recipient address carefully. NFT transfers cannot be reversed.
                </p>
              </div>
            )}

            {/* Send Button */}
            <Button
              onClick={handleSendNFTs}
              className="w-full glow-effect"
              disabled={isSending || !getRecipientAddress() || !isThisWalletConnected}
            >
              {isSending ? (
                <>
                  <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                  {sendProgress ? `Sending ${sendProgress.completed}/${sendProgress.total}...` : "Confirm in your wallet..."}
                </>
              ) : (
                <>
                  <Send className="h-4 w-4 mr-2" />
                  Send {selectedNFTs.length} NFT{selectedNFTs.length > 1 ? "s" : ""}
                  {selectedNFTs.length > 3 && ` (${Math.ceil(selectedNFTs.length / 3)} transactions)`}
                </>
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Send TON Dialog */}
      <Dialog open={isSendTonDialogOpen} onOpenChange={(open) => {
        setIsSendTonDialogOpen(open);
        if (!open) {
          setIsSendingTon(false);
          setNavigationLock(false);
        }
      }}>
        <DialogContent className="glass-card border-border sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="font-display flex items-center space-x-2">
              <Coins className="h-5 w-5" />
              <span>Send TON</span>
            </DialogTitle>
            <DialogDescription>
              Send TON from {wallet.wallet_name || "this wallet"} to another address
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            {/* Available Balance */}
            <div className="p-3 rounded-lg bg-muted/30 border border-border">
              <p className="text-xs text-muted-foreground mb-1">Available Balance</p>
              <p className="font-semibold text-lg">{(balance?.balance || 0).toFixed(4)} TON</p>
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
                    // Leave some for gas (0.05 TON)
                    const maxAmount = Math.max(0, (balance?.balance || 0) - 0.05);
                    setTonAmount(maxAmount.toFixed(4));
                  }}
                >
                  Max
                </Button>
              </div>
            </div>

            {/* Recipient Type */}
            <div className="space-y-2">
              <Label>Send to</Label>
              <Select
                value={tonRecipientType}
                onValueChange={(v) => setTonRecipientType(v as "wallet" | "goodies" | "address")}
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

            {/* Wallet Selection */}
            {tonRecipientType === "wallet" && (
              <div className="space-y-2">
                <Label>Select Wallet</Label>
                {otherWallets.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No other wallets available. Add another wallet first.
                  </p>
                ) : (
                  <Select
                    value={tonSelectedRecipientWallet}
                    onValueChange={setTonSelectedRecipientWallet}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Select recipient wallet" />
                    </SelectTrigger>
                    <SelectContent>
                      {otherWallets.map((w) => (
                        <SelectItem key={w.id} value={w.id}>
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

            {/* Goodies Account Selection */}
            {tonRecipientType === "goodies" && (
              <div className="space-y-2">
                <Label>Select Account</Label>
                {goodiesWallets.filter(g => g.address).length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No Goodies accounts with wallets available.
                  </p>
                ) : (
                  <Select
                    value={tonSelectedGoodiesAccount}
                    onValueChange={setTonSelectedGoodiesAccount}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Select Goodies account" />
                    </SelectTrigger>
                    <SelectContent>
                      {goodiesWallets.filter(g => g.address).map((g) => (
                        <SelectItem key={g.telegramAccountId} value={g.telegramAccountId}>
                          <span className="flex items-center gap-2">
                            <span>{g.displayName}</span>
                            <span className="text-muted-foreground font-mono text-xs">
                              {shortenFriendlyAddress(g.address!)}
                            </span>
                          </span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
            )}

            {/* External Address */}
            {tonRecipientType === "address" && (
              <div className="space-y-2">
                <Label>Recipient Address</Label>
                <Input
                  placeholder="UQ... or EQ..."
                  value={tonRecipientAddress}
                  onChange={(e) => setTonRecipientAddress(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  Enter a valid TON wallet address
                </p>
              </div>
            )}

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

            {/* Connection Requirement Notice */}
            {!isThisWalletConnected && (
              <div className="p-3 rounded-lg bg-primary/10 border border-primary/20">
                <p className="text-xs text-primary mb-2">
                  🔗 To send TON, you need to connect this wallet with TON Connect
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full"
                  onClick={() => {
                    setIsSendTonDialogOpen(false);
                    connectWallet();
                  }}
                >
                  <Link className="h-4 w-4 mr-2" />
                  Connect Wallet
                </Button>
              </div>
            )}

            {/* Service Fee Info */}
            {tonAmount && parseFloat(tonAmount) > 0 && (
              <div className="p-3 rounded-lg bg-muted/30 border border-border">
                <div className="flex items-center gap-2 mb-1">
                  <Info className="h-3.5 w-3.5 text-muted-foreground" />
                  <p className="text-xs font-medium">Service Fee ({tonFeePercentage})</p>
                </div>
                <p className="text-sm font-semibold">
                  {parseFloat(calculatedTonFee.effective) === 0 ? "0" : parseFloat(calculatedTonFee.effective).toFixed(4)} TON
                  {parseFloat(calculatedTonFee.effective) < parseFloat(calculatedTonFee.raw) && (
                    <span className="text-xs text-muted-foreground line-through ml-2">{parseFloat(calculatedTonFee.raw).toFixed(4)} TON</span>
                  )}
                </p>
                <p className="text-xs text-muted-foreground">
                  {subscriptionTier === "pro" ? "Pro" : "Free"} plan rate
                  {calculatedTonFee.creditUsed > 0 && (
                    <span className="text-primary ml-1">• {calculatedTonFee.creditUsed.toFixed(4)} TON covered by credit</span>
                  )}
                </p>
              </div>
            )}

            {/* Warning */}
            {isThisWalletConnected && (
              <div className="p-3 rounded-lg bg-destructive/10 border border-destructive/20">
                <p className="text-xs text-destructive">
                  ⚠️ Please verify the recipient address and amount carefully. Transactions cannot be reversed.
                </p>
              </div>
            )}

            {/* Send Button */}
            <Button
              onClick={handleSendTon}
              className="w-full glow-effect"
              disabled={isSendingTon || !getTonRecipientAddress() || !tonAmount || !isThisWalletConnected}
            >
              {isSendingTon ? (
                <>
                  <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                  Confirm in your wallet...
                </>
              ) : (
                <>
                  <Send className="h-4 w-4 mr-2" />
                  Send {tonAmount || "0"} TON
                </>
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Pass-key Verification Dialog */}
      <PasskeyVerifyDialog
        open={isPasskeyDialogOpen}
        onOpenChange={(open) => {
          if (!open) closePasskeyDialog();
        }}
        onVerify={handlePasskeyVerify}
        title="Transaction Protection"
        description="Enter your pass-key to proceed with this transaction."
      />

      {/* Upgrade Pro CTA Dialog */}
      <UpgradeProDialog
        open={upgradeDialogOpen}
        onOpenChange={setUpgradeDialogOpen}
        feature="nfts"
      />
    </>
  );
}
