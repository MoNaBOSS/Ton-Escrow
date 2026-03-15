import { useState, useEffect, useCallback, useMemo } from "react";
import { ChevronDown } from "lucide-react";
import { useAdminSettings } from "@/hooks/useAdminSettings";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Header } from "@/components/layout/Header";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { motion } from "framer-motion";
import {
  Wallet,
  Plus,
  Image as ImageIcon,
  Coins,
  TrendingUp,
  RefreshCw,
  Crown,
  Sparkles,
  Send,
  Loader2,
} from "lucide-react";
import { GoodiesServiceError } from "@/components/telegram/GoodiesServiceError";
import { Badge } from "@/components/ui/badge";
import { SkeletonLoader, CardSkeleton, NFTGridSkeleton } from "@/components/ui/skeleton-loader";
import { TooltipInfo } from "@/components/ui/tooltip-info";
import { AddWalletDialog } from "@/components/wallets/AddWalletDialog";
import { SortableWalletList } from "@/components/wallets/SortableWalletList";
import { SortableTelegramList } from "@/components/telegram/SortableTelegramList";
import { useGoodiesQueue } from "@/components/telegram/GoodiesQueueProvider";
import { useWalletAssets } from "@/hooks/useWalletAssets";
import { useSubscription } from "@/hooks/useSubscription";
import { useLatestFloorPrices } from "@/hooks/useLatestFloorPrices";
import { usePasskeyGuard } from "@/hooks/usePasskeyGuard";
import { PasskeyVerifyDialog } from "@/components/settings/PasskeyVerifyDialog";
import type { WalletData } from "@/components/wallets/types";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  CarouselPrevious,
  CarouselNext,
  useCarousel,
} from "@/components/ui/carousel";
import { useGoodiesWallets, type GoodiesWallet } from "@/hooks/useGoodiesWallets";
import { useGoodiesAssets } from "@/hooks/useGoodiesAssets";
import { toast } from "sonner";
import { TmaGoodiesLimitDialog } from "@/components/telegram/TmaGoodiesLimitDialog";
import { UpgradeProDialog } from "@/components/subscription/UpgradeProDialog";
import { PayProDialog } from "@/components/subscription/PayProDialog";
import { useUserWallets } from "@/hooks/useUserWallets";
import { useUserTelegram } from "@/hooks/useUserTelegram";
import { normalizeAddress } from "@/lib/ton/nftTransfer";
import { resolveGoodiesCollectionKey } from "@/components/wallets/CustodialWalletCard";

/** Only renders carousel prev/next arrows when content overflows, overlaid on top of items */
function SmartCarouselButtons() {
  const { canScrollPrev, canScrollNext } = useCarousel();
  if (!canScrollPrev && !canScrollNext) return null;
  return (
    <>
      <CarouselPrevious className="left-0 bg-background/80 backdrop-blur-sm border-border/50 hover:bg-background/95 z-10" />
      <CarouselNext className="right-0 bg-background/80 backdrop-blur-sm border-border/50 hover:bg-background/95 z-10" />
    </>
  );
}

const RECENT_NFTS_KEY = "nexus:recentNftsOpen";

function RecentNftsSection({
  isLoading,
  isLoadingAssets,
  hasCachedData,
  linkedWallets,
  linkedNfts,
  recentNfts,
  isNftNew,
  isSubLoading,
  subscriptionTier,
  getFloorPrice,
}: {
  isLoading: boolean;
  isLoadingAssets: boolean;
  hasCachedData: boolean;
  linkedWallets: WalletData[];
  linkedNfts: { id: string; name: string; image?: string; collection?: string; collectionAddress?: string }[];
  recentNfts: typeof linkedNfts;
  isNftNew: (nft: { id: string }) => boolean;
  isSubLoading: boolean;
  subscriptionTier: string;
  getFloorPrice: (addr: string) => number | null;
}) {
  const [isOpen, setIsOpen] = useState(() => {
    const stored = localStorage.getItem(RECENT_NFTS_KEY);
    return stored === null ? true : stored === "true";
  });

  const toggle = () => {
    const next = !isOpen;
    setIsOpen(next);
    localStorage.setItem(RECENT_NFTS_KEY, String(next));
  };

  return (
    <div className="mb-8">
      <div className="flex items-center justify-between mb-4">
        <button onClick={toggle} className="flex items-center gap-2 group">
          <h2 className="font-display text-xl font-semibold">Recent NFTs</h2>
          <ChevronDown
            className={`h-4 w-4 text-muted-foreground transition-transform duration-200 ${isOpen ? "" : "-rotate-90"}`}
          />
        </button>
        <Link to="/wallets" className="text-sm text-primary hover:underline">
          View all
        </Link>
      </div>

      {isOpen && (
        <>
          {isLoading || (isLoadingAssets && !hasCachedData && linkedNfts.length === 0) ? (
            <NFTGridSkeleton count={4} />
          ) : linkedWallets.length === 0 || linkedNfts.length === 0 ? (
            <div className="glass-card p-6 rounded-xl text-center">
              <ImageIcon className="h-10 w-10 mx-auto mb-2 text-muted-foreground" />
              <p className="text-muted-foreground text-sm">
                {linkedWallets.length === 0 ? "Link a wallet to see your NFTs" : "No NFTs found in your linked wallets"}
              </p>
            </div>
          ) : (
            <Carousel opts={{ align: "start", dragFree: true, containScroll: "trimSnaps" }}>
              <CarouselContent className="-ml-2">
                {recentNfts.map((nft, i) => (
                  <CarouselItem
                    key={nft.id}
                    className="basis-[45%] sm:basis-1/4 md:basis-1/6 lg:basis-[12.5%] pl-2 flex"
                  >
                    <motion.div
                      initial={{ opacity: 0, scale: 0.9 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={{ delay: i * 0.1 }}
                      className="glass-card-hover p-2 rounded-xl cursor-pointer relative w-full flex flex-col"
                    >
                      <div className="aspect-square rounded-lg bg-gradient-to-br from-primary/20 to-accent/20 mb-2 flex items-center justify-center overflow-hidden relative">
                        {nft.image ? (
                          <img src={nft.image} alt={nft.name} className="w-full h-full object-cover" loading="lazy" />
                        ) : (
                          <ImageIcon className="h-6 w-6 text-muted-foreground" />
                        )}
                        {isNftNew(nft) && (
                          <Badge
                            variant="default"
                            className="absolute top-1 left-1 text-[10px] px-1 py-0 h-4 bg-accent text-accent-foreground"
                          >
                            <Sparkles className="h-2 w-2 mr-0.5" />
                            New
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs font-medium px-1 leading-tight break-words min-h-[2lh]">{nft.name}</p>
                      {!isSubLoading &&
                        subscriptionTier !== "free" &&
                        nft.collectionAddress &&
                        (() => {
                          const fp = getFloorPrice(nft.collectionAddress);
                          return fp ? <p className="text-[10px] text-primary/70 px-1">{fp.toFixed(2)} TON</p> : null;
                        })()}
                      {nft.collection && (
                        <p className="text-[10px] text-muted-foreground truncate px-1">{nft.collection}</p>
                      )}
                    </motion.div>
                  </CarouselItem>
                ))}
              </CarouselContent>
              <SmartCarouselButtons />
            </Carousel>
          )}
        </>
      )}
    </div>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  const { wallets, isLoading: isLoadingWallets, setWallets, fetchWallets } = useUserWallets(user?.id);
  const {
    accounts: telegramAccounts,
    setAccounts: setTelegramAccounts,
    fetchAccounts: fetchTelegramAccounts,
    isLoading: isLoadingTelegram,
  } = useUserTelegram(user?.id);
  const isLoading = isLoadingWallets || isLoadingTelegram;
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncProgress, setSyncProgress] = useState(0);

  // Upgrade CTA dialog
  const [upgradeDialogOpen, setUpgradeDialogOpen] = useState(false);
  const [upgradeFeature, setUpgradeFeature] = useState<"wallets" | "telegram" | "nfts" | "nft_value" | "renew">(
    "wallets",
  );
  const [payProDialogOpen, setPayProDialogOpen] = useState(false);
  const [lastPlanDuration, setLastPlanDuration] = useState<"monthly" | "annual" | undefined>(undefined);
  const [autoRenewalTriggered, setAutoRenewalTriggered] = useState(false);

  // Subscription from hook
  const {
    tier: subscriptionTier,
    isLoading: isSubLoading,
    isInGracePeriod,
    gracePeriodEndsAt,
    isRenewalDue,
    expiresAt: subExpiresAt,
    refetch: refetchSubscription,
  } = useSubscription();
  const { isLoading: isAdminLoading } = useAdminSettings();
  const { getFloorPrice, getWalletNftValue, syncMissingFloorPrices, collectionStats } = useLatestFloorPrices();

  const {
    isLoading: isLoadingAssets,
    hasCachedData,
    syncWalletAssets,
    getWalletBalance,
    getWalletNfts,
    nfts,
    isNftNew,
    formatUsdValue,
    removeNftsOptimistically,
  } = useWalletAssets(user?.id);

  const {
    wallets: goodiesWallets,
    isLoading: isLoadingGoodies,
    hasLoaded: hasLoadedGoodies,
    fetchError: goodiesFetchError,
    fetchGoodiesWallets,
    openOauthPopup,
  } = useGoodiesWallets();

  const { fetchAssets, getAssets } = useGoodiesAssets();
  const {
    executeAction,
    enqueueAction,
    cancelQueueItem,
    cancelAllQueue,
    getQueue,
    getEstimatedTime,
    hasActiveActions,
    registerCompletionHandler,
  } = useGoodiesQueue();

  const {
    isProtected: isPasskeyProtected,
    isDialogOpen: isPasskeyDialogOpen,
    requestAccess: requestPasskeyAccess,
    closeDialog: closePasskeyDialog,
    handleVerify: handlePasskeyVerify,
  } = usePasskeyGuard();
  const isPro = isSubLoading || subscriptionTier !== "free";
  const [tmaGoodiesLimitOpen, setTmaGoodiesLimitOpen] = useState(false);
  const isTMA = !!(window.Telegram?.WebApp?.initData);
  const hasLinkedGoodies = goodiesWallets.some(w => w.error !== "oauth_required");

  const handleLinkGoodies = useCallback((onComplete: () => Promise<void> | void) => {
    if (isTMA && hasLinkedGoodies) {
      setTmaGoodiesLimitOpen(true);
      return;
    }
    openOauthPopup(undefined, onComplete);
  }, [isTMA, hasLinkedGoodies, openOauthPopup]);

  // Schedule a delayed refresh for the target of a cross-transfer
  const scheduleTargetRefresh = useCallback(
    (recipientAddress: string) => {
      const recipientNormalized = normalizeAddress(recipientAddress);

      setTimeout(() => {
        const targetGoodies = goodiesWallets.find(
          (w) => !!w.address && normalizeAddress(w.address) === recipientNormalized,
        );
        if (targetGoodies) {
          fetchAssets(targetGoodies.telegramAccountId, true);
          fetchGoodiesWallets();
        }

        const targetWallet = wallets.find((w) => normalizeAddress(w.wallet_address) === recipientNormalized);
        if (targetWallet) {
          syncWalletAssets([targetWallet], true);
        }
      }, 10000);
    },
    [goodiesWallets, wallets, fetchAssets, fetchGoodiesWallets, syncWalletAssets],
  );

  // Callback for when a queue item completes — schedule target refresh for transfers
  const onQueueItemCompleted = useCallback(
    (item: { action_type: string; action_params: Record<string, unknown>; status: string }) => {
      const transferTypes = ["withdraw_ton", "withdraw_nft", "withdraw_external_nft"];
      if (transferTypes.includes(item.action_type) && item.action_params?.address) {
        scheduleTargetRefresh(item.action_params.address as string);
      }
      // Also refresh sender's assets after any completed action (mint, withdraw, etc.)
      if (item.action_params?.telegramAccountId) {
        const senderId = item.action_params.telegramAccountId as string;
        fetchAssets(senderId, true);
        fetchGoodiesWallets();
      }
    },
    [scheduleTargetRefresh, fetchAssets, fetchGoodiesWallets],
  );

  const handleSyncNfts = useCallback(
    async (telegramAccountId: string) => {
      try {
        toast.loading("Syncing NFTs...", { id: "goodies-sync" });
        await executeAction(telegramAccountId, "sync_nfts");
        toast.success("Sync completed!", { id: "goodies-sync" });
        fetchAssets(telegramAccountId, true);
        fetchGoodiesWallets();
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Sync failed";
        const lower = msg.toLowerCase();
        if (
          lower.includes("allowed every") ||
          lower.includes("another operation") ||
          lower.includes("409") ||
          lower.includes("429")
        ) {
          toast.error("Sync is on cooldown — please wait 60 seconds before trying again.", { id: "goodies-sync" });
        } else {
          toast.error(msg, { id: "goodies-sync" });
        }
      }
    },
    [executeAction, fetchAssets, fetchGoodiesWallets],
  );

  const handleGoodiesAction = useCallback(
    async (telegramAccountId: string, actionType: string, actionParams: Record<string, unknown> = {}) => {
      try {
        if (isPro) {
          await enqueueAction(telegramAccountId, actionType, actionParams);
        } else {
          toast.loading("Processing...", { id: "goodies-action" });
          const response = await executeAction(telegramAccountId, actionType, actionParams);

          const actionResult = (response as { result?: Record<string, unknown> } | null)?.result;
          const resultStatus = typeof actionResult?.status === "string" ? actionResult.status.toLowerCase() : null;
          if (
            actionType === "withdraw_ton" &&
            (resultStatus === "pending" || resultStatus === "processing" || resultStatus === "queued")
          ) {
            throw new Error("TON transfer was only initiated and is not confirmed yet.");
          }

          toast.success("Action completed!", { id: "goodies-action" });
          fetchAssets(telegramAccountId, true);
          fetchGoodiesWallets();
          // Schedule target refresh for transfers (free users)
          const transferTypes = ["withdraw_ton", "withdraw_nft", "withdraw_external_nft"];
          if (transferTypes.includes(actionType) && actionParams.address) {
            scheduleTargetRefresh(actionParams.address as string);
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Action failed";
        toast.error(msg, { id: "goodies-action" });
      }
    },
    [isPro, enqueueAction, executeAction, fetchAssets, fetchGoodiesWallets, scheduleTargetRefresh],
  );

  // Auto-sync floor prices for newly discovered collections (linked wallets + Goodies)
  useEffect(() => {
    if (subscriptionTier === "free") return;

    const resolveCollectionKey = resolveGoodiesCollectionKey;

    const allNftLike: { collectionAddress?: string; collection?: string }[] = [...nfts];

    for (const gw of goodiesWallets) {
      const assets = getAssets(gw.telegramAccountId);
      for (const nft of assets.nfts as Array<Record<string, unknown>>) {
        const key = resolveCollectionKey(nft);
        if (key) allNftLike.push({ collectionAddress: key, collection: nft.collection as string | undefined });
      }
      for (const oc of assets.offchain as Array<Record<string, unknown>>) {
        const key = resolveCollectionKey(oc);
        if (key) allNftLike.push({ collectionAddress: key, collection: oc.name as string | undefined });
      }
    }

    if (allNftLike.length > 0) {
      syncMissingFloorPrices(allNftLike);
    }
  }, [nfts, subscriptionTier, syncMissingFloorPrices, goodiesWallets, getAssets]);

  useEffect(() => {
    if (user && !isAdminLoading) {
      fetchData();
      fetchGoodiesWallets();
    }
  }, [user?.id, isAdminLoading]);

  // Auto-fetch Goodies assets once wallets are loaded so header shows NFT counts immediately
  useEffect(() => {
    if (!hasLoadedGoodies || goodiesWallets.length === 0) return;
    for (const gw of goodiesWallets) {
      if (!gw.error) {
        fetchAssets(gw.telegramAccountId);
      }
    }
  }, [hasLoadedGoodies, goodiesWallets.length]);

  useEffect(() => {
    if (goodiesWallets.length === 0) return;

    const cleanups = goodiesWallets.map((wallet) =>
      registerCompletionHandler(wallet.telegramAccountId, onQueueItemCompleted),
    );

    return () => {
      cleanups.forEach((cleanup) => cleanup());
    };
  }, [goodiesWallets, registerCompletionHandler, onQueueItemCompleted]);

  // Fetch last payment details for renewal pre-fill and auto-open dialog
  useEffect(() => {
    if (!user || !isRenewalDue) return;
    const fetchLastPayment = async () => {
      const { data: paymentRes } = await supabase
        .from("subscription_payments")
        .select("subscription_days")
        .eq("user_id", user.id)
        .eq("status", "confirmed")
        .order("confirmed_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (paymentRes) {
        setLastPlanDuration(paymentRes.subscription_days >= 365 ? "annual" : "monthly");
      }
    };
    fetchLastPayment();
  }, [user?.id, isRenewalDue]);

  // Auto-open renewal dialog when subscription is expiring within 24h
  useEffect(() => {
    // Re-check localStorage when subExpiresAt changes
    const dismissed = localStorage.getItem("renewal_dismissed_until");
    const alreadyDismissed = dismissed && subExpiresAt && dismissed === subExpiresAt;

    if (isRenewalDue && !alreadyDismissed && !autoRenewalTriggered && !isLoading && wallets.length > 0) {
      setAutoRenewalTriggered(true);
      setPayProDialogOpen(true);
    }
  }, [isRenewalDue, autoRenewalTriggered, isLoading, wallets.length, subExpiresAt]);

  const maxFreeGoodies = 1;
  const connectedGoodiesCount = goodiesWallets.filter((w) => !w.error || w.error === "token_expired").length;
  const canAddGoodies = isSubLoading || subscriptionTier !== "free" || connectedGoodiesCount < maxFreeGoodies;

  // Enforce: if any linked wallets exist, exactly one must be primary
  useEffect(() => {
    if (!user) return;
    const linked = wallets.filter((w) => w.connection_type === "linked");
    if (linked.length === 0) return;
    const hasPrimary = linked.some((w) => w.is_primary);
    if (!hasPrimary) {
      const first = linked[0];
      supabase
        .from("wallets")
        .update({ is_primary: true })
        .eq("id", first.id)
        .then(() => {
          setWallets((prev) => prev.map((w) => (w.id === first.id ? { ...w, is_primary: true } : w)));
        });
    }
  }, [user, wallets]);

  // Enforce: if any goodies accounts exist, exactly one must be primary
  useEffect(() => {
    if (!user || telegramAccounts.length === 0) return;
    const hasPrimary = telegramAccounts.some((a) => a.is_primary);
    if (!hasPrimary) {
      const first = telegramAccounts[0];
      supabase
        .from("telegram_accounts")
        .update({ is_primary: true })
        .eq("id", first.id)
        .then(() => {
          setTelegramAccounts((prev) => prev.map((a) => (a.id === first.id ? { ...a, is_primary: true } : a)));
        });
    }
  }, [user, telegramAccounts]);

  const fetchData = async () => {
    const [walletsList] = await Promise.all([fetchWallets(), fetchTelegramAccounts()]);

    if (walletsList.length > 0) {
      syncWalletAssets(walletsList);
    }
  };

  const handleReorderWallets = useCallback(
    async (reorderedWallets: WalletData[], connectionType: "linked" | "tracked") => {
      // Stamp new display_order so useMemo sorts respect the drag result
      const updatedWallets = reorderedWallets.map((w, i) => ({ ...w, display_order: i }));

      setWallets((prev) => {
        const otherWallets = prev.filter((w) => w.connection_type !== connectionType);
        return connectionType === "linked"
          ? [...updatedWallets, ...otherWallets]
          : [...otherWallets.filter((w) => w.connection_type === "linked"), ...updatedWallets];
      });

      try {
        const updates = updatedWallets.map((wallet, index) => ({
          id: wallet.id,
          display_order: index,
        }));

        for (const update of updates) {
          await supabase.from("wallets").update({ display_order: update.display_order }).eq("id", update.id);
        }
      } catch (error) {
        console.error("Failed to save wallet order:", error);
        toast.error("Failed to save wallet order");
        fetchData();
      }
    },
    [],
  );

  const handleSync = async () => {
    setIsSyncing(true);
    setSyncProgress(0);

    const progressInterval = setInterval(() => {
      setSyncProgress((prev) => Math.min(prev + 10, 90));
    }, 200);

    await syncWalletAssets(wallets);

    clearInterval(progressInterval);
    setSyncProgress(100);

    setTimeout(() => {
      setIsSyncing(false);
      setSyncProgress(0);
    }, 500);
  };

  const handleWalletAdded = async () => {
    await fetchData();
  };

  const handleSetPrimary = async (walletId: string) => {
    await supabase
      .from("wallets")
      .update({ is_primary: false })
      .eq("user_id", user?.id)
      .eq("connection_type", "linked");

    const { error } = await supabase.from("wallets").update({ is_primary: true }).eq("id", walletId);

    if (error) {
      toast.error("Failed to set primary wallet");
    } else {
      toast.success("Primary wallet updated");
      setWallets((prev) =>
        prev.map((w) => ({
          ...w,
          is_primary: w.id === walletId && w.connection_type === "linked",
        })),
      );
    }
  };

  // Split wallets by connection type, sort by display_order only (user controls order via drag)
  const linkedWallets = useMemo(
    () => wallets.filter((w) => w.connection_type === "linked").sort((a, b) => a.display_order - b.display_order),
    [wallets],
  );

  const trackedWallets = useMemo(
    () => wallets.filter((w) => w.connection_type === "tracked").sort((a, b) => a.display_order - b.display_order),
    [wallets],
  );

  // Sort goodies wallets by telegram account display_order
  const sortedGoodiesWallets = useMemo(() => {
    return [...goodiesWallets].sort((a, b) => {
      const aOrder = telegramAccounts.find((t) => t.telegram_id === a.telegramId)?.display_order ?? 0;
      const bOrder = telegramAccounts.find((t) => t.telegram_id === b.telegramId)?.display_order ?? 0;
      return aOrder - bOrder;
    });
  }, [goodiesWallets, telegramAccounts]);

  const existingWalletAddresses = wallets.map((w) => w.wallet_address);

  const maxFreeWallets = 1;
  const maxFreeTrackedWallets = 1;
  const canAddWallet = isSubLoading || subscriptionTier !== "free" || linkedWallets.length < maxFreeWallets;
  const canAddTrackedWallet =
    isSubLoading || subscriptionTier !== "free" || trackedWallets.length < maxFreeTrackedWallets;

  // Grace period excess determination — never block primary wallet or primary telegram
  const excessLinkedIds = new Set<string>();
  const excessTrackedIds = new Set<string>();
  const excessTelegramIds = new Set<string>();
  if (isInGracePeriod) {
    const nonPrimaryLinked = linkedWallets.filter((w) => !w.is_primary);
    if (nonPrimaryLinked.length + 1 > maxFreeWallets) {
      // Keep primary + fill remaining slots with earliest non-primary, rest are excess
      nonPrimaryLinked.slice(maxFreeWallets - 1).forEach((w) => excessLinkedIds.add(w.id));
    }
    trackedWallets.slice(maxFreeTrackedWallets).forEach((w) => excessTrackedIds.add(w.id));
    const nonPrimaryTelegram = telegramAccounts.filter((a) => !a.is_primary);
    if (nonPrimaryTelegram.length + 1 > maxFreeGoodies) {
      nonPrimaryTelegram.slice(maxFreeGoodies - 1).forEach((a) => excessTelegramIds.add(a.id));
    }
  }

  const allExcessIds = new Set([...excessLinkedIds, ...excessTrackedIds]);

  const walletBalance = linkedWallets
    .filter((w) => !excessLinkedIds.has(w.id))
    .reduce((sum, wallet) => {
      const balance = getWalletBalance(wallet.id);
      return sum + (balance?.balance || 0);
    }, 0);

  const goodiesBalance = goodiesWallets
    .filter((w) => !w.error && !excessTelegramIds.has(w.telegramAccountId))
    .reduce((sum, w) => sum + (w.balance || 0), 0);

  const totalBalance = walletBalance + goodiesBalance;

  const linkedNfts = nfts.filter((nft) =>
    linkedWallets.some((w) => w.id === nft.walletId && !excessLinkedIds.has(w.id)),
  );

  const goodiesNftCount = goodiesWallets
    .filter((w) => !w.error && !excessTelegramIds.has(w.telegramAccountId))
    .reduce((sum, w) => sum + getAssets(w.telegramAccountId).nfts.length, 0);

  const totalNFTs = linkedNfts.length + goodiesNftCount;

  const totalBalanceUsd = formatUsdValue(totalBalance);

  const stats = [
    {
      label: "Total Balance",
      value: `${totalBalance.toFixed(2)} TON`,
      subValue: totalBalanceUsd,
      change: isLoadingAssets ? "Loading..." : undefined,
      icon: Coins,
    },
    {
      label: "NFT Collection",
      value: `${totalNFTs} NFTs`,
      change: linkedNfts.filter(isNftNew).length > 0 ? `+${linkedNfts.filter(isNftNew).length} new` : undefined,
      icon: ImageIcon,
    },
    {
      label: "Linked Wallets",
      value: `${linkedWallets.filter((w) => !excessLinkedIds.has(w.id)).length}`,
      extra: !isSubLoading && subscriptionTier === "free" ? `/${maxFreeWallets}` : "",
      icon: Wallet,
    },
    {
      label: "NFTs Value",
      value: (() => {
        if (isLoadingAssets || isSubLoading) return "...";
        if (subscriptionTier === "free") return "";
        const walletTotal = getWalletNftValue(linkedNfts);
        const goodiesTotal = goodiesWallets
          .filter((w) => !w.error && !excessTelegramIds.has(w.telegramAccountId))
          .reduce((sum, w) => {
            const assets = getAssets(w.telegramAccountId);
            let accTotal = 0;
            for (const nft of assets.nfts as Array<Record<string, unknown>>) {
              const key = resolveGoodiesCollectionKey(nft);
              if (key) {
                const fp = getFloorPrice(key);
                if (fp) accTotal += fp;
              }
            }
            return sum + accTotal;
          }, 0);
        const total = walletTotal + goodiesTotal;
        return total > 0 ? `${total.toFixed(2)} TON` : "—";
      })(),
      subValue: (() => {
        if (subscriptionTier === "free" || isLoadingAssets || isSubLoading) return undefined;
        const walletTotal = getWalletNftValue(linkedNfts);
        const goodiesTotal = goodiesWallets
          .filter((w) => !w.error && !excessTelegramIds.has(w.telegramAccountId))
          .reduce((sum, w) => {
            const assets = getAssets(w.telegramAccountId);
            let accTotal = 0;
            for (const nft of assets.nfts as Array<Record<string, unknown>>) {
              const key = resolveGoodiesCollectionKey(nft);
              if (key) {
                const fp = getFloorPrice(key);
                if (fp) accTotal += fp;
              }
            }
            return sum + accTotal;
          }, 0);
        const total = walletTotal + goodiesTotal;
        return total > 0 ? formatUsdValue(total) : undefined;
      })(),
      icon: TrendingUp,
      proOnly: !isSubLoading && subscriptionTier === "free",
    },
  ];

  const recentNfts = [...linkedNfts]
    .sort((a, b) => {
      if (!a.addedAt && !b.addedAt) return 0;
      if (!a.addedAt) return -1;
      if (!b.addedAt) return 1;
      return new Date(b.addedAt).getTime() - new Date(a.addedAt).getTime();
    })
    .slice(0, 8);

  const handleToggleFavourite = async (walletId: string, isFavourite: boolean) => {
    setWallets((prev) => prev.map((w) => (w.id === walletId ? { ...w, is_favourite: isFavourite } : w)));

    try {
      const { error } = await supabase.from("wallets").update({ is_favourite: isFavourite }).eq("id", walletId);

      if (error) throw error;
    } catch (error) {
      console.error("Failed to update favourite:", error);
      toast.error("Failed to update favourite status");
      setWallets((prev) => prev.map((w) => (w.id === walletId ? { ...w, is_favourite: !isFavourite } : w)));
    }
  };

  const handleReorderTelegram = useCallback(
    async (reordered: GoodiesWallet[]) => {
      const updates: { id: string; display_order: number }[] = [];
      reordered.forEach((wallet, i) => {
        const account = telegramAccounts.find((a) => a.telegram_id === wallet.telegramId);
        if (account) {
          updates.push({ id: account.id, display_order: i });
        }
      });
      setTelegramAccounts((prev) => {
        const newAccounts = [...prev];
        updates.forEach((u) => {
          const idx = newAccounts.findIndex((a) => a.id === u.id);
          if (idx >= 0) newAccounts[idx] = { ...newAccounts[idx], display_order: u.display_order };
        });
        return newAccounts.sort((a, b) => a.display_order - b.display_order);
      });
      try {
        for (const update of updates) {
          await supabase.from("telegram_accounts").update({ display_order: update.display_order }).eq("id", update.id);
        }
      } catch (error) {
        console.error("Failed to save telegram order:", error);
        toast.error("Failed to save telegram order");
        fetchData();
      }
    },
    [telegramAccounts],
  );

  return (
    <div className="min-h-screen overflow-x-hidden">
      <Header
        syncState={{
          isSyncing,
          syncProgress,
          onSync: handleSync,
          disabled: wallets.length === 0,
        }}
      />

      <main className="container px-4 sm:px-6 lg:px-8 py-6 sm:py-8 overflow-hidden">
        {/* Grace period banner */}
        {isInGracePeriod && (
          <div className="mb-6 p-3 rounded-lg bg-destructive/10 border border-destructive/20">
            <p className="text-sm flex items-center gap-2">
              <Crown className="h-4 w-4 text-destructive" />
              <span>
                Your Pro subscription has expired. Excess wallets & Goodies accounts will be removed in{" "}
                <span className="font-semibold">
                  {gracePeriodEndsAt
                    ? `${Math.max(0, Math.ceil((new Date(gracePeriodEndsAt).getTime() - Date.now()) / (1000 * 60 * 60 * 24)))} days`
                    : "soon"}
                </span>
                .{" "}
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

        {/* Renewal due banner */}
        {!isInGracePeriod && isRenewalDue && (
          <div className="mb-6 p-3 rounded-lg bg-accent/10 border border-accent/20">
            <p className="text-sm flex items-center gap-2">
              <Crown className="h-4 w-4 text-accent" />
              <span>
                Your Pro subscription expires in{" "}
                <span className="font-semibold">
                  {subExpiresAt
                    ? (() => {
                        const h = Math.max(
                          0,
                          Math.round((new Date(subExpiresAt).getTime() - Date.now()) / (1000 * 60 * 60)),
                        );
                        return h < 1 ? "less than an hour" : `${h} hours`;
                      })()
                    : "less than 24 hours"}
                </span>
                .{" "}
                <button
                  className="text-primary underline hover:no-underline font-medium"
                  onClick={() => setPayProDialogOpen(true)}
                >
                  Renew now →
                </button>
              </span>
            </p>
          </div>
        )}

        {/* Stats Grid - Inline Compact */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-6">
          {isLoading
            ? Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="glass-card px-3 py-2 rounded-lg">
                  <SkeletonLoader className="h-3 w-1/2 mb-1" />
                  <SkeletonLoader className="h-4 w-3/4" />
                </div>
              ))
            : stats.map((stat, i) => (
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
                    <div className="min-w-0 flex-1">
                      <span className="text-[10px] text-muted-foreground block truncate">{stat.label}</span>
                      {stat.proOnly ? (
                        <button
                          onClick={() => {
                            setUpgradeFeature("nft_value");
                            setUpgradeDialogOpen(true);
                          }}
                          className="flex items-center gap-1 text-[10px] text-primary hover:text-primary/80 transition-colors font-medium mt-0.5"
                        >
                          <Crown className="h-2.5 w-2.5" />
                          <span>Available with Pro</span>
                        </button>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-display font-bold truncate">
                            {stat.value}
                            {stat.extra && <span className="text-muted-foreground text-xs">{stat.extra}</span>}
                          </span>
                          {stat.subValue && (
                            <span className="text-[10px] text-muted-foreground hidden sm:inline">
                              ≈ {stat.subValue}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </motion.div>
              ))}
        </div>

        {/* Recent NFTs - Collapsible */}
        <RecentNftsSection
          isLoading={isLoading}
          isLoadingAssets={isLoadingAssets}
          hasCachedData={hasCachedData}
          linkedWallets={linkedWallets}
          linkedNfts={linkedNfts}
          recentNfts={recentNfts}
          isNftNew={isNftNew}
          isSubLoading={isSubLoading}
          subscriptionTier={subscriptionTier}
          getFloorPrice={getFloorPrice}
        />

        {/* Wallets and Goodies Accounts Section */}
        <div className="grid lg:grid-cols-2 gap-8">
          {/* Left Column: Linked + Tracked (desktop), split order on mobile */}
          <div className="contents lg:block lg:space-y-6 min-w-0">
            {/* Linked Wallets */}
            <div className="order-1">
              <div className="flex items-center justify-between mb-4 gap-2">
                <h2 className="font-display text-lg sm:text-xl font-semibold flex items-center space-x-2 min-w-0">
                  <span className="truncate">Your Wallets</span>
                  {!isSubLoading && subscriptionTier === "free" && !isInGracePeriod && (
                    <span className="text-xs font-normal text-muted-foreground bg-muted/50 px-1.5 py-0.5 rounded flex-shrink-0">
                      {linkedWallets.length}/{maxFreeWallets}
                    </span>
                  )}
                  <TooltipInfo content="Wallets linked via TON Connect - you can send NFTs from these" />
                </h2>
                <div className="flex items-center gap-2 sm:gap-3 flex-shrink-0">
                  {canAddWallet ? (
                    <AddWalletDialog
                      userId={user?.id}
                      canAddWallet={canAddWallet}
                      canAddTrackedWallet={canAddTrackedWallet}
                      onWalletAdded={handleWalletAdded}
                      onUpgradeNeeded={(feature) => {
                        setUpgradeFeature(feature);
                        setUpgradeDialogOpen(true);
                      }}
                      existingWalletAddresses={existingWalletAddresses}
                      defaultTab="linked"
                      trigger={
                        <Button variant="ghost" size="sm" className="h-7 text-xs px-1.5 sm:px-3">
                          <Plus className="h-3 w-3 sm:mr-1" />
                          <span className="hidden sm:inline">Add Wallet</span>
                        </Button>
                      }
                    />
                  ) : (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 text-xs px-1.5 sm:px-3"
                      onClick={() => {
                        setUpgradeFeature("wallets");
                        setUpgradeDialogOpen(true);
                      }}
                    >
                      <Plus className="h-3 w-3 sm:mr-1" />
                      <span className="hidden sm:inline">Add Wallet</span>
                    </Button>
                  )}
                  <Link to="/wallets" className="text-xs sm:text-sm text-primary hover:underline flex-shrink-0">
                    Manage
                  </Link>
                </div>
              </div>

              {isLoading ? (
                <CardSkeleton />
              ) : linkedWallets.length === 0 ? (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="glass-card p-8 rounded-xl text-center"
                >
                  <div className="w-12 h-12 mx-auto mb-3 rounded-xl bg-primary/10 flex items-center justify-center">
                    <Wallet className="h-6 w-6 text-primary" />
                  </div>
                  <h3 className="font-display text-base font-semibold mb-1">No linked wallets</h3>
                  <p className="text-muted-foreground text-sm mb-4 max-w-xs mx-auto">
                    Link a wallet via TON Connect to send NFTs
                  </p>
                  <AddWalletDialog
                    userId={user?.id}
                    canAddWallet={canAddWallet}
                    canAddTrackedWallet={canAddTrackedWallet}
                    onWalletAdded={handleWalletAdded}
                    onUpgradeNeeded={(feature) => {
                      setUpgradeFeature(feature);
                      setUpgradeDialogOpen(true);
                    }}
                    existingWalletAddresses={existingWalletAddresses}
                    defaultTab="linked"
                    trigger={
                      <Button size="sm" className="glow-effect">
                        <Plus className="h-4 w-4 mr-2" />
                        Link Wallet
                      </Button>
                    }
                  />
                </motion.div>
              ) : (
                <SortableWalletList
                  wallets={linkedWallets}
                  onReorder={(reordered) => handleReorderWallets(reordered, "linked")}
                  getWalletBalance={getWalletBalance}
                  getWalletNfts={getWalletNfts}
                  allWallets={wallets}
                  isNftNew={isNftNew}
                  formatUsdValue={formatUsdValue}
                  onSyncAssets={() => syncWalletAssets(wallets)}
                  gracePeriodExcessIds={allExcessIds}
                  gracePeriodEndsAt={gracePeriodEndsAt}
                  onSetPrimary={handleSetPrimary}
                  onRenew={() => {
                    setUpgradeFeature("renew");
                    setUpgradeDialogOpen(true);
                  }}
                  getFloorPrice={!isSubLoading && subscriptionTier !== "free" ? getFloorPrice : undefined}
                  collectionStats={collectionStats}
                  goodiesWallets={goodiesWallets}
                  onTransferComplete={scheduleTargetRefresh}
                  onRemoveNfts={removeNftsOptimistically}
                  isSyncing={isLoadingAssets}
                />
              )}
            </div>

            {/* Tracked Wallets */}
            <div className="order-3 lg:order-none min-w-0">
              <div className="flex items-center justify-between mb-4 gap-2">
                <h2 className="font-display text-base sm:text-lg font-semibold flex items-center gap-1.5 text-muted-foreground min-w-0">
                  <span className="whitespace-nowrap">Tracked Wallets</span>
                  {!isSubLoading && subscriptionTier === "free" && !isInGracePeriod && (
                    <span className="text-xs font-normal text-muted-foreground bg-muted/50 px-1.5 py-0.5 rounded flex-shrink-0">
                      {trackedWallets.length}/{maxFreeTrackedWallets}
                    </span>
                  )}
                  <TooltipInfo content="Watch-only wallets - you can view assets but cannot send from these" />
                </h2>
                <div className="flex items-center gap-2 sm:gap-3 flex-shrink-0">
                  {canAddTrackedWallet ? (
                    <AddWalletDialog
                      userId={user?.id}
                      canAddWallet={canAddWallet}
                      canAddTrackedWallet={canAddTrackedWallet}
                      onWalletAdded={handleWalletAdded}
                      onUpgradeNeeded={(feature) => {
                        setUpgradeFeature(feature);
                        setUpgradeDialogOpen(true);
                      }}
                      existingWalletAddresses={existingWalletAddresses}
                      defaultTab="tracked"
                      trigger={
                        <Button variant="ghost" size="sm" className="h-7 text-xs px-1.5 sm:px-3">
                          <Plus className="h-3 w-3 sm:mr-1" />
                          <span className="hidden sm:inline">Add Wallet</span>
                        </Button>
                      }
                    />
                  ) : (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 text-xs px-1.5 sm:px-3"
                      onClick={() => {
                        setUpgradeFeature("wallets");
                        setUpgradeDialogOpen(true);
                      }}
                    >
                      <Plus className="h-3 w-3 sm:mr-1" />
                      <span className="hidden sm:inline">Add Wallet</span>
                    </Button>
                  )}
                  <Link to="/wallets" className="text-xs sm:text-sm text-primary hover:underline flex-shrink-0">
                    Manage
                  </Link>
                </div>
              </div>

              {isLoading ? (
                <CardSkeleton />
              ) : trackedWallets.length === 0 ? (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="glass-card p-6 rounded-xl text-center"
                >
                  <div className="w-10 h-10 mx-auto mb-2 rounded-xl bg-muted/30 flex items-center justify-center">
                    <Wallet className="h-5 w-5 text-muted-foreground" />
                  </div>
                  <p className="text-muted-foreground text-sm">No tracked wallets yet</p>
                  <p className="text-muted-foreground text-xs mt-1">Add a wallet address to watch its assets</p>
                </motion.div>
              ) : (
                <SortableWalletList
                  wallets={trackedWallets}
                  onReorder={(reordered) => handleReorderWallets(reordered, "tracked")}
                  getWalletBalance={getWalletBalance}
                  getWalletNfts={getWalletNfts}
                  allWallets={wallets}
                  isNftNew={isNftNew}
                  formatUsdValue={formatUsdValue}
                  isTrackedList={true}
                  onToggleFavourite={handleToggleFavourite}
                  onSyncAssets={() => syncWalletAssets(wallets)}
                  gracePeriodExcessIds={allExcessIds}
                  gracePeriodEndsAt={gracePeriodEndsAt}
                  onRenew={() => {
                    setUpgradeFeature("renew");
                    setUpgradeDialogOpen(true);
                  }}
                  getFloorPrice={!isSubLoading && subscriptionTier !== "free" ? getFloorPrice : undefined}
                  collectionStats={collectionStats}
                  goodiesWallets={goodiesWallets}
                  onTransferComplete={scheduleTargetRefresh}
                  onRemoveNfts={removeNftsOptimistically}
                  isSyncing={isLoadingAssets}
                />
              )}
            </div>
          </div>

          {/* Goodies Accounts Column — second on mobile, right column on desktop */}
          <div className="min-w-0 order-2">
            <div className="flex items-center justify-between mb-4 gap-2">
              <h2 className="font-display text-base sm:text-xl font-semibold flex items-center gap-1.5 min-w-0">
                <span className="whitespace-nowrap">Goodies</span>
                {!isSubLoading && subscriptionTier === "free" && !isInGracePeriod && (
                  <span className="text-xs font-normal text-muted-foreground bg-muted/50 px-1.5 py-0.5 rounded flex-shrink-0">
                    {connectedGoodiesCount}/{maxFreeGoodies}
                  </span>
                )}
                <TooltipInfo content="Link Goodies accounts to manage custodial wallets" />
              </h2>
              <div className="flex items-center gap-1.5 sm:gap-3 flex-shrink-0">
                {goodiesWallets.length > 0 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 text-xs px-1.5 sm:px-3"
                    onClick={fetchGoodiesWallets}
                    disabled={isLoadingGoodies}
                  >
                    <RefreshCw className={`h-3 w-3 sm:mr-1 ${isLoadingGoodies ? "animate-spin" : ""}`} />
                    <span className="hidden sm:inline">Refresh</span>
                  </Button>
                )}
                {canAddGoodies ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 text-xs px-1.5 sm:px-3"
                    onClick={() => {
                      handleLinkGoodies(async () => {
                        const freshWallets = await fetchGoodiesWallets();
                        await fetchTelegramAccounts();
                        freshWallets.forEach((w) => fetchAssets(w.telegramAccountId, true));
                      });
                    }}
                  >
                    <Plus className="h-3 w-3 sm:mr-1" />
                    <span className="hidden sm:inline">Link Account</span>
                  </Button>
                ) : (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 text-xs px-1.5 sm:px-3"
                    onClick={() => {
                      setUpgradeFeature("telegram");
                      setUpgradeDialogOpen(true);
                    }}
                  >
                    <Plus className="h-3 w-3 sm:mr-1" />
                    <span className="hidden sm:inline">Link Account</span>
                  </Button>
                )}
                <Link
                  to="/settings?tab=telegram"
                  className="text-xs sm:text-sm text-primary hover:underline flex-shrink-0"
                >
                  Manage
                </Link>
              </div>
            </div>

            {isLoadingGoodies && !hasLoadedGoodies ? (
              <div className="glass-card p-8 rounded-xl text-center">
                <Loader2 className="h-8 w-8 mx-auto mb-2 animate-spin text-muted-foreground" />
                <p className="text-sm text-muted-foreground">Loading custodial wallets...</p>
              </div>
            ) : goodiesFetchError && goodiesWallets.length === 0 ? (
              <GoodiesServiceError
                onRetry={() => {
                  fetchGoodiesWallets();
                }}
              />
            ) : goodiesWallets.length > 0 ? (
              <SortableTelegramList
                wallets={sortedGoodiesWallets}
                onReorder={handleReorderTelegram}
                formatUsdValue={formatUsdValue}
                excessTelegramIds={excessTelegramIds}
                telegramAccounts={telegramAccounts}
                gracePeriodEndsAt={gracePeriodEndsAt}
                onRenew={() => {
                  setUpgradeFeature("renew");
                  setUpgradeDialogOpen(true);
                }}
                onConnectGoodies={async (telegramAccountId) => {
                  await openOauthPopup(telegramAccountId, async () => {
                    const fresh = await fetchGoodiesWallets();
                    await fetchTelegramAccounts();
                    fresh.forEach((w) => fetchAssets(w.telegramAccountId, true));
                  });
                }}
                onReconnectGoodies={(telegramAccountId) => {
                  openOauthPopup(telegramAccountId, async () => {
                    const fresh = await fetchGoodiesWallets();
                    await fetchTelegramAccounts();
                    fresh.forEach((w) => fetchAssets(w.telegramAccountId, true));
                  });
                }}
                onRefresh={() => {
                  fetchGoodiesWallets();
                }}
                getAssets={getAssets}
                onFetchAssets={(id) => fetchAssets(id)}
                onMint={(id, packId, assetName) =>
                  requestPasskeyAccess(() => handleGoodiesAction(id, "mint", { packId, assetName }))
                }
                onWithdrawNft={(id, packId, isExternal, recipientAddress, assetName) =>
                  requestPasskeyAccess(() =>
                    handleGoodiesAction(
                      id,
                      isExternal ? "withdraw_external_nft" : "withdraw_nft",
                      isExternal
                        ? { externalNftId: packId, address: recipientAddress, assetName }
                        : { packId, address: recipientAddress, assetName },
                    ),
                  )
                }
                onWithdrawTon={(id, address, amount) =>
                  requestPasskeyAccess(() => handleGoodiesAction(id, "withdraw_ton", { address, amount }))
                }
                onSyncNfts={(id) => handleSyncNfts(id)}
                getQueue={getQueue}
                getEstimatedTime={getEstimatedTime}
                hasActiveActions={hasActiveActions}
                onCancelQueueItem={cancelQueueItem}
                onCancelAllQueue={cancelAllQueue}
                isPro={isPro}
                linkedWallets={linkedWallets}
                allGoodiesWallets={goodiesWallets}
                getFloorPrice={!isSubLoading && subscriptionTier !== "free" ? getFloorPrice : undefined}
                collectionStats={collectionStats}
                onRequestPasskeyAccess={isPasskeyProtected ? requestPasskeyAccess : undefined}
              />
            ) : (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="glass-card p-8 rounded-xl text-center"
              >
                <div className="w-12 h-12 mx-auto mb-3 rounded-xl bg-primary/10 flex items-center justify-center">
                  <Send className="h-6 w-6 text-primary" />
                </div>
                <h3 className="font-display text-base font-semibold mb-1">No Goodies accounts linked</h3>
                <p className="text-muted-foreground text-sm mb-4 max-w-xs mx-auto">
                  Link your Goodies account to access your custodial wallet and manage assets
                </p>
                {canAddGoodies ? (
                  <Button
                    size="sm"
                    className="glow-effect"
                    onClick={() =>
                      handleLinkGoodies(async () => {
                        const fresh = await fetchGoodiesWallets();
                        await fetchTelegramAccounts();
                        fresh.forEach((w) => fetchAssets(w.telegramAccountId, true));
                      })
                    }
                  >
                    <Plus className="h-4 w-4 mr-2" />
                    Link Account
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    className="glow-effect"
                    onClick={() => {
                      setUpgradeFeature("telegram");
                      setUpgradeDialogOpen(true);
                    }}
                  >
                    <Plus className="h-4 w-4 mr-2" />
                    Link Account
                  </Button>
                )}
              </motion.div>
            )}
          </div>
        </div>
      </main>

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
        onOpenChange={(open) => {
          setPayProDialogOpen(open);
          // When user closes the dialog, remember dismissal for this expiry period
          if (!open && isRenewalDue && subExpiresAt) {
            localStorage.setItem("renewal_dismissed_until", subExpiresAt);
          }
        }}
        onSuccess={() => {
          refetchSubscription();
          fetchData();
          fetchGoodiesWallets();
        }}
        preselectedWalletAddress={
          linkedWallets.find((w) => w.is_primary)?.wallet_address || linkedWallets[0]?.wallet_address
        }
        preselectedPlanDuration={lastPlanDuration}
      />
      <PasskeyVerifyDialog
        open={isPasskeyDialogOpen}
        onOpenChange={(open) => {
          if (!open) closePasskeyDialog();
        }}
        onVerify={handlePasskeyVerify}
        title="Enter Pass-Key"
        description="Please enter your pass-key to confirm this action."
      />
      <TmaGoodiesLimitDialog open={tmaGoodiesLimitOpen} onOpenChange={setTmaGoodiesLimitOpen} />
    </div>
  );
}
