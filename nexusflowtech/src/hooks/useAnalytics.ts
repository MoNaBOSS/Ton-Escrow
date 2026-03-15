import { useState, useCallback, useEffect, useMemo, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useAdminSettings } from "@/hooks/useAdminSettings";
import { invalidateFloorPriceCache } from "@/hooks/useLatestFloorPrices";
import { toBounceableAddress } from "@/lib/ton/address";

export type TimeframeKey = "7d" | "14d" | "30d" | "90d" | "1y" | "all";

export interface TimeframeOption {
  key: TimeframeKey;
  label: string;
  days: number | null; // null = all time
}

export const TIMEFRAME_OPTIONS: TimeframeOption[] = [
  { key: "7d", label: "Last 7 days", days: 7 },
  { key: "14d", label: "Last 14 days", days: 14 },
  { key: "30d", label: "Last 30 days", days: 30 },
  { key: "90d", label: "Last 90 days", days: 90 },
  { key: "1y", label: "Last year", days: 365 },
  { key: "all", label: "All time", days: null },
];

export interface FloorPriceRecord {
  id: string;
  collection_address: string;
  collection_name: string | null;
  floor_price_ton: number;
  recorded_at: string;
}

export interface BalanceHistoryRecord {
  wallet_id: string;
  balance_ton: number;
  recorded_at: string;
}

export interface ChartDataPoint {
  date: string;
  timestamp: number;
  [key: string]: string | number; // dynamic keys for each selected collection/wallet
}

interface CollectionInfo {
  address: string;
  name: string;
}

export function useAnalytics() {
  const { user } = useAuth();
  const { settings } = useAdminSettings();
  const networkMode = settings.network_mode || "testnet";
  const [isLoading, setIsLoading] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [floorPriceHistory, setFloorPriceHistory] = useState<FloorPriceRecord[]>([]);
  const [balanceHistory, setBalanceHistory] = useState<BalanceHistoryRecord[]>([]);
  const [timeframe, setTimeframe] = useState<TimeframeKey>("30d");
  const hasFetched = useRef(false);
  const lastNetworkMode = useRef(networkMode);

  // Fetch floor price history from global daily history table
  const fetchHistory = useCallback(async () => {
    if (!user) return;
    setIsLoading(true);
    try {
      const { data, error } = await (supabase
        .from("global_floor_price_history") as any)
        .select("id, collection_address, collection_name, floor_price_ton, recorded_date")
        .order("recorded_date", { ascending: true });

      if (error) {
        console.error("Error fetching floor price history:", error);
      } else {
        // Map recorded_date to recorded_at for compatibility
        const mapped = (data || []).map((r: any) => ({
          id: r.id,
          collection_address: r.collection_address,
          collection_name: r.collection_name,
          floor_price_ton: r.floor_price_ton,
          recorded_at: r.recorded_date + "T00:00:00Z",
        }));
        setFloorPriceHistory(mapped as FloorPriceRecord[]);
      }
    } catch (err) {
      console.error("Failed to fetch history:", err);
    } finally {
      setIsLoading(false);
    }
  }, [user]);

  // Fetch TON balance history from database
  const fetchBalanceHistory = useCallback(async () => {
    if (!user) return;
    try {
      const { data, error } = await supabase
        .from("wallet_balance_history")
        .select("wallet_id, balance_ton, recorded_at")
        .eq("user_id", user.id)
        .eq("network_mode", networkMode)
        .not("wallet_id", "is", null)
        .order("recorded_at", { ascending: true });

      if (!error && data) {
        setBalanceHistory(data as BalanceHistoryRecord[]);
      }
    } catch (err) {
      console.error("Failed to fetch balance history:", err);
    }
  }, [user, networkMode]);

  // Fetch telegram balance history (defined below, referenced here via ref)
  const fetchTelegramBalanceHistoryRef = useRef<() => Promise<void>>();

  useEffect(() => {
    if (hasFetched.current && lastNetworkMode.current === networkMode) return;
    hasFetched.current = true;
    lastNetworkMode.current = networkMode;
    fetchHistory();
    fetchBalanceHistory();
    // Telegram balance history is fetched after the main fetch
    setTimeout(() => fetchTelegramBalanceHistoryRef.current?.(), 100);
  }, [fetchHistory, fetchBalanceHistory, networkMode]);

  // Sync floor prices via edge function, batching collections to avoid timeouts.
  // Processes 3 collections per call with delays between batches.
  const syncFloorPrices = useCallback(
    async (collections: CollectionInfo[]) => {
      if (!user || collections.length === 0) return;
      setIsSyncing(true);
      try {
        const BATCH_SIZE = 10;
        const batches: CollectionInfo[][] = [];
        for (let i = 0; i < collections.length; i += BATCH_SIZE) {
          batches.push(collections.slice(i, i + BATCH_SIZE));
        }

        for (let b = 0; b < batches.length; b++) {
          // Delay between batches to let TonAPI rate limits recover
          if (b > 0) await new Promise((r) => setTimeout(r, 2000));

          console.log(`Syncing batch ${b + 1}/${batches.length} (${batches[b].length} collections)`);

          const { data, error } = await supabase.functions.invoke("getgems-api", {
            body: {
              action: "sync_floor_prices",
              collectionAddresses: batches[b].map((c) => ({
                address: c.address,
                name: c.name,
              })),
              network_mode: networkMode,
            },
          });

          if (error) {
            console.error(`Error syncing batch ${b + 1}:`, error);
          } else {
            console.log(`Batch ${b + 1} synced:`, data);
          }
        }

        invalidateFloorPriceCache();
        await fetchHistory();
      } catch (err) {
        console.error("Failed to sync floor prices:", err);
      } finally {
        setIsSyncing(false);
      }
    },
    [user, fetchHistory, networkMode]
  );

  // Get unique collections from history (normalized to bounceable address)
  const uniqueCollections = useMemo(() => {
    const map = new Map<string, string>();
    floorPriceHistory.forEach((record) => {
      // Normalize raw DB addresses to bounceable for consistent dedup
      const normalized = toBounceableAddress(record.collection_address);
      if (!map.has(normalized)) {
        map.set(
          normalized,
          record.collection_name || normalized.slice(0, 8)
        );
      }
    });
    return Array.from(map.entries()).map(([address, name]) => ({
      address,
      name,
    }));
  }, [floorPriceHistory]);

  // Get latest floor price per collection
  const latestFloorPrices = useMemo(() => {
    const map = new Map<string, number>();
    floorPriceHistory.forEach((record) => {
      const normalized = toBounceableAddress(record.collection_address);
      map.set(normalized, record.floor_price_ton);
      // Also keep original key for backwards compatibility
      map.set(record.collection_address, record.floor_price_ton);
    });
    return map;
  }, [floorPriceHistory]);

  const getTimeframeStartDate = useCallback(() => {
    const option = TIMEFRAME_OPTIONS.find((o) => o.key === timeframe);
    if (!option || option.days === null) return null;

    const start = new Date();
    start.setHours(0, 0, 0, 0);
    // Include today in the range (e.g. 7d => today + previous 6 days)
    start.setDate(start.getDate() - Math.max(option.days - 1, 0));
    return start;
  }, [timeframe]);

  // Filter history by timeframe
  const filteredHistory = useMemo(() => {
    const start = getTimeframeStartDate();
    if (!start) return floorPriceHistory;

    return floorPriceHistory.filter(
      (record) => new Date(record.recorded_at) >= start
    );
  }, [floorPriceHistory, getTimeframeStartDate]);

  // Filter balance history by timeframe
  const filteredBalanceHistory = useMemo(() => {
    const start = getTimeframeStartDate();
    if (!start) return balanceHistory;

    return balanceHistory.filter(
      (record) => new Date(record.recorded_at) >= start
    );
  }, [balanceHistory, getTimeframeStartDate]);

  // Fetch TON balance history for Goodies/telegram accounts
  const fetchTelegramBalanceHistory = useCallback(async () => {
    if (!user) return;
    try {
      const { data, error } = await (supabase
        .from("wallet_balance_history")
        .select("wallet_id, telegram_account_id, balance_ton, recorded_at") as any)
        .eq("user_id", user.id)
        .eq("network_mode", networkMode)
        .not("telegram_account_id", "is", null)
        .order("recorded_at", { ascending: true });

      if (!error && data) {
        // Merge telegram balance history into balanceHistory
        setBalanceHistory((prev) => {
          // Keep wallet-based records, add telegram-based ones
          const walletRecords = prev.filter((r) => !(r as any).telegram_account_id);
          const telegramRecords = (data as any[]).map((r) => ({
            wallet_id: r.telegram_account_id, // Use telegram_account_id as the "wallet_id" key
            balance_ton: r.balance_ton,
            recorded_at: r.recorded_at,
            telegram_account_id: r.telegram_account_id,
          }));
          return [...walletRecords, ...telegramRecords];
        });
      }
    } catch (err) {
      console.error("Failed to fetch telegram balance history:", err);
    }
  }, [user, networkMode]);

  // Record a Goodies wallet balance snapshot
  const recordTelegramBalance = useCallback(
    async (telegramAccountId: string, balanceTon: number) => {
      if (!user) return;
      // Check if we already recorded today
      const today = new Date().toISOString().slice(0, 10);
      const { data: existing } = await (supabase
        .from("wallet_balance_history")
        .select("id")
        .eq("user_id", user.id) as any)
        .eq("telegram_account_id", telegramAccountId)
        .eq("network_mode", networkMode)
        .gte("recorded_at", `${today}T00:00:00Z`)
        .limit(1);

      if (existing && existing.length > 0) return; // Already recorded today

      await supabase.from("wallet_balance_history").insert({
        user_id: user.id,
        telegram_account_id: telegramAccountId,
        balance_ton: balanceTon,
        network_mode: networkMode,
      } as any);
    },
    [user, networkMode]
  );

  // Generate all dates in the current timeframe range
  const generateDateRange = useCallback((): string[] => {
    const end = new Date();
    end.setHours(0, 0, 0, 0);

    let start = getTimeframeStartDate();
    if (!start) {
      // All time: find earliest record
      const allRecords = [...floorPriceHistory, ...balanceHistory];
      if (allRecords.length === 0) return [];
      const earliest = allRecords.reduce((min, r) => {
        const t = new Date(r.recorded_at).getTime();
        return t < min ? t : min;
      }, Infinity);
      start = new Date(earliest);
      start.setHours(0, 0, 0, 0);
    }

    const dates: string[] = [];
    const current = new Date(start);
    while (current <= end) {
      dates.push(
        current.toLocaleDateString("en-US", { month: "short", day: "numeric" })
      );
      current.setDate(current.getDate() + 1);
    }
    return dates;
  }, [getTimeframeStartDate, floorPriceHistory, balanceHistory]);

  // Fill missing days so chart remains continuous across sparse sync dates
  const forwardFillChartData = useCallback(
    (
      sparsePoints: Map<string, ChartDataPoint>,
      allDates: string[],
      keys: string[]
    ): ChartDataPoint[] => {
      if (allDates.length === 0 || keys.length === 0) return [];

      const result: ChartDataPoint[] = [];

      // Backfill missing start-of-range days using first known value in range
      const fallbackByKey: Record<string, number> = {};
      for (const key of keys) {
        for (const date of allDates) {
          const value = sparsePoints.get(date)?.[key];
          if (typeof value === "number") {
            fallbackByKey[key] = value;
            break;
          }
        }
      }

      const lastKnown: Record<string, number> = { ...fallbackByKey };

      for (const date of allDates) {
        const existing = sparsePoints.get(date);
        const point: ChartDataPoint = {
          date,
          timestamp: existing?.timestamp || 0,
        };

        for (const key of keys) {
          const value = existing?.[key];
          if (typeof value === "number") {
            lastKnown[key] = value;
          }

          if (lastKnown[key] !== undefined) {
            point[key] = lastKnown[key];
          }
        }

        if (keys.some((k) => point[k] !== undefined)) {
          result.push(point);
        }
      }

      return result;
    },
    []
  );

  // Build chart data from selected collections (simple, no wallet grouping)
  const buildChartData = useCallback(
    (selectedCollections: string[]): ChartDataPoint[] => {
      if (selectedCollections.length === 0 || filteredHistory.length === 0)
        return [];

      const normalizedSelected = new Set(
        selectedCollections.map((address) => toBounceableAddress(address))
      );

      const relevantRecords = filteredHistory.filter((r) =>
        normalizedSelected.has(toBounceableAddress(r.collection_address))
      );

      const dateMap = new Map<string, ChartDataPoint>();

      relevantRecords.forEach((record) => {
        const date = new Date(record.recorded_at).toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
        });
        const timestamp = new Date(record.recorded_at).getTime();

        if (!dateMap.has(date)) {
          dateMap.set(date, { date, timestamp });
        }

        const point = dateMap.get(date)!;
        const key = toBounceableAddress(record.collection_address);
        point[key] = record.floor_price_ton;
      });

      const allDates = generateDateRange();
      return forwardFillChartData(dateMap, allDates, selectedCollections);
    },
    [filteredHistory, generateDateRange, forwardFillChartData]
  );

  /**
   * Build chart data with wallet-level aggregation and TON balance history.
   * Produces :nft and :ton suffixed keys for each wallet group.
   * walletGroups: map of walletKey -> { collectionAddress -> nftCount }
   * individualCollections: collections selected individually (not via wallet)
   */
  const buildChartDataWithWallets = useCallback(
    (
      walletGroups: Map<string, Map<string, number>>,
      individualCollections: string[]
    ): ChartDataPoint[] => {
      const allAddresses = new Set<string>(
        individualCollections.map((addr) => toBounceableAddress(addr))
      );
      walletGroups.forEach((countMap) =>
        countMap.forEach((_, addr) => allAddresses.add(toBounceableAddress(addr)))
      );

      // Step 1: Group floor price records by date, keeping only the latest
      // price per collection per date (records are sorted ascending by recorded_at)
      const dateCollectionPrices = new Map<string, Map<string, number>>();
      const dateTimestamps = new Map<string, number>();

      if (allAddresses.size > 0 && filteredHistory.length > 0) {
        const relevantRecords = filteredHistory.filter((r) =>
          allAddresses.has(toBounceableAddress(r.collection_address))
        );

        relevantRecords.forEach((record) => {
          const date = new Date(record.recorded_at).toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
          });
          const timestamp = new Date(record.recorded_at).getTime();

          if (!dateTimestamps.has(date) || timestamp > dateTimestamps.get(date)!) {
            dateTimestamps.set(date, timestamp);
          }

          if (!dateCollectionPrices.has(date)) {
            dateCollectionPrices.set(date, new Map());
          }
          // Overwrite with latest record for this date (sorted ascending)
          dateCollectionPrices.get(date)!.set(
            toBounceableAddress(record.collection_address),
            record.floor_price_ton
          );
        });
      }

      // Step 2: Build chart points from deduplicated data
      const dateMap = new Map<string, ChartDataPoint>();

      dateCollectionPrices.forEach((collectionPrices, date) => {
        const timestamp = dateTimestamps.get(date) || 0;
        const point: ChartDataPoint = { date, timestamp };

        // Individual collections (floor price only, no count multiplier)
        individualCollections.forEach((addr) => {
          const normalizedAddr = toBounceableAddress(addr);
          const price = collectionPrices.get(normalizedAddr);
          if (price !== undefined) {
            point[addr] = price;
          }
        });

        // Wallet groups: sum floor_price × nft_count per collection
        walletGroups.forEach((countMap, walletKey) => {
          let total = 0;
          countMap.forEach((count, addr) => {
            const price = collectionPrices.get(toBounceableAddress(addr));
            if (price !== undefined) {
              total += price * count;
            }
          });
        // Always set the key so the line shows 0 instead of disappearing
        point[`${walletKey}:nft`] = parseFloat(total.toFixed(4));
        });

        dateMap.set(date, point);
      });

      // Step 3: Process balance history (TON values) for both wallets and telegram accounts
      const walletIdToKey = new Map<string, string>();
      const telegramIdToKey = new Map<string, string>();
      walletGroups.forEach((_, key) => {
        const colonIdx = key.indexOf(":");
        if (colonIdx > 0) {
          const prefix = key.substring(0, colonIdx);
          const id = key.substring(colonIdx + 1);
          if (prefix === "wallet") {
            walletIdToKey.set(id, key);
          } else if (prefix === "telegram") {
            telegramIdToKey.set(id, key);
          }
        }
      });

      filteredBalanceHistory.forEach((record) => {
        // Check if this is a wallet or telegram balance record
        const isTelegram = !!(record as any).telegram_account_id;
        const lookupId = isTelegram ? (record as any).telegram_account_id : record.wallet_id;
        const keyMap = isTelegram ? telegramIdToKey : walletIdToKey;
        const walletKey = keyMap.get(lookupId);
        if (!walletKey) return;

        const date = new Date(record.recorded_at).toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
        });
        const timestamp = new Date(record.recorded_at).getTime();

        if (!dateMap.has(date)) {
          dateMap.set(date, { date, timestamp });
        }

        const point = dateMap.get(date)!;
        const tonKey = `${walletKey}:ton`;
        point[tonKey] = record.balance_ton;
      });

      if (dateMap.size === 0) return [];

      // Collect all data keys for forward-fill
      const allDataKeys = new Set<string>();
      individualCollections.forEach((addr) => allDataKeys.add(addr));
      walletGroups.forEach((_, walletKey) => {
        allDataKeys.add(`${walletKey}:nft`);
        allDataKeys.add(`${walletKey}:ton`);
      });

      const allDates = generateDateRange();
      return forwardFillChartData(dateMap, allDates, Array.from(allDataKeys));
    },
    [filteredHistory, filteredBalanceHistory, generateDateRange, forwardFillChartData]
  );

  // Keep ref in sync
  fetchTelegramBalanceHistoryRef.current = fetchTelegramBalanceHistory;

  return {
    isLoading,
    isSyncing,
    floorPriceHistory,
    filteredHistory,
    timeframe,
    setTimeframe,
    syncFloorPrices,
    fetchHistory,
    fetchBalanceHistory,
    uniqueCollections,
    latestFloorPrices,
    buildChartData,
    buildChartDataWithWallets,
    recordTelegramBalance,
  };
}
