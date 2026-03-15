import { useState, useCallback, useEffect, useMemo, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { toBounceableAddress } from "@/lib/ton/address";

// Module-level cache – serves only as warm initial state to prevent blank flash.
// It does NOT prevent re-fetching; every mount triggers a fresh DB query.
let _fpCache: { records: { collection_address: string; floor_price_ton: number }[] } | null = null;
let _statsCache: Map<string, CollectionStats> | null = null;

export interface CollectionStats {
  itemsCount: number | null;
  holdersCount: number | null;
  floorPriceTon: number;
  totalVolumeSoldTon: number | null;
  /** 1 = price went up, -1 = price went down, 0 = unchanged / unknown */
  priceDirection: -1 | 0 | 1;
  marketplaceName: string | null;
}

/** Reset the module-level cache so the next mount fetches fresh data. */
export function invalidateFloorPriceCache() {
  _fpCache = null;
  _statsCache = null;
}

const _syncedCollections = new Set<string>();

const normalizeCollectionAddress = (address?: string): string | null => {
  if (!address || typeof address !== "string") return null;
  const trimmed = address.trim();
  if (!trimmed) return null;
  try {
    return toBounceableAddress(trimmed);
  } catch {
    return trimmed;
  }
};

/**
 * Lightweight hook that fetches only the latest floor price per collection.
 * Reads from the shared global_floor_prices table (no user scoping).
 */
export function useLatestFloorPrices() {
  const { user } = useAuth();

  const [records, setRecords] = useState<
    { collection_address: string; floor_price_ton: number }[]
  >(() => (_fpCache ? _fpCache.records : []));

  const [collectionStats, setCollectionStats] = useState<Map<string, CollectionStats>>(
    () => _statsCache ?? new Map()
  );

  const syncingRef = useRef(false);

  const fetchLatest = useCallback(async () => {
    if (!user) return;
    const { data, error } = await (supabase
      .from("global_floor_prices") as any)
      .select("collection_address, floor_price_ton, items_count, holders_count, total_volume_sold_ton, previous_floor_price_ton, marketplace_name");

    if (!error && data) {
      const typed = data as { collection_address: string; floor_price_ton: number; items_count: number | null; holders_count: number | null; total_volume_sold_ton: number | null; previous_floor_price_ton: number | null; marketplace_name: string | null }[];
      _fpCache = { records: typed };
      setRecords(typed);

      // Build stats map
      const statsMap = new Map<string, CollectionStats>();
      typed.forEach((r) => {
        let direction: -1 | 0 | 1 = 0;
        if (r.previous_floor_price_ton !== null && r.previous_floor_price_ton !== undefined) {
          if (r.floor_price_ton > r.previous_floor_price_ton) direction = 1;
          else if (r.floor_price_ton < r.previous_floor_price_ton) direction = -1;
        }
        const stats: CollectionStats = {
          itemsCount: r.items_count,
          holdersCount: r.holders_count,
          floorPriceTon: r.floor_price_ton,
          totalVolumeSoldTon: r.total_volume_sold_ton,
          priceDirection: direction,
          marketplaceName: r.marketplace_name || null,
        };
        statsMap.set(r.collection_address, stats);
        const normalized = normalizeCollectionAddress(r.collection_address);
        if (normalized) statsMap.set(normalized, stats);
      });
      _statsCache = statsMap;
      setCollectionStats(statsMap);
    }
  }, [user]);

  // Always re-fetch from DB on mount (cache only provides instant initial state)
  // Also re-fetch every 5 minutes to pick up cron-synced updates
  useEffect(() => {
    fetchLatest();
    const interval = setInterval(fetchLatest, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, [fetchLatest]);

  // Build map of latest floor price per collection
  const latestFloorPrices = useMemo(() => {
    const map = new Map<string, number>();
    records.forEach((r) => {
      map.set(r.collection_address, r.floor_price_ton);
      const normalized = normalizeCollectionAddress(r.collection_address);
      if (normalized) map.set(normalized, r.floor_price_ton);
    });
    return map;
  }, [records]);

  const getFloorPrice = useCallback(
    (collectionAddress: string): number | undefined => {
      const normalized = normalizeCollectionAddress(collectionAddress);
      if (normalized) {
        return latestFloorPrices.get(normalized) ?? latestFloorPrices.get(collectionAddress);
      }
      return latestFloorPrices.get(collectionAddress);
    },
    [latestFloorPrices]
  );

  /** Sum floor prices for all NFTs in a wallet */
  const getWalletNftValue = useCallback(
    (nfts: { collectionAddress?: string }[]): number => {
      let total = 0;
      for (const nft of nfts) {
        if (nft.collectionAddress) {
          const fp = latestFloorPrices.get(nft.collectionAddress);
          if (fp) total += fp;
        }
      }
      return total;
    },
    [latestFloorPrices]
  );

  const refetch = useCallback(async () => {
    invalidateFloorPriceCache();
    await fetchLatest();
  }, [fetchLatest]);

  /**
   * Auto-sync floor prices for NFT collections that don't have a price yet.
   * Call this after wallet assets finish syncing.
   */
  const syncMissingFloorPrices = useCallback(
    async (nfts: { collectionAddress?: string; collection?: string }[]) => {
      if (!user || syncingRef.current) return;

      // Collect unique collection addresses that have no floor price AND haven't been synced this session
      const missing: { address: string; name: string }[] = [];
      const seen = new Set<string>();

      for (const nft of nfts) {
        const normalizedAddress = normalizeCollectionAddress(nft.collectionAddress);
        if (!normalizedAddress) continue;
        if (seen.has(normalizedAddress)) continue;
        seen.add(normalizedAddress);

        if (!latestFloorPrices.has(normalizedAddress) && !_syncedCollections.has(normalizedAddress)) {
          missing.push({
            address: normalizedAddress,
            name: nft.collection || normalizedAddress.slice(0, 8),
          });
        }
      }

      if (missing.length === 0) return;

      syncingRef.current = true;
      // Mark as attempted immediately to prevent duplicate calls
      missing.forEach((c) => _syncedCollections.add(c.address));

      try {
        console.log(`[FloorPrices] Auto-syncing ${missing.length} new collection(s)`);

        const BATCH_SIZE = 10;
        for (let i = 0; i < missing.length; i += BATCH_SIZE) {
          if (i > 0) await new Promise((r) => setTimeout(r, 2000));

          const batch = missing.slice(i, i + BATCH_SIZE);
          await supabase.functions.invoke("getgems-api", {
            body: {
              action: "sync_floor_prices",
              collectionAddresses: batch.map((c) => ({
                address: c.address,
                name: c.name,
              })),
            },
          });
        }

        // Refresh from DB after sync
        invalidateFloorPriceCache();
        await fetchLatest();
      } catch (err) {
        console.error("[FloorPrices] Auto-sync failed:", err);
      } finally {
        syncingRef.current = false;
      }
    },
    [user, latestFloorPrices, fetchLatest]
  );

  return { latestFloorPrices, collectionStats, getFloorPrice, getWalletNftValue, refetch, syncMissingFloorPrices };
}
