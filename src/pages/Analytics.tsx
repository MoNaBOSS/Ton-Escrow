import { useState, useEffect, useCallback, useMemo } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Header } from "@/components/layout/Header";
import { useAuth } from "@/hooks/useAuth";
import { useAdminSettings } from "@/hooks/useAdminSettings";
import { supabase } from "@/integrations/supabase/client";
import { motion } from "framer-motion";
import { Wallet, RefreshCw, Send, Loader2, BarChart3, Info, Hash, Users, TrendingUp, Triangle, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { CardSkeleton } from "@/components/ui/skeleton-loader";
import { TooltipInfo } from "@/components/ui/tooltip-info";
import { toBounceableAddress } from "@/lib/ton/address";
import { CopyableAddress } from "@/components/ui/copyable-address";
import { useWalletAssets } from "@/hooks/useWalletAssets";
import { useSubscription } from "@/hooks/useSubscription";
import { useAnalytics, TIMEFRAME_OPTIONS, type TimeframeKey } from "@/hooks/useAnalytics";
import { useLatestFloorPrices } from "@/hooks/useLatestFloorPrices";
import { useTransactionHistory } from "@/hooks/useTransactionHistory";
import type { WalletData, NFTData } from "@/components/wallets/types";
import { useGoodiesWallets, type GoodiesWallet } from "@/hooks/useGoodiesWallets";
import { toast } from "sonner";
import { AnalyticsChart } from "@/components/analytics/AnalyticsChart";
import { TransactionHistory } from "@/components/analytics/TransactionHistory";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { NftCollectionFilters } from "@/components/wallets/NftCollectionFilters";
import type { CollectionInfo } from "@/lib/nftSort";

function formatCompact(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return value.toLocaleString();
}

function formatTon(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  if (value >= 1) return value.toFixed(2);
  return value.toFixed(4);
}

interface TelegramAccountData {
  id: string;
  telegram_id: string;
  telegram_username: string | null;
  telegram_first_name: string | null;
  is_primary: boolean;
  display_order: number;
}

export default function Analytics() {
  const { user } = useAuth();
  const { settings } = useAdminSettings();
  const [wallets, setWallets] = useState<WalletData[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [telegramAccounts, setTelegramAccounts] = useState<TelegramAccountData[]>([]);
  const [selectedCollections, setSelectedCollections] = useState<string[]>([]);
  const [selectedMarketplaces, setSelectedMarketplaces] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState("charts");
  const [selectedWalletIds, setSelectedWalletIds] = useState<Set<string>>(new Set());
  const [selectedTelegramIds, setSelectedTelegramIds] = useState<Set<string>>(new Set());
  const [goodiesNfts, setGoodiesNfts] = useState<NFTData[]>([]);

  const { tier: subscriptionTier, isInGracePeriod, gracePeriodEndsAt } = useSubscription();
  const { collectionStats, refetch: refetchFloorPrices } = useLatestFloorPrices();

  const {
    isLoading: isLoadingAssets,
    syncWalletAssets,
    getWalletBalance,
    getWalletNfts,
    nfts,
    isNftNew,
    formatUsdValue,
  } = useWalletAssets(user?.id);

  const {
    wallets: goodiesWallets,
    isLoading: isLoadingGoodies,
    hasLoaded: hasLoadedGoodies,
    fetchGoodiesWallets,
  } = useGoodiesWallets();

  const {
    isLoading: isLoadingAnalytics,
    isSyncing,
    timeframe,
    setTimeframe,
    syncFloorPrices,
    uniqueCollections,
    latestFloorPrices,
    buildChartData,
    buildChartDataWithWallets,
    recordTelegramBalance,
  } = useAnalytics();

  const {
    transactions,
    isLoading: isLoadingHistory,
    summary: txSummary,
    byWallet: txByWallet,
    byTelegram: txByTelegram,
  } = useTransactionHistory();

  useEffect(() => {
    if (user) {
      fetchData();
      fetchGoodiesWallets();
    }
  }, [user?.id]);

  // Auto-select primary wallet on initial load
  const [hasAutoSelected, setHasAutoSelected] = useState(false);
  useEffect(() => {
    if (!hasAutoSelected && wallets.length > 0) {
      const primaryWallet = wallets.find((w) => w.is_primary);
      if (primaryWallet) {
        setSelectedWalletIds(new Set([primaryWallet.id]));
      }
      setHasAutoSelected(true);
    }
  }, [wallets, hasAutoSelected]);

  const fetchData = async () => {
    setIsLoading(true);

    const { data: walletsData } = await supabase
      .from("wallets")
      .select("*")
      .eq("user_id", user?.id)
      .order("display_order", { ascending: true });

    const { data: telegramData } = await supabase
      .from("telegram_accounts")
      .select("id, telegram_id, telegram_username, telegram_first_name, is_primary, display_order")
      .eq("user_id", user?.id)
      .order("display_order", { ascending: true });

    const walletsList = (walletsData || []) as WalletData[];
    setWallets(walletsList);
    setTelegramAccounts((telegramData || []) as TelegramAccountData[]);
    setIsLoading(false);

    if (walletsList.length > 0) {
      syncWalletAssets(walletsList);
    }
  };

  // Fetch NFTs for Goodies wallet addresses + record balance history
  const tonApiBase = settings.network_mode === "mainnet" ? "https://tonapi.io/v2" : "https://testnet.tonapi.io/v2";
  useEffect(() => {
    if (!hasLoadedGoodies || goodiesWallets.length === 0) return;

    const apiKey = import.meta.env.VITE_TONAPI_KEY;

    const fetchGoodiesNfts = async () => {
      const allNfts: NFTData[] = [];

      const fetchAccountNfts = async (accountAddress: string) => {
        const encodedAddress = encodeURIComponent(accountAddress);
        const url = `${tonApiBase}/accounts/${encodedAddress}/nfts?limit=1000`;

        const authHeaders: HeadersInit = {
          accept: "application/json",
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        };

        let res = await fetch(url, { headers: authHeaders });

        // TonAPI sometimes rejects API keys in browser context; retry unauthenticated.
        if (res.status === 401 && apiKey) {
          res = await fetch(url, { headers: { accept: "application/json" } });
        }

        if (!res.ok) return null;
        return res.json();
      };

      for (const gw of goodiesWallets) {
        const accountAddress = gw.rawAddress || gw.address;
        if (!accountAddress) continue;

        // Record balance history for this goodies account
        if (gw.balance !== undefined && gw.balance !== null) {
          recordTelegramBalance(gw.telegramAccountId, gw.balance);
        }

        try {
          const data = await fetchAccountNfts(accountAddress);
          if (!data) continue;

          for (const nft of data.nft_items || []) {
            const preview = nft.previews?.find((p: any) => p.resolution === "500x500") || nft.previews?.[0];

            allNfts.push({
              id: nft.address,
              name: nft.metadata?.name || `NFT ${nft.address.slice(0, 8)}`,
              image: preview?.url || nft.metadata?.image || null,
              walletId: gw.telegramAccountId,
              address: nft.address,
              collection: nft.collection?.name,
              collectionAddress: nft.collection?.address ? toBounceableAddress(nft.collection.address) : undefined,
            });
          }
        } catch (err) {
          console.error("Error fetching NFTs for Goodies wallet:", err);
        }
      }

      setGoodiesNfts(allNfts);
    };

    fetchGoodiesNfts();
  }, [goodiesWallets, hasLoadedGoodies, recordTelegramBalance, tonApiBase]);

  // Collections to exclude from analytics (no meaningful floor price)
  const EXCLUDED_COLLECTIONS = new Set(["Telegram Usernames"]);

  // Get unique collection addresses from user's NFTs (deduplicated by normalized address AND name)
  // Only includes mainnet collections (those present in global_floor_prices)
  const nftCollections = useMemo(() => {
    const collectionMap = new Map<string, { address: string; name: string }>();
    const nameSet = new Set<string>(); // secondary dedup by name

    const addCollection = (address: string | undefined, name: string | undefined) => {
      if (!address || !name || EXCLUDED_COLLECTIONS.has(name)) return;
      // Normalize address to bounceable form for consistent deduplication
      const normalized = toBounceableAddress(address);
      if (!collectionMap.has(normalized) && !nameSet.has(name)) {
        collectionMap.set(normalized, { address: normalized, name });
        nameSet.add(name);
      }
    };

    // Wallet NFTs
    nfts.forEach((nft) => addCollection(nft.collectionAddress, nft.collection));

    // Goodies wallet NFTs
    goodiesNfts.forEach((nft) => addCollection(nft.collectionAddress, nft.collection));

    // Historical collections from analytics
    uniqueCollections.forEach((col) => addCollection(col.address, col.name));

    // Filter to only mainnet collections (those present in global_floor_prices)
    const allCols = Array.from(collectionMap.values());
    const filtered =
      collectionStats && collectionStats.size > 0 ? allCols.filter((col) => collectionStats.has(col.address)) : allCols;

    // Enrich with marketplace info to produce CollectionInfo[]
    return filtered.map((col): CollectionInfo => {
      const stats = collectionStats?.get(col.address);
      return {
        address: col.address,
        name: col.name,
        marketplace: stats?.marketplaceName || "Other",
        count: [...nfts, ...goodiesNfts].filter((n) => n.collectionAddress === col.address).length,
      };
    });
  }, [nfts, goodiesNfts, uniqueCollections, collectionStats]);

  const nftMarketplaces = useMemo(() => {
    const mps = new Set(nftCollections.map((c) => c.marketplace));
    return Array.from(mps).sort((a, b) => {
      if (a === "Other") return 1;
      if (b === "Other") return -1;
      return a.localeCompare(b);
    });
  }, [nftCollections]);

  const handleSyncFloorPrices = async () => {
    if (nftCollections.length === 0) {
      toast.info("No NFT collections found to sync");
      return;
    }
    await syncFloorPrices(nftCollections);
    // Also sync marketplace names from GetGems
    supabase.functions
      .invoke("getgems-api", {
        body: { action: "sync_marketplace_names" },
      })
      .catch((err) => console.warn("Marketplace name sync failed:", err));
    await refetchFloorPrices();
    toast.success("Floor prices synced successfully");
  };

  const toggleWallet = (walletId: string) => {
    setSelectedWalletIds((prev) => {
      const next = new Set(prev);
      if (next.has(walletId)) next.delete(walletId);
      else next.add(walletId);
      return next;
    });
  };

  const toggleTelegram = (telegramAccountId: string) => {
    setSelectedTelegramIds((prev) => {
      const next = new Set(prev);
      if (next.has(telegramAccountId)) next.delete(telegramAccountId);
      else next.add(telegramAccountId);
      return next;
    });
  };

  // Build wallet-level collection groups for aggregation
  const walletCollectionGroups = useMemo(() => {
    const groups = new Map<string, Map<string, number>>();
    selectedWalletIds.forEach((walletId) => {
      const countMap = new Map<string, number>();
      nfts
        .filter((n) => n.walletId === walletId && n.collectionAddress && !EXCLUDED_COLLECTIONS.has(n.collection || ""))
        .forEach((n) => {
          countMap.set(n.collectionAddress!, (countMap.get(n.collectionAddress!) || 0) + 1);
        });
      // Backfill historical collections at count 0 so the chart shows a line down to zero
      if (countMap.size === 0) {
        uniqueCollections.forEach((col) => {
          if (!EXCLUDED_COLLECTIONS.has(col.name)) {
            countMap.set(col.address, 0);
          }
        });
      }
      groups.set(`wallet:${walletId}`, countMap);
    });
    selectedTelegramIds.forEach((telegramId) => {
      const countMap = new Map<string, number>();
      goodiesNfts
        .filter(
          (n) => n.walletId === telegramId && n.collectionAddress && !EXCLUDED_COLLECTIONS.has(n.collection || ""),
        )
        .forEach((n) => {
          countMap.set(n.collectionAddress!, (countMap.get(n.collectionAddress!) || 0) + 1);
        });
      if (countMap.size === 0) {
        uniqueCollections.forEach((col) => {
          if (!EXCLUDED_COLLECTIONS.has(col.name)) {
            countMap.set(col.address, 0);
          }
        });
      }
      groups.set(`telegram:${telegramId}`, countMap);
    });
    return groups;
  }, [selectedWalletIds, nfts, selectedTelegramIds, goodiesNfts, uniqueCollections]);

  // Individual collection selections (not via wallet)
  const individualCollections = useMemo(() => selectedCollections, [selectedCollections]);

  // All collection addresses needed (for sync purposes)
  const allSelectedCollections = useMemo(() => {
    const collections = new Set<string>(selectedCollections);
    walletCollectionGroups.forEach((countMap) => {
      countMap.forEach((_, addr) => collections.add(addr));
    });
    return Array.from(collections);
  }, [selectedCollections, walletCollectionGroups]);

  // Build chart data based on all selections
  const chartData = useMemo(() => {
    if (walletCollectionGroups.size > 0 || individualCollections.length > 0) {
      return buildChartDataWithWallets(walletCollectionGroups, individualCollections);
    }
    return [];
  }, [walletCollectionGroups, individualCollections, buildChartDataWithWallets]);

  const isFree = subscriptionTier === "free";

  // Chart lines config - 2 lines per wallet (TON + NFTs, NFTs only for Pro)
  const chartLines = useMemo(() => {
    const colors = [
      "hsl(185 80% 50%)",
      "hsl(200 80% 65%)",
      "hsl(260 70% 60%)",
      "hsl(280 60% 70%)",
      "hsl(30 90% 55%)",
      "hsl(45 85% 60%)",
      "hsl(140 60% 45%)",
      "hsl(160 50% 55%)",
      "hsl(340 70% 55%)",
      "hsl(210 90% 55%)",
    ];
    const lines: Array<{ dataKey: string; name: string; color: string }> = [];
    let colorIdx = 0;

    // Add wallet-level lines: TON balance always; NFT value only for Pro
    selectedWalletIds.forEach((walletId) => {
      const wallet = wallets.find((w) => w.id === walletId);
      const name = wallet?.wallet_name || `Wallet ${wallet?.wallet_address.slice(0, 6) || walletId.slice(0, 6)}...`;

      lines.push({
        dataKey: `wallet:${walletId}:ton`,
        name: `${name} (TON)`,
        color: colors[colorIdx++ % colors.length],
      });
      if (!isFree) {
        lines.push({
          dataKey: `wallet:${walletId}:nft`,
          name: `${name} (NFTs)`,
          color: colors[colorIdx++ % colors.length],
        });
      }
    });

    // Add telegram-level lines: TON balance always; NFT value only for Pro
    selectedTelegramIds.forEach((telegramId) => {
      const gw = goodiesWallets.find((w) => w.telegramAccountId === telegramId);
      const name = gw?.telegramFirstName || gw?.telegramUsername || "Telegram";

      lines.push({
        dataKey: `telegram:${telegramId}:ton`,
        name: `${name} (TON)`,
        color: colors[colorIdx++ % colors.length],
      });
      if (!isFree) {
        lines.push({
          dataKey: `telegram:${telegramId}:nft`,
          name: `${name} (NFTs)`,
          color: colors[colorIdx++ % colors.length],
        });
      }
    });

    // Add individual collection lines (floor price only — Pro only)
    if (!isFree) {
      individualCollections.forEach((addr) => {
        const collection =
          nftCollections.find((c) => c.address === addr) || uniqueCollections.find((c) => c.address === addr);
        lines.push({
          dataKey: addr,
          name: collection?.name || addr.slice(0, 8) + "...",
          color: colors[colorIdx++ % colors.length],
        });
      });
    }

    return lines;
  }, [
    selectedWalletIds,
    selectedTelegramIds,
    individualCollections,
    wallets,
    goodiesWallets,
    nftCollections,
    uniqueCollections,
    isFree,
  ]);

  // Split wallets — sort by display_order only (user controls order via drag)
  const linkedWallets = useMemo(
    () => wallets.filter((w) => w.connection_type === "linked").sort((a, b) => a.display_order - b.display_order),
    [wallets],
  );
  const trackedWallets = useMemo(
    () => wallets.filter((w) => w.connection_type === "tracked").sort((a, b) => a.display_order - b.display_order),
    [wallets],
  );

  const sortedGoodiesWallets = useMemo(() => {
    return [...goodiesWallets].sort((a, b) => {
      const aOrder = telegramAccounts.find((t) => t.telegram_id === a.telegramId)?.display_order ?? 0;
      const bOrder = telegramAccounts.find((t) => t.telegram_id === b.telegramId)?.display_order ?? 0;
      return aOrder - bOrder;
    });
  }, [goodiesWallets, telegramAccounts]);

  // Calculate NFT portfolio value for a wallet based on latest floor prices
  const getWalletNftValue = useCallback(
    (walletId: string, walletNfts: NFTData[]): number => {
      let total = 0;
      for (const nft of walletNfts) {
        if (nft.collectionAddress && !EXCLUDED_COLLECTIONS.has(nft.collection || "")) {
          const floorPrice = latestFloorPrices.get(nft.collectionAddress);
          if (floorPrice) {
            total += floorPrice;
          }
        }
      }
      return total;
    },
    [latestFloorPrices],
  );

  const handleReorderWallets = useCallback(
    async (reorderedWallets: WalletData[], connectionType: "linked" | "tracked") => {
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

  // Grace period excess
  const maxFreeWallets = 2;
  const maxFreeTrackedWallets = 2;
  const maxFreeTelegram = 1;
  const excessLinkedIds = new Set<string>();
  const excessTrackedIds = new Set<string>();
  const excessTelegramIds = new Set<string>();
  if (isInGracePeriod) {
    const nonPrimaryLinked = linkedWallets.filter((w) => !w.is_primary);
    if (nonPrimaryLinked.length + 1 > maxFreeWallets) {
      nonPrimaryLinked.slice(maxFreeWallets - 1).forEach((w) => excessLinkedIds.add(w.id));
    }
    trackedWallets.slice(maxFreeTrackedWallets).forEach((w) => excessTrackedIds.add(w.id));
    const nonPrimaryTelegram = telegramAccounts.filter((a) => !a.is_primary);
    if (nonPrimaryTelegram.length + 1 > maxFreeTelegram) {
      nonPrimaryTelegram.slice(maxFreeTelegram - 1).forEach((a) => excessTelegramIds.add(a.id));
    }
  }
  const allExcessIds = new Set([...excessLinkedIds, ...excessTrackedIds]);

  return (
    <div className="min-h-screen overflow-x-hidden">
      <Header />

      <main className="container px-4 sm:px-6 lg:px-8 py-6 sm:py-8 overflow-hidden">
        <div className="flex items-center justify-between mb-6">
          <h1 className="font-display text-xl sm:text-2xl font-bold flex items-center gap-2">
            <BarChart3 className="h-5 w-5 sm:h-6 sm:w-6 text-primary" />
            Analytics
          </h1>
        </div>

        <Tabs defaultValue="charts" className="w-full" onValueChange={(val) => setActiveTab(val)}>
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-6">
            <TabsList className="bg-muted/30 border border-border/50 p-1">
              {(
                [
                  { value: "charts", label: "Charts", icon: BarChart3 },
                  { value: "history", label: "History", icon: Send },
                ] as const
              ).map((tab) => (
                <TabsTrigger
                  key={tab.value}
                  value={tab.value}
                  className="relative gap-1.5 bg-transparent data-[state=active]:bg-transparent data-[state=active]:text-primary-foreground data-[state=active]:shadow-none text-muted-foreground hover:text-foreground transition-colors duration-200"
                >
                  {activeTab === tab.value && (
                    <motion.span
                      layoutId="analytics-tab-pill"
                      className="absolute inset-0 rounded-md bg-primary shadow-sm"
                      transition={{ type: "spring", stiffness: 380, damping: 30 }}
                    />
                  )}
                  <span className="relative z-10 flex items-center gap-1.5">
                    <tab.icon className="h-3.5 w-3.5" />
                    {tab.label}
                  </span>
                </TabsTrigger>
              ))}
            </TabsList>
            {activeTab === "charts" && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleSyncFloorPrices}
                disabled={isSyncing || nftCollections.length === 0}
              >
                <RefreshCw className={`h-3.5 w-3.5 sm:mr-1.5 ${isSyncing ? "animate-spin" : ""}`} />
                <span className="hidden sm:inline">{isSyncing ? "Syncing..." : "Sync Floor Prices"}</span>
              </Button>
            )}
          </div>

          {/* ── Charts Tab ── */}
          <TabsContent value="charts">
            {/* Chart Section */}
            <div className="glass-card rounded-xl p-6 mb-6">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display text-lg font-semibold">Value Performance</h2>
                <Select value={timeframe} onValueChange={(val) => setTimeframe(val as TimeframeKey)}>
                  <SelectTrigger className="w-[160px] h-8 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TIMEFRAME_OPTIONS.map((opt) => (
                      <SelectItem key={opt.key} value={opt.key}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <AnalyticsChart data={chartData} lines={chartLines} isLoading={isLoadingAnalytics} />

              {/* Instruction */}
              <div className="mt-4 flex items-start gap-2 text-sm text-muted-foreground">
                <Info className="h-4 w-4 shrink-0 mt-0.5" />
                <p>
                  Select a wallet{!isFree ? " or NFT collection" : ""} below to preview its value performance in the
                  chart. Select multiple to compare them side by side.
                </p>
              </div>

              {/* Collection selector — Pro only */}
              {!isFree &&
                (nftCollections.length > 0 ? (
                  <div className="mt-4">
                    <p className="text-xs text-muted-foreground mb-2">NFT Collections</p>
                    <NftCollectionFilters
                      marketplaces={nftMarketplaces}
                      collections={nftCollections}
                      selectedMarketplaces={selectedMarketplaces}
                      selectedCollections={selectedCollections}
                      onMarketplacesChange={setSelectedMarketplaces}
                      onCollectionsChange={setSelectedCollections}
                    />
                    {/* Selected collection stat cards */}
                    {selectedCollections.length > 0 && (
                      <div className="flex flex-wrap items-start gap-2 mt-2">
                        {selectedCollections.map((addr) => {
                          const col = nftCollections.find((c) => c.address === addr);
                          const stats = collectionStats?.get(addr);
                          const name = col?.name || addr.slice(0, 8);
                          return (
                            <div
                              key={addr}
                              className="relative rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 min-w-[180px] max-w-[220px]"
                            >
                              <div className="flex items-center justify-between gap-1 mb-1.5">
                                <span className="text-xs font-medium text-foreground truncate min-w-0 flex-1">
                                  {name}
                                </span>
                                <button
                                  onClick={() => setSelectedCollections((prev) => prev.filter((a) => a !== addr))}
                                  className="shrink-0 rounded-full hover:bg-primary/20 p-0.5 text-muted-foreground hover:text-foreground transition-colors"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              </div>
                              <div className="grid grid-cols-2 gap-x-3 gap-y-1">
                                <div className="flex items-center gap-1">
                                  <Hash className="h-3 w-3 text-muted-foreground shrink-0" />
                                  <span className="text-[10px] text-muted-foreground">Items</span>
                                  <span className="text-[10px] font-medium text-foreground ml-auto">
                                    {formatCompact(stats?.itemsCount)}
                                  </span>
                                </div>
                                <div className="flex items-center gap-1">
                                  <Users className="h-3 w-3 text-muted-foreground shrink-0" />
                                  <span className="text-[10px] text-muted-foreground">Holders</span>
                                  <span className="text-[10px] font-medium text-foreground ml-auto">
                                    {formatCompact(stats?.holdersCount)}
                                  </span>
                                </div>
                                <div className="flex items-center gap-1">
                                  <TrendingUp className="h-3 w-3 text-muted-foreground shrink-0" />
                                  <span className="text-[10px] text-muted-foreground">Floor</span>
                                  <span className="text-[10px] font-medium text-primary ml-auto flex items-center gap-0.5">
                                    {stats ? (
                                      <>
                                        {stats.priceDirection === 1 && (
                                          <Triangle className="h-2.5 w-2.5 text-green-500 fill-green-500 shrink-0" />
                                        )}
                                        {stats.priceDirection === -1 && (
                                          <Triangle className="h-2.5 w-2.5 text-red-500 fill-red-500 rotate-180 shrink-0" />
                                        )}
                                        {formatTon(stats.floorPriceTon)}
                                      </>
                                    ) : (
                                      "—"
                                    )}
                                  </span>
                                </div>
                                <div className="flex items-center gap-1">
                                  <BarChart3 className="h-3 w-3 text-muted-foreground shrink-0" />
                                  <span className="text-[10px] text-muted-foreground">Vol</span>
                                  <span className="text-[10px] font-medium text-foreground ml-auto">
                                    {formatTon(stats?.totalVolumeSoldTon)}
                                  </span>
                                </div>
                              </div>
                              {stats?.marketplaceName && (
                                <div className="flex justify-center mt-1.5">
                                  <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-accent text-accent-foreground">
                                    {stats.marketplaceName}
                                  </span>
                                </div>
                              )}
                            </div>
                          );
                        })}
                        {selectedCollections.length > 1 && (
                          <button
                            onClick={() => setSelectedCollections([])}
                            className="text-[11px] text-muted-foreground hover:text-foreground transition-colors mt-2"
                          >
                            Clear all
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ) : !isLoadingAssets ? (
                  <div className="mt-4 text-center py-4">
                    <p className="text-sm text-muted-foreground">
                      No NFT collections found. Sync your wallets to discover collections, then sync floor prices.
                    </p>
                  </div>
                ) : null)}
            </div>

            {/* Wallet & Telegram Lists */}
            <div className="grid lg:grid-cols-2 gap-8">
              {/* Wallets Column */}
              <div className="space-y-6">
                {/* Linked Wallets */}
                <div>
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="font-display text-xl font-semibold flex items-center space-x-2">
                      <span>Linked Wallets</span>
                      <TooltipInfo content="Wallets linked via TON Connect" />
                    </h2>
                    <Link to="/wallets" className="text-sm text-primary hover:underline">
                      Manage
                    </Link>
                  </div>

                  {isLoading ? (
                    <CardSkeleton />
                  ) : linkedWallets.length === 0 ? (
                    <motion.div
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      className="glass-card p-6 rounded-xl text-center"
                    >
                      <Wallet className="h-8 w-8 mx-auto mb-2 text-muted-foreground" />
                      <p className="text-sm text-muted-foreground">No linked wallets</p>
                    </motion.div>
                  ) : (
                    <div className="space-y-2">
                      {linkedWallets.map((wallet) => (
                        <button
                          key={wallet.id}
                          onClick={() => toggleWallet(wallet.id)}
                          className={`w-full text-left glass-card-hover p-3 rounded-lg flex items-center gap-3 transition-all ${
                            selectedWalletIds.has(wallet.id) ? "border-primary/50 ring-1 ring-primary/30" : ""
                          }`}
                        >
                          <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                            <Wallet className="h-4 w-4 text-primary" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium truncate">
                              {wallet.wallet_name || `Wallet ${wallet.wallet_address.slice(0, 6)}...`}
                            </p>
                            <CopyableAddress address={wallet.wallet_address} className="text-xs" />
                          </div>
                          <div className="text-right shrink-0 space-y-0.5">
                            <p className="text-sm font-medium">
                              {(getWalletBalance(wallet.id)?.balance || 0).toFixed(2)} TON
                              <span className="text-[10px] text-muted-foreground ml-1">
                                ≈ {formatUsdValue(getWalletBalance(wallet.id)?.balance || 0)}
                              </span>
                            </p>
                            {!isFree && (
                              <p className="text-sm font-medium text-primary/80">
                                {(() => {
                                  const nftVal = getWalletNftValue(wallet.id, getWalletNfts(wallet.id));
                                  const usd = nftVal > 0 ? formatUsdValue(nftVal) : null;
                                  return (
                                    <>
                                      NFTs {nftVal.toFixed(2)} TON
                                      {usd && <span className="text-[10px] text-muted-foreground ml-1">≈ {usd}</span>}
                                    </>
                                  );
                                })()}
                              </p>
                            )}
                            {wallet.is_primary && (
                              <Badge variant="outline" className="text-[10px] h-4 border-primary/30 text-primary">
                                Primary
                              </Badge>
                            )}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Tracked Wallets */}
                {trackedWallets.length > 0 && (
                  <div>
                    <div className="flex items-center justify-between mb-4">
                      <h2 className="font-display text-lg font-semibold flex items-center space-x-2 text-muted-foreground">
                        <span>Tracked Wallets</span>
                        <TooltipInfo content="Watch-only wallets" />
                      </h2>
                    </div>
                    <div className="space-y-2">
                      {trackedWallets.map((wallet) => (
                        <button
                          key={wallet.id}
                          onClick={() => toggleWallet(wallet.id)}
                          className={`w-full text-left glass-card-hover p-3 rounded-lg flex items-center gap-3 transition-all ${
                            selectedWalletIds.has(wallet.id) ? "border-primary/50 ring-1 ring-primary/30" : ""
                          }`}
                        >
                          <div className="w-8 h-8 rounded-lg bg-muted/50 flex items-center justify-center shrink-0">
                            <Wallet className="h-4 w-4 text-muted-foreground" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium truncate">
                              {wallet.wallet_name || `Wallet ${wallet.wallet_address.slice(0, 6)}...`}
                            </p>
                            <CopyableAddress address={wallet.wallet_address} className="text-xs" />
                          </div>
                          <div className="text-right shrink-0 space-y-0.5">
                            <p className="text-sm font-medium">
                              {(getWalletBalance(wallet.id)?.balance || 0).toFixed(2)} TON
                              <span className="text-[10px] text-muted-foreground ml-1">
                                ≈ {formatUsdValue(getWalletBalance(wallet.id)?.balance || 0)}
                              </span>
                            </p>
                            {!isFree && (
                              <p className="text-sm font-medium text-primary/80">
                                {(() => {
                                  const nftVal = getWalletNftValue(wallet.id, getWalletNfts(wallet.id));
                                  const usd = nftVal > 0 ? formatUsdValue(nftVal) : null;
                                  return (
                                    <>
                                      NFTs {nftVal.toFixed(2)} TON
                                      {usd && <span className="text-[10px] text-muted-foreground ml-1">≈ {usd}</span>}
                                    </>
                                  );
                                })()}
                              </p>
                            )}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Telegram Links Column */}
              <div>
                <div className="flex items-center justify-between mb-4">
                  <h2 className="font-display text-xl font-semibold flex items-center space-x-2">
                    <span>Goodies Accounts</span>
                    <TooltipInfo content="Linked Goodies accounts with custodial wallets" />
                  </h2>
                  <Link to="/settings?tab=telegram" className="text-sm text-primary hover:underline">
                    Manage
                  </Link>
                </div>

                {isLoadingGoodies && !hasLoadedGoodies ? (
                  <div className="glass-card p-8 rounded-xl text-center">
                    <Loader2 className="h-8 w-8 mx-auto mb-2 animate-spin text-muted-foreground" />
                    <p className="text-sm text-muted-foreground">Loading custodial wallets...</p>
                  </div>
                ) : sortedGoodiesWallets.length > 0 ? (
                  <div className="space-y-2">
                    {sortedGoodiesWallets.map((wallet) => (
                      <button
                        key={wallet.telegramAccountId}
                        onClick={() => toggleTelegram(wallet.telegramAccountId)}
                        className={`w-full text-left glass-card-hover p-3 rounded-lg flex items-center gap-3 transition-all ${
                          selectedTelegramIds.has(wallet.telegramAccountId)
                            ? "border-primary/50 ring-1 ring-primary/30"
                            : ""
                        }`}
                      >
                        <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                          <Send className="h-4 w-4 text-primary" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium truncate">
                            {wallet.telegramFirstName || wallet.telegramUsername || `Telegram ${wallet.telegramId}`}
                          </p>
                          {wallet.address && <CopyableAddress address={wallet.address} className="text-xs" />}
                        </div>
                        <div className="text-right shrink-0 space-y-0.5">
                          <p className="text-sm font-medium">{(wallet.balance ?? 0).toFixed(2)} TON</p>
                          {!isFree && (
                            <p className="text-sm font-medium text-primary/80">
                              {(() => {
                                const tgNfts = goodiesNfts.filter((n) => n.walletId === wallet.telegramAccountId);
                                let nftValue = 0;
                                for (const nft of tgNfts) {
                                  if (nft.collectionAddress) {
                                    const fp =
                                      latestFloorPrices.get(nft.collectionAddress) ??
                                      collectionStats.get(nft.collectionAddress)?.floorPriceTon;
                                    if (typeof fp === "number") nftValue += fp;
                                  }
                                }
                                const usd = nftValue > 0 ? formatUsdValue(nftValue) : null;
                                return (
                                  <>
                                    {nftValue.toFixed(2)} TON
                                    <span className="text-[10px] text-muted-foreground ml-1">NFTs</span>
                                    {usd && <span className="text-[10px] text-muted-foreground ml-1">≈ {usd}</span>}
                                  </>
                                );
                              })()}
                            </p>
                          )}
                        </div>
                      </button>
                    ))}
                  </div>
                ) : (
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    className="glass-card p-6 rounded-xl text-center"
                  >
                    <Send className="h-8 w-8 mx-auto mb-2 text-muted-foreground" />
                    <p className="text-sm text-muted-foreground">No Goodies accounts linked</p>
                  </motion.div>
                )}
              </div>
            </div>
          </TabsContent>

          {/* ── History Tab ── */}
          <TabsContent value="history">
            <TransactionHistory
              transactions={transactions}
              summary={txSummary}
              isLoading={isLoadingHistory}
              wallets={wallets.map((w) => ({
                id: w.id,
                wallet_name: w.wallet_name,
                wallet_address: w.wallet_address,
                connection_type: w.connection_type,
              }))}
              telegramAccounts={telegramAccounts.map((t) => ({
                id: t.id,
                telegram_username: t.telegram_username,
                telegram_first_name: t.telegram_first_name,
              }))}
              byWallet={txByWallet}
              byTelegram={txByTelegram}
            />
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
}
