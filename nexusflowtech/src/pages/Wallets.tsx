import { useState, useEffect, useMemo } from "react";
import { sortNftsByMarketplaceAndCollection, getUniqueMarketplaces, getUniqueCollections } from "@/lib/nftSort";
import { friendlyError } from "@/lib/friendlyErrors";
import { Header } from "@/components/layout/Header";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { motion, AnimatePresence } from "framer-motion";
import {
  Wallet,
  Plus,
  Trash2,
  Image as ImageIcon,
  Send,
  Crown,
  Check,
  X,
  RefreshCw,
  Sparkles,
  ExternalLink,
  Pencil,
  Eye,
  Info,
  Link,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  List,
} from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { WalletListSkeleton, NFTGridSkeleton } from "@/components/ui/skeleton-loader";
import { TooltipInfo } from "@/components/ui/tooltip-info";
import { ProgressBar, LoadingOverlay } from "@/components/ui/progress-bar";
import { BatchProgressStepper, createBatchStepperState, updateBatchStatus, type BatchStepperState } from "@/components/wallets/BatchProgressStepper";
import { CopyableAddress } from "@/components/ui/copyable-address";
import { AddWalletDialog } from "@/components/wallets/AddWalletDialog";
import { useWalletAssets } from "@/hooks/useWalletAssets";
import { useUserWallets } from "@/hooks/useUserWallets";
import { useTonConnect } from "@/hooks/useTonConnect";
import { useLatestFloorPrices } from "@/hooks/useLatestFloorPrices";
import { useWalletSessions } from "@/hooks/useWalletSessions";
import { useSubscription } from "@/hooks/useSubscription";
import { useGoodiesWallets } from "@/hooks/useGoodiesWallets";
import type { WalletData } from "@/components/wallets/types";
import { shortenFriendlyAddress, toFriendlyAddress } from "@/lib/ton/address";
import { usePasskeyGuard } from "@/hooks/usePasskeyGuard";
import { PasskeyVerifyDialog } from "@/components/settings/PasskeyVerifyDialog";
import { UpgradeProDialog } from "@/components/subscription/UpgradeProDialog";
import { PayProDialog } from "@/components/subscription/PayProDialog";
import { GracePeriodOverlay } from "@/components/subscription/GracePeriodOverlay";
import { NftCollectionFilters } from "@/components/wallets/NftCollectionFilters";
import {
  calculateNftTransferFee,
  calculateEffectiveFee,
  getNftTransferFeeInfo,
} from "@/lib/ton/serviceFee";

const walletAddressSchema = z
  .string()
  .min(48, "TON address must be at least 48 characters")
  .max(66, "TON address is too long");

export default function Wallets() {
  const { user, setNavigationLock } = useAuth();
  const { wallets, isLoading, setWallets, fetchWallets } = useUserWallets(user?.id);
  const [selectedWallet, setSelectedWallet] = useState<string | null>(null);
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [selectedNFTs, setSelectedNFTs] = useState<string[]>([]);
  const [isSending, setIsSending] = useState(false);
  const [sendProgress, setSendProgress] = useState<{ completed: number; total: number } | null>(null);
  const [batchStepper, setBatchStepper] = useState<BatchStepperState | null>(null);
  
  // Send dialog state
  const [isSendDialogOpen, setIsSendDialogOpen] = useState(false);
  const [recipientType, setRecipientType] = useState<"wallet" | "goodies" | "address">("wallet");
  const [selectedRecipientWallet, setSelectedRecipientWallet] = useState<string>("");
  const [selectedRecipientGoodies, setSelectedRecipientGoodies] = useState<string>("");
  const [recipientAddress, setRecipientAddress] = useState("");
  
  // Edit wallet name state
  const [editingWalletId, setEditingWalletId] = useState<string | null>(null);
  const [editingWalletName, setEditingWalletName] = useState("");

  // NFT pagination state
  const NFTS_PER_PAGE = 24;
  const [nftPage, setNftPage] = useState(0);
  const [showAllNfts, setShowAllNfts] = useState(false);

  // NFT marketplace/collection filter state
  const [selectedMarketplaces, setSelectedMarketplaces] = useState<string[]>([]);
  const [selectedCollections, setSelectedCollections] = useState<string[]>([]);

  // Upgrade CTA dialog
  const [upgradeDialogOpen, setUpgradeDialogOpen] = useState(false);
  const [upgradeFeature, setUpgradeFeature] = useState<"wallets" | "nfts" | "renew">("wallets");
  const [payProDialogOpen, setPayProDialogOpen] = useState(false);

  // Subscription from hook
  const { tier: subscriptionTier, isLoading: isSubLoading, isInGracePeriod, gracePeriodEndsAt, refetch: refetchSubscription, lifetimeZeroFees, serviceFeeCreditTon } = useSubscription();
  const { getFloorPrice, getWalletNftValue: getWalletNftValueFn, syncMissingFloorPrices, collectionStats } = useLatestFloorPrices();

  const {
    isLoading: isLoadingAssets,
    syncWalletAssets,
    getWalletBalance,
    getWalletNfts,
    nfts,
    isNftNew,
    formatUsdValue,
    removeNftsOptimistically,
  } = useWalletAssets(user?.id);

  const {
    sendNFTsBatch,
    isWalletConnectedToTonConnect,
    connectWallet,
  } = useTonConnect();

  const { removeSession, isConnected: isSessionConnected } = useWalletSessions();

  const { wallets: goodiesWalletsList } = useGoodiesWallets();

  const {
    isDialogOpen: isPasskeyDialogOpen,
    requestAccess,
    closeDialog: closePasskeyDialog,
    handleVerify: handlePasskeyVerify,
  } = usePasskeyGuard();

  // Initialize selected wallet from cached/fetched data
  useEffect(() => {
    if (!selectedWallet && wallets.length > 0) {
      setSelectedWallet(wallets[0].id);
    }
  }, [wallets, selectedWallet]);

  // Clear NFT selection when switching wallets
  useEffect(() => {
    setSelectedNFTs([]);
  }, [selectedWallet]);

  useEffect(() => {
    if (user) {
      fetchData();
    }
  }, [user?.id]);

  // Auto-sync floor prices for newly discovered collections
  useEffect(() => {
    if (subscriptionTier !== "free" && nfts.length > 0) {
      syncMissingFloorPrices(nfts);
    }
  }, [nfts, subscriptionTier, syncMissingFloorPrices]);

  const fetchData = async () => {
    const walletsList = await fetchWallets();
    if (walletsList.length > 0) {
      syncWalletAssets(walletsList);
    }
  };

  // Split wallets by connection type, sort primary first
  const linkedWallets = wallets
    .filter(w => w.connection_type === "linked")
    .sort((a, b) => {
      if (a.is_primary && !b.is_primary) return -1;
      if (!a.is_primary && b.is_primary) return 1;
      return 0;
    });
  const trackedWallets = wallets
    .filter(w => w.connection_type === "tracked")
    .sort((a, b) => {
      if (a.is_favourite && !b.is_favourite) return -1;
      if (!a.is_favourite && b.is_favourite) return 1;
      return a.display_order - b.display_order;
    });

  const maxFreeWallets = 1;
  const maxFreeTrackedWallets = 1;
  const canAddWallet =
    isSubLoading || subscriptionTier !== "free" || linkedWallets.length < maxFreeWallets;
  const canAddTrackedWallet =
    isSubLoading || subscriptionTier !== "free" || trackedWallets.length < maxFreeTrackedWallets;

  // Determine which wallets are "excess" during grace period — never block primary
  const excessLinkedIds = new Set<string>();
  const excessTrackedIds = new Set<string>();
  if (isInGracePeriod) {
    const nonPrimaryLinked = linkedWallets.filter(w => !w.is_primary);
    if (nonPrimaryLinked.length + 1 > maxFreeWallets) {
      nonPrimaryLinked.slice(maxFreeWallets - 1).forEach(w => excessLinkedIds.add(w.id));
    }
    trackedWallets.slice(maxFreeTrackedWallets).forEach(w => excessTrackedIds.add(w.id));
  }

  // Get all existing wallet addresses for duplicate detection
  const existingWalletAddresses = wallets.map(w => w.wallet_address);

  const handleWalletAdded = async () => {
    setIsAddDialogOpen(false);
    const walletsList = await fetchWallets();
    if (walletsList.length > 0) {
      syncWalletAssets(walletsList, true);
    }
  };

  const handleDeleteWallet = async (walletId: string) => {
    const walletToDelete = wallets.find(w => w.id === walletId);

    const { error } = await supabase
      .from("wallets")
      .delete()
      .eq("id", walletId);

    if (error) {
      toast.error("Failed to remove wallet");
    } else {
      if (walletToDelete?.connection_type === "linked") {
        await removeSession(walletToDelete.wallet_address);
        // Reset Teddie Ultimate flag so discount is re-verified on next check
        supabase.from("profiles").update({ has_teddie_ultimate: false } as any).eq("user_id", user?.id).then(() => {});
      }
      toast.success("Wallet removed");
      fetchData();
      if (selectedWallet === walletId) {
        setSelectedWallet(wallets.find((w) => w.id !== walletId)?.id || null);
      }
    }
  };

  const handleSetPrimary = async (walletId: string) => {
    // Clear existing primary for this user's linked wallets
    await supabase
      .from("wallets")
      .update({ is_primary: false })
      .eq("user_id", user?.id)
      .eq("connection_type", "linked");

    const { error } = await supabase
      .from("wallets")
      .update({ is_primary: true })
      .eq("id", walletId);

    if (error) {
      toast.error("Failed to set primary wallet");
    } else {
      toast.success("Primary wallet updated");
      setWallets(prev => prev.map(w => ({
        ...w,
        is_primary: w.id === walletId && w.connection_type === "linked",
      })));
    }
  };

  const handleStartEditWalletName = (wallet: WalletData) => {
    setEditingWalletId(wallet.id);
    setEditingWalletName(wallet.wallet_name || "");
  };

  const handleSaveWalletName = async () => {
    if (!editingWalletId) return;
    
    const { error } = await supabase
      .from("wallets")
      .update({ wallet_name: editingWalletName.trim() || null })
      .eq("id", editingWalletId);

    if (error) {
      toast.error("Failed to update wallet name");
    } else {
      toast.success("Wallet name updated");
      setWallets(prev => prev.map(w => 
        w.id === editingWalletId 
          ? { ...w, wallet_name: editingWalletName.trim() || null }
          : w
      ));
    }
    setEditingWalletId(null);
    setEditingWalletName("");
  };

  const handleCancelEditWalletName = () => {
    setEditingWalletId(null);
    setEditingWalletName("");
  };

  const handleToggleFavourite = async (walletId: string, isFavourite: boolean) => {
    setWallets(prev => prev.map(w => 
      w.id === walletId ? { ...w, is_favourite: isFavourite } : w
    ));

    try {
      const { error } = await supabase
        .from("wallets")
        .update({ is_favourite: isFavourite })
        .eq("id", walletId);

      if (error) throw error;
    } catch (error) {
      console.error("Failed to update favourite:", error);
      toast.error("Failed to update favourite status");
      setWallets(prev => prev.map(w => 
        w.id === walletId ? { ...w, is_favourite: !isFavourite } : w
      ));
    }
  };

  const toggleNFTSelection = (nftId: string) => {
    setSelectedNFTs((prev) => {
      if (prev.includes(nftId)) {
        return prev.filter((id) => id !== nftId);
      }
      // Free tier: max 1 NFT selected at a time
      if (!isSubLoading && subscriptionTier === "free" && prev.length >= 1) {
        setUpgradeFeature("nfts");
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

  const selectedWalletData = wallets.find(w => w.id === selectedWallet);

  // Get other linked wallets for recipient selection (exclude tracked AND grace-period-excess)
  const otherWallets = wallets.filter(
    w => w.id !== selectedWallet &&
    w.connection_type === "linked" &&
    !excessLinkedIds.has(w.id)
  );

  // Goodies wallets for recipient selection (only those with addresses)
  const goodiesRecipients = goodiesWalletsList.filter(g => !!g.address);

  // Check if selected wallet is connected via session or TonConnect
  const isSelectedWalletConnected = selectedWalletData
    ? isSessionConnected(selectedWalletData.wallet_address) || isWalletConnectedToTonConnect(selectedWalletData.wallet_address)
    : false;

  // Service fee calculation
  const nftFeePerItem = getNftTransferFeeInfo(subscriptionTier);
  const calculatedNftFee = useMemo(() => {
    const raw = calculateNftTransferFee(selectedNFTs.length, subscriptionTier);
    const { effectiveFee, creditUsed } = calculateEffectiveFee(raw, { lifetimeZeroFees, serviceFeeCreditTon }, "nft");
    return { raw, effective: effectiveFee, creditUsed };
  }, [selectedNFTs.length, subscriptionTier, lifetimeZeroFees, serviceFeeCreditTon]);

  const getRecipientAddress = (): string | null => {
    if (recipientType === "wallet") {
      const wallet = otherWallets.find(w => w.id === selectedRecipientWallet);
      return wallet?.wallet_address || null;
    }
    if (recipientType === "goodies") {
      const selectedGoodies = goodiesRecipients.find(g => g.telegramAccountId === selectedRecipientGoodies);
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

    if (!isSelectedWalletConnected) {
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
      const selectedNftItems = filteredNFTs.filter(nft => selectedNFTs.includes(nft.id));
      const transfers = selectedNftItems.map(nft => ({
        nftAddress: nft.address,
        recipientAddress: recipient,
      }));

      console.log("Starting NFT batch transfer:", transfers);

      const result = await sendNFTsBatch(
        transfers,
        (completed, total) => {
          setSendProgress({ completed, total });
        },
        {
          subscriptionTier,
          fromWalletAddress: selectedWalletData?.wallet_address,
          onBatchStatus: (batchIndex, status) => {
            setBatchStepper(prev => prev ? updateBatchStatus(prev, batchIndex, status) : prev);
          },
          userId: user?.id,
          walletId: selectedWalletData?.id,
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

      console.log("NFT batch transfer result:", result);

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

        setSelectedNFTs([]);
        setIsSendDialogOpen(false);
        setRecipientAddress("");
        setSelectedRecipientWallet("");

        // Optimistically remove sent NFTs
        removeNftsOptimistically(selectedNftItems.map(n => n.address));
        
        syncWalletAssets(wallets);
      } else if (result.successCount > 0) {
        toast.warning(`Sent ${result.successCount} of ${result.successCount + result.failCount} NFTs. Some transfers failed.`);
        const successAddrs = result.results?.filter(r => !r.error).map(r => r.nftAddress).filter(Boolean) as string[];
        if (successAddrs?.length) removeNftsOptimistically(successAddrs);
        setSelectedNFTs([]);
        setIsSendDialogOpen(false);
        
        syncWalletAssets(wallets);
      } else {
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

  const rawFilteredNFTs = selectedWallet
    ? getWalletNfts(selectedWallet)
    : nfts;

  // Sort by marketplace → collection → item number, with filters applied
  const filteredNFTs = useMemo(
    () => sortNftsByMarketplaceAndCollection(rawFilteredNFTs, collectionStats, selectedMarketplaces, selectedCollections),
    [rawFilteredNFTs, collectionStats, selectedMarketplaces, selectedCollections]
  );

  // Derive marketplace and collection options from raw (unfiltered) NFTs
  const walletsPageMarketplaces = useMemo(
    () => getUniqueMarketplaces(rawFilteredNFTs, collectionStats),
    [rawFilteredNFTs, collectionStats]
  );
  const walletsPageCollections = useMemo(
    () => getUniqueCollections(rawFilteredNFTs, collectionStats),
    [rawFilteredNFTs, collectionStats]
  );

  const totalNftPages = Math.max(1, Math.ceil(filteredNFTs.length / NFTS_PER_PAGE));
  // Reset page when wallet changes or NFT count drops
  const clampedNftPage = Math.min(nftPage, totalNftPages - 1);
  if (clampedNftPage !== nftPage) setNftPage(clampedNftPage);
  const paginatedNFTs = showAllNfts
    ? filteredNFTs
    : filteredNFTs.slice(clampedNftPage * NFTS_PER_PAGE, (clampedNftPage + 1) * NFTS_PER_PAGE);

  return (
    <div className="min-h-screen overflow-x-hidden">
      <Header />
      <LoadingOverlay
        isVisible={isSending}
        message="Preparing NFT transfer..."
        progress={sendProgress ? Math.round((sendProgress.completed / sendProgress.total) * 100) : 0}
      />

      <main className="container px-4 sm:px-6 lg:px-8 py-6 sm:py-8 overflow-hidden">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="mb-8"
        >
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
            <div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold mb-1">
                Wallet Management
              </h1>
              <p className="text-muted-foreground text-sm sm:text-base">
                Connect and manage your TON wallets
              </p>
            </div>
            <div className="flex items-center space-x-3">
              {(canAddWallet || canAddTrackedWallet) ? (
                <AddWalletDialog
                  userId={user?.id}
                  canAddWallet={canAddWallet}
                  canAddTrackedWallet={canAddTrackedWallet}
                  onWalletAdded={handleWalletAdded}
                  onUpgradeNeeded={(feature) => {
                    setUpgradeFeature(feature);
                    setUpgradeDialogOpen(true);
                  }}
                  open={isAddDialogOpen}
                  onOpenChange={setIsAddDialogOpen}
                  existingWalletAddresses={existingWalletAddresses}
                  trigger={
                    <Button className="glow-effect" size="sm">
                      <Plus className="h-4 w-4 sm:mr-2" />
                      <span className="hidden sm:inline">Add Wallet</span>
                    </Button>
                  }
                />
              ) : (
                <Button
                  className="glow-effect"
                  size="sm"
                  onClick={() => {
                    setUpgradeFeature("wallets");
                    setUpgradeDialogOpen(true);
                  }}
                >
                  <Plus className="h-4 w-4 sm:mr-2" />
                  <span className="hidden sm:inline">Add Wallet</span>
                </Button>
              )}
            </div>
          </div>

          {/* Wallet limit indicator - compact inline version */}
          {!isSubLoading && subscriptionTier === "free" && !isInGracePeriod && (
            <div className="mt-4 flex items-center gap-3 flex-wrap">
              <div className="glass-card px-3 py-2 rounded-lg flex items-center gap-3">
                <span className="text-xs text-muted-foreground whitespace-nowrap">
                  Linked
                </span>
                <div className="w-16">
                  <ProgressBar
                    progress={(linkedWallets.length / maxFreeWallets) * 100}
                    showPercentage={false}
                    size="sm"
                  />
                </div>
                <span className="text-xs font-medium whitespace-nowrap">
                  {linkedWallets.length}/{maxFreeWallets}
                </span>
              </div>
              <div className="glass-card px-3 py-2 rounded-lg flex items-center gap-3">
                <span className="text-xs text-muted-foreground whitespace-nowrap">
                  Tracked
                </span>
                <div className="w-16">
                  <ProgressBar
                    progress={(trackedWallets.length / maxFreeTrackedWallets) * 100}
                    showPercentage={false}
                    size="sm"
                  />
                </div>
                <span className="text-xs font-medium whitespace-nowrap">
                  {trackedWallets.length}/{maxFreeTrackedWallets}
                </span>
              </div>
              {(linkedWallets.length >= maxFreeWallets || trackedWallets.length >= maxFreeTrackedWallets) && (
                <Button variant="ghost" size="sm" asChild className="h-6 px-2 text-xs">
                  <a href="/settings">
                    <Crown className="h-3 w-3 mr-1" />
                    Upgrade
                  </a>
                </Button>
              )}
            </div>
          )}

          {/* Grace period banner */}
          {isInGracePeriod && (
            <div className="mt-4 p-3 rounded-lg bg-destructive/10 border border-destructive/20">
              <p className="text-sm flex items-center gap-2">
                <Crown className="h-4 w-4 text-destructive" />
                <span>
                  Your Pro subscription has expired. Excess wallets will be removed in{" "}
                  <span className="font-semibold">
                    {gracePeriodEndsAt
                      ? `${Math.max(0, Math.ceil((new Date(gracePeriodEndsAt).getTime() - Date.now()) / (1000 * 60 * 60 * 24)))} days`
                      : "soon"}
                  </span>.{" "}
                  <button
                    className="text-primary underline hover:no-underline font-medium"
                    onClick={() => {
                      setUpgradeFeature("renew");
                      setUpgradeDialogOpen(true);
                    }}
                  >
                    Renew Pro
                  </button>
                </span>
              </p>
            </div>
          )}
        </motion.div>

        <div className="grid lg:grid-cols-5 gap-8">
          {/* Wallets List */}
          <div className="lg:col-span-2 space-y-6">
            {/* Linked Wallets Section */}
            <div>
              <h2 className="font-display text-lg font-semibold mb-4">
                Linked Wallets
              </h2>

              {isLoading ? (
                <WalletListSkeleton count={2} />
              ) : linkedWallets.length === 0 ? (
                <div className="glass-card p-6 rounded-xl text-center">
                  <Wallet className="h-10 w-10 mx-auto mb-3 text-muted-foreground" />
                  <p className="text-muted-foreground text-sm">
                    No linked wallets yet
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {linkedWallets.map((wallet, i) => {
                    const balance = getWalletBalance(wallet.id);
                    const usdValue = balance?.balance ? formatUsdValue(balance.balance) : null;
                    const isEditing = editingWalletId === wallet.id;
                    const isExcess = excessLinkedIds.has(wallet.id);
                    
                    return (
                      <motion.div
                        key={wallet.id}
                        initial={{ opacity: 0, x: -20 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: i * 0.05 }}
                        className={`relative glass-card p-3 sm:p-4 rounded-xl transition-all ${
                          isExcess ? "pointer-events-none" : "cursor-pointer"
                        } ${
                          selectedWallet === wallet.id && !isExcess
                            ? "ring-2 ring-primary glow-effect"
                            : !isExcess ? "hover:bg-muted/30" : ""
                        }`}
                        onClick={() => { if (!isExcess) { setSelectedWallet(wallet.id); setNftPage(0); } }}
                      >
                        {isExcess && <GracePeriodOverlay gracePeriodEndsAt={gracePeriodEndsAt} onRenew={() => { setUpgradeFeature("renew"); setUpgradeDialogOpen(true); }} />}
                        <div className={`flex items-start space-x-2 sm:space-x-3 ${isExcess ? "blur-sm select-none" : ""}`}>
                          <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-primary to-accent flex items-center justify-center flex-shrink-0 mt-0.5">
                            <Wallet className="h-5 w-5 text-primary-foreground" />
                          </div>
                          <div className="flex-1 min-w-0">
                            {isEditing ? (
                              <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                                <Input
                                  value={editingWalletName}
                                  onChange={(e) => setEditingWalletName(e.target.value)}
                                  placeholder="Wallet name"
                                  className="h-7 text-sm"
                                  autoFocus
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") handleSaveWalletName();
                                    if (e.key === "Escape") handleCancelEditWalletName();
                                  }}
                                />
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 text-primary"
                                  onClick={handleSaveWalletName}
                                >
                                  <Check className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7"
                                  onClick={handleCancelEditWalletName}
                                >
                                  <X className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            ) : (
                              <div className="flex items-center gap-1.5">
                                <p className="font-medium truncate max-w-[120px] sm:max-w-none">
                                  {wallet.wallet_name || "Unnamed Wallet"}
                                </p>
                                {wallet.is_primary && (
                                  <span className="px-2 py-0.5 rounded-full bg-primary/20 text-primary text-xs font-medium flex-shrink-0">
                                    Primary
                                  </span>
                                )}
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-5 w-5 text-muted-foreground hover:text-foreground flex-shrink-0"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleStartEditWalletName(wallet);
                                  }}
                                >
                                  <Pencil className="h-3 w-3" />
                                </Button>
                              </div>
                            )}
                            <CopyableAddress 
                              address={wallet.wallet_address} 
                              className="text-xs"
                            />
                            {balance && (
                              <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 mt-1">
                                <span className="text-xs text-primary whitespace-nowrap">
                                  {balance.balance.toFixed(2)} TON
                                </span>
                                {usdValue && (
                                  <span className="text-xs text-muted-foreground whitespace-nowrap">
                                    ≈ {usdValue}
                                  </span>
                                )}
                                <span className="text-xs text-muted-foreground whitespace-nowrap">
                                  · {balance.nftCount} NFTs
                                </span>
                                {(isSubLoading || subscriptionTier !== "free") && (() => {
                                  const nftVal = getWalletNftValueFn(getWalletNfts(wallet.id));
                                  return nftVal > 0 ? (
                                    <span className="text-xs text-primary/80 whitespace-nowrap">
                                      ≈ {nftVal.toFixed(2)} TON
                                    </span>
                                  ) : null;
                                })()}
                              </div>
                            )}
                          </div>
                          <div className="flex items-center gap-0.5 flex-shrink-0">
                            {!wallet.is_primary && !isExcess && (
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-7 text-xs text-muted-foreground hover:text-foreground hidden sm:inline-flex"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleSetPrimary(wallet.id);
                                }}
                              >
                                Set Primary
                              </Button>
                            )}
                            <Button
                              variant="ghost"
                              size="icon"
                              className="flex-shrink-0 h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteWallet(wallet.id);
                              }}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </div>
                      </motion.div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Tracked Wallets Section */}
            <div>
              <h2 className="font-display text-lg font-semibold mb-4 flex items-center gap-2 text-muted-foreground">
                <Eye className="h-4 w-4" />
                <span>Tracked Wallets</span>
                <TooltipInfo content="Watch-only wallets - you can view assets but cannot send from these" />
              </h2>

              {isLoading ? (
                <WalletListSkeleton count={1} />
              ) : trackedWallets.length === 0 ? (
                <div className="glass-card p-6 rounded-xl text-center border-dashed border-2 border-muted">
                  <Eye className="h-8 w-8 mx-auto mb-2 text-muted-foreground" />
                  <p className="text-muted-foreground text-sm">
                    No tracked wallets
                  </p>
                  <p className="text-muted-foreground text-xs mt-1">
                    Add addresses to watch without linking
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {trackedWallets.map((wallet, i) => {
                    const balance = getWalletBalance(wallet.id);
                    const usdValue = balance?.balance ? formatUsdValue(balance.balance) : null;
                    const isEditing = editingWalletId === wallet.id;
                    const isExcess = excessTrackedIds.has(wallet.id);
                    
                    return (
                      <motion.div
                        key={wallet.id}
                        initial={{ opacity: 0, x: -20 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: i * 0.05 }}
                        className={`relative glass-card p-3 sm:p-4 rounded-xl transition-all ${
                          isExcess ? "pointer-events-none" : "cursor-pointer"
                        } ${
                          selectedWallet === wallet.id && !isExcess
                            ? "ring-2 ring-primary/50"
                            : !isExcess ? "hover:bg-muted/30" : ""
                        }`}
                        onClick={() => { if (!isExcess) { setSelectedWallet(wallet.id); setNftPage(0); } }}
                      >
                        {isExcess && <GracePeriodOverlay gracePeriodEndsAt={gracePeriodEndsAt} onRenew={() => { setUpgradeFeature("renew"); setUpgradeDialogOpen(true); }} />}
                        <div className={`flex items-start space-x-2 sm:space-x-3 ${isExcess ? "blur-sm select-none" : ""}`}>
                          <div className="w-10 h-10 rounded-lg bg-muted/50 flex items-center justify-center flex-shrink-0 mt-0.5">
                            <Eye className="h-5 w-5 text-muted-foreground" />
                          </div>
                          <div className="flex-1 min-w-0">
                            {isEditing ? (
                              <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                                <Input
                                  value={editingWalletName}
                                  onChange={(e) => setEditingWalletName(e.target.value)}
                                  placeholder="Wallet name"
                                  className="h-7 text-sm"
                                  autoFocus
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") handleSaveWalletName();
                                    if (e.key === "Escape") handleCancelEditWalletName();
                                  }}
                                />
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7 text-primary"
                                  onClick={handleSaveWalletName}
                                >
                                  <Check className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-7 w-7"
                                  onClick={handleCancelEditWalletName}
                                >
                                  <X className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                            ) : (
                              <div className="flex items-center gap-1.5">
                                <p className="font-medium truncate max-w-[120px] sm:max-w-none">
                                  {wallet.wallet_name || "Unnamed Wallet"}
                                </p>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-5 w-5 text-muted-foreground hover:text-foreground flex-shrink-0"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleStartEditWalletName(wallet);
                                  }}
                                >
                                  <Pencil className="h-3 w-3" />
                                </Button>
                              </div>
                            )}
                            <CopyableAddress 
                              address={wallet.wallet_address} 
                              className="text-xs"
                            />
                            {balance && (
                              <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5 mt-1">
                                <span className="text-xs text-muted-foreground whitespace-nowrap">
                                  {balance.balance.toFixed(2)} TON
                                </span>
                                {usdValue && (
                                  <span className="text-xs text-muted-foreground whitespace-nowrap">
                                    ≈ {usdValue}
                                  </span>
                                )}
                                <span className="text-xs text-muted-foreground whitespace-nowrap">
                                  · {balance.nftCount} NFTs
                                </span>
                                {(isSubLoading || subscriptionTier !== "free") && (() => {
                                  const nftVal = getWalletNftValueFn(getWalletNfts(wallet.id));
                                  return nftVal > 0 ? (
                                    <span className="text-xs text-primary/80 whitespace-nowrap">
                                      ≈ {nftVal.toFixed(2)} TON
                                    </span>
                                  ) : null;
                                })()}
                              </div>
                            )}
                          </div>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="flex-shrink-0 h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteWallet(wallet.id);
                            }}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </motion.div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* NFT Grid */}
          <div className="lg:col-span-3">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
                <h2 className="font-display text-lg font-semibold flex items-center space-x-2 min-w-0">
                  <span>{selectedWalletData?.connection_type === "tracked" ? "Collection" : "NFT Collection"}</span>
                  {filteredNFTs.length > 0 && (
                    <span className="text-xs font-normal text-muted-foreground">{filteredNFTs.length}</span>
                  )}
                  {selectedWalletData?.connection_type !== "tracked" && (
                    <TooltipInfo content="Select multiple NFTs to send them together in one transaction" />
                  )}
                  {selectedWalletData?.connection_type === "tracked" && (
                    <Badge variant="outline" className="text-xs">Watch-only</Badge>
                  )}
                </h2>
                <div className="flex items-center gap-2 flex-wrap min-w-0">
                  <NftCollectionFilters
                    marketplaces={walletsPageMarketplaces}
                    collections={walletsPageCollections}
                    selectedMarketplaces={selectedMarketplaces}
                    selectedCollections={selectedCollections}
                    onMarketplacesChange={(v) => { setSelectedMarketplaces(v); setNftPage(0); }}
                    onCollectionsChange={(v) => { setSelectedCollections(v); setNftPage(0); }}
                  />
                  {filteredNFTs.length > NFTS_PER_PAGE && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 text-xs gap-1.5"
                      onClick={() => { setShowAllNfts(prev => !prev); setNftPage(0); }}
                    >
                      {showAllNfts ? (
                        <>
                          <LayoutGrid className="h-3.5 w-3.5" />
                          Paginated
                        </>
                      ) : (
                        <>
                          <List className="h-3.5 w-3.5" />
                          Show All
                        </>
                      )}
                    </Button>
                  )}
                  <AnimatePresence>
                    {selectedNFTs.length > 0 && selectedWalletData?.connection_type !== "tracked" && (
                      <motion.div
                        initial={{ opacity: 0, scale: 0.9 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.9 }}
                        className="flex items-center gap-2 flex-wrap"
                      >
                        <span className="text-xs sm:text-sm text-muted-foreground whitespace-nowrap">
                          {selectedNFTs.length} selected
                        </span>
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 px-2 sm:px-3"
                          onClick={() => setSelectedNFTs([])}
                        >
                          <X className="h-4 w-4 sm:mr-1" />
                          <span className="hidden sm:inline">Clear</span>
                        </Button>
                        <Button
                          size="sm"
                          className="glow-effect h-8 px-2 sm:px-3"
                          onClick={handleOpenSendDialog}
                        >
                          <Send className="h-4 w-4 sm:mr-2" />
                          <span className="hidden sm:inline">Send Selected</span>
                        </Button>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>

            {isLoading || isLoadingAssets ? (
              <NFTGridSkeleton count={8} />
            ) : filteredNFTs.length === 0 ? (
              <div className="glass-card p-12 rounded-xl text-center">
                <ImageIcon className="h-16 w-16 mx-auto mb-4 text-muted-foreground" />
                <h3 className="font-display text-lg font-semibold mb-2">
                  No NFTs Found
                </h3>
                <p className="text-muted-foreground">
                  {wallets.length === 0
                    ? "Connect a wallet to see your NFTs"
                    : "This wallet doesn't contain any NFTs"}
                </p>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-3 md:grid-cols-3 lg:grid-cols-4 gap-2 sm:gap-4">
                  {paginatedNFTs.map((nft, i) => {
                    const isTracked = selectedWalletData?.connection_type === "tracked";
                    const isSelected = !isTracked && selectedNFTs.includes(nft.id);
                    const isNew = isNftNew(nft);
                    return (
                      <motion.div
                        key={nft.id}
                        initial={{ opacity: 0, scale: 0.9 }}
                        animate={{ opacity: 1, scale: 1 }}
                        transition={{ delay: i * 0.03 }}
                        className={`glass-card p-1.5 sm:p-3 rounded-lg sm:rounded-xl transition-all ${
                          !isTracked ? "cursor-pointer" : ""
                        } ${
                          isSelected
                            ? "ring-2 ring-primary glow-effect"
                            : !isTracked ? "hover:bg-muted/30" : ""
                        }`}
                        onClick={() => {
                          if (!isTracked) {
                            toggleNFTSelection(nft.id);
                          }
                        }}
                      >
                        <div className="relative">
                          <div className="aspect-square rounded-md sm:rounded-lg bg-gradient-to-br from-primary/20 to-accent/20 mb-1 sm:mb-2 flex items-center justify-center overflow-hidden">
                            {nft.image ? (
                              <img
                                src={nft.image}
                                alt={nft.name}
                                className="w-full h-full object-cover"
                                loading="lazy"
                              />
                            ) : (
                              <ImageIcon className="h-10 w-10 text-muted-foreground" />
                            )}
                          </div>
                          {!isTracked && (
                            <div
                              className={`absolute top-2 right-2 w-6 h-6 rounded-full border-2 flex items-center justify-center transition-all ${
                                isSelected
                                  ? "bg-primary border-primary"
                                  : "border-muted-foreground/50 bg-background/50"
                              }`}
                            >
                              {isSelected && (
                                <Check className="h-3 w-3 text-primary-foreground" />
                              )}
                            </div>
                          )}
                          {isNew && (
                            <Badge
                              variant="default"
                              className="absolute top-2 left-2 text-[10px] px-1.5 py-0.5 h-5 bg-accent text-accent-foreground"
                            >
                              <Sparkles className="h-2.5 w-2.5 mr-0.5" />
                              New
                            </Badge>
                          )}
                        </div>
                        <p className="text-xs sm:text-sm font-medium leading-tight break-words line-clamp-2">{nft.name}</p>
                        {(isSubLoading || subscriptionTier !== "free") && nft.collectionAddress && (() => {
                          const fp = getFloorPrice(nft.collectionAddress);
                          return fp ? (
                            <p className="text-[10px] text-primary/70">{fp.toFixed(2)} TON</p>
                          ) : null;
                        })()}
                        <p className="text-[10px] sm:text-xs text-muted-foreground line-clamp-1">
                          {nft.collection || "TON Collection"}
                        </p>
                      </motion.div>
                    );
                  })}
                </div>

                {/* Pagination controls */}
                {!showAllNfts && totalNftPages > 1 && (
                  <div className="flex items-center justify-center gap-3 mt-6">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={clampedNftPage === 0}
                      onClick={() => setNftPage((p) => Math.max(0, p - 1))}
                    >
                      <ChevronLeft className="h-4 w-4 mr-1" />
                      Prev
                    </Button>
                    <span className="text-sm text-muted-foreground">
                      Page {clampedNftPage + 1} of {totalNftPages} · {filteredNFTs.length} NFTs
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={clampedNftPage >= totalNftPages - 1}
                      onClick={() => setNftPage((p) => Math.min(totalNftPages - 1, p + 1))}
                    >
                      Next
                      <ChevronRight className="h-4 w-4 ml-1" />
                    </Button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </main>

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
                {filteredNFTs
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
                {goodiesRecipients.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No Goodies accounts available.</p>
                ) : (
                  <Select value={selectedRecipientGoodies} onValueChange={setSelectedRecipientGoodies}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select Goodies account" />
                    </SelectTrigger>
                    <SelectContent>
                      {goodiesRecipients.map((g) => (
                        <SelectItem key={g.telegramAccountId} value={g.telegramAccountId}>
                          <span className="flex items-center gap-2">
                            <span>{g.telegramFirstName || g.telegramUsername || "Account"}</span>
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
            {!isSelectedWalletConnected && (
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
            {isSelectedWalletConnected && (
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
              disabled={isSending || !getRecipientAddress() || !isSelectedWalletConnected}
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
        feature={upgradeFeature}
        onStartPayment={() => {
          setUpgradeDialogOpen(false);
          setPayProDialogOpen(true);
        }}
      />

      {/* Pro Payment Dialog */}
      <PayProDialog
        open={payProDialogOpen}
        onOpenChange={setPayProDialogOpen}
        onSuccess={() => { refetchSubscription(); fetchData(); }}
      />
    </div>
  );
}
