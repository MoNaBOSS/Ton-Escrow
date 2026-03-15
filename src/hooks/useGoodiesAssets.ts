import { useState, useCallback, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";

/** Goodies collection ID for Teddie Ultimate */
const TEDDIE_ULTIMATE_GOODIES_COLLECTION_ID = "2c58625f-2edc-4a9b-a91d-2a8d1194ab62";

export interface GoodiesNftAsset {
  id: string;
  name?: string;
  image?: string;
  description?: string;
  _source: "external_nft";
  isExternal?: boolean;
  withdrawPackId?: string;
  stakedTill?: string | null;
  [key: string]: unknown;
}

export interface GoodiesOffchainAsset {
  id: string;
  name?: string;
  image?: string;
  description?: string;
  _source: "unwrapped_pack" | "blindbox";
  possibleDrops?: GoodiesPossibleDrop[];
  stakedTill?: string | null;
  isMintable?: boolean;
  isNonTradeable?: boolean;
  [key: string]: unknown;
}

export interface GoodiesPossibleDrop {
  id?: string;
  name?: string;
  image?: string;
  probability?: number;
  [key: string]: unknown;
}

interface AccountAssets {
  nfts: GoodiesNftAsset[];
  offchain: GoodiesOffchainAsset[];
  isLoading: boolean;
  lastFetched: number;
}

const CACHE_TTL = 60_000; // 1 minute

// Module-level cache — survives unmounts during navigation
const _assetsCache: Record<string, AccountAssets> = {};

const COLLECTION_STICKY_FIELDS = [
  "collectionAddress",
  "collection",
  "collectionId",
  "collectionName",
  "nftGetGemsCollectionId",
  "externalCollection",
  "externalCollectionId",
] as const;

function mergeNftsWithCachedCollection(
  incoming: GoodiesNftAsset[],
  previous: GoodiesNftAsset[]
): GoodiesNftAsset[] {
  if (!incoming.length || !previous.length) return incoming;

  const prevById = new Map(previous.map((asset) => [asset.id, asset]));

  return incoming.map((asset) => {
    const prev = prevById.get(asset.id);
    if (!prev) return asset;

    const merged: GoodiesNftAsset = { ...asset };

    for (const field of COLLECTION_STICKY_FIELDS) {
      const nextValue = merged[field];
      const prevValue = prev[field];
      if ((nextValue === null || nextValue === undefined || nextValue === "") && prevValue != null) {
        merged[field] = prevValue;
      }
    }

    // Preserve collection hints nested inside metadata when API intermittently omits them.
    const nextMeta = (merged.metadata ?? {}) as Record<string, unknown>;
    const prevMeta = (prev.metadata ?? {}) as Record<string, unknown>;

    const mergedMeta = { ...nextMeta };
    let changedMeta = false;
    for (const key of ["collectionAddress", "collection", "collectionId", "nftGetGemsCollectionId"] as const) {
      if ((mergedMeta[key] === null || mergedMeta[key] === undefined || mergedMeta[key] === "") && prevMeta[key] != null) {
        mergedMeta[key] = prevMeta[key];
        changedMeta = true;
      }
    }

    if (changedMeta) merged.metadata = mergedMeta;

    return merged;
  });
}
export function useGoodiesAssets() {
  const { user } = useAuth();
  const [assetsByAccount, setAssetsByAccount] = useState<Record<string, AccountAssets>>(() => ({ ..._assetsCache }));
  const fetchingRef = useRef<Set<string>>(new Set());
  // Use a ref to avoid stale closure in fetchAssets callback
  const cacheRef = useRef<Record<string, AccountAssets>>({});
  cacheRef.current = assetsByAccount;

  const fetchAssets = useCallback(async (telegramAccountId: string, force = false) => {
    const cached = cacheRef.current[telegramAccountId];
    if (!force && cached && Date.now() - cached.lastFetched < CACHE_TTL) return;
    if (fetchingRef.current.has(telegramAccountId)) return;

    fetchingRef.current.add(telegramAccountId);
    const existing = cacheRef.current[telegramAccountId];
    const hasData = existing && (existing.nfts.length > 0 || existing.offchain.length > 0);
    // Only show loading if no cached data exists — otherwise background-refresh silently
    if (!hasData) {
      setAssetsByAccount(prev => ({
        ...prev,
        [telegramAccountId]: {
          nfts: [],
          offchain: [],
          isLoading: true,
          lastFetched: 0,
        },
      }));
    }

    try {
      const { data, error } = await supabase.functions.invoke("goodies-api", {
        body: { action: "fetch_assets", telegramAccountId },
      });

      if (error || data?.error) {
        console.error("Fetch assets error:", error || data?.error);
        setAssetsByAccount(prev => ({
          ...prev,
          [telegramAccountId]: {
            nfts: prev[telegramAccountId]?.nfts || [],
            offchain: prev[telegramAccountId]?.offchain || [],
            isLoading: false,
            lastFetched: prev[telegramAccountId]?.lastFetched || 0,
          },
        }));
        return;
      }

      const newEntry: AccountAssets = {
        nfts: mergeNftsWithCachedCollection(data.nfts || [], existing?.nfts || []),
        offchain: data.offchain || [],
        isLoading: false,
        lastFetched: Date.now(),
      };
      _assetsCache[telegramAccountId] = newEntry;
      setAssetsByAccount(prev => ({
        ...prev,
        [telegramAccountId]: newEntry,
      }));

      // Teddie Ultimate detection from Goodies assets
      if (user) {
        const hasTeddie = [...newEntry.nfts, ...newEntry.offchain].some((asset) => {
          const a = asset as Record<string, unknown>;
          const meta = (a.metadata ?? {}) as Record<string, unknown>;
          const extCol = (a.externalCollection ?? {}) as Record<string, unknown>;
          const unwrapped = (a.unwrapped ?? {}) as Record<string, unknown>;
          const nft = (a.nft ?? {}) as Record<string, unknown>;
          return (
            a.collectionId === TEDDIE_ULTIMATE_GOODIES_COLLECTION_ID ||
            a.externalCollectionId === TEDDIE_ULTIMATE_GOODIES_COLLECTION_ID ||
            meta.collectionId === TEDDIE_ULTIMATE_GOODIES_COLLECTION_ID ||
            extCol.id === TEDDIE_ULTIMATE_GOODIES_COLLECTION_ID ||
            unwrapped.collectionId === TEDDIE_ULTIMATE_GOODIES_COLLECTION_ID ||
            nft.collectionId === TEDDIE_ULTIMATE_GOODIES_COLLECTION_ID ||
            nft.collection_id === TEDDIE_ULTIMATE_GOODIES_COLLECTION_ID
          );
        });
        if (hasTeddie) {
          // Found locally — set flag immediately
          supabase
            .from("profiles")
            .update({ has_teddie_ultimate: true } as any)
            .eq("user_id", user.id)
            .then(() => {});
        } else {
          // Not found in this Goodies account — ask server for comprehensive check.
          // Server will reset the flag to false if not found in any source.
          supabase.functions
            .invoke("verify-subscription-payment", {
              body: { action: "check_teddie_discount" },
            })
            .then(() => {})
            .catch(() => {});
        }
      }
    } catch (err) {
      console.error("Failed to fetch goodies assets:", err);
      setAssetsByAccount(prev => ({
        ...prev,
        [telegramAccountId]: {
          nfts: prev[telegramAccountId]?.nfts || [],
          offchain: prev[telegramAccountId]?.offchain || [],
          isLoading: false,
          lastFetched: prev[telegramAccountId]?.lastFetched || 0,
        },
      }));
    } finally {
      fetchingRef.current.delete(telegramAccountId);
    }
  }, []); // No deps - uses cacheRef to avoid stale closure

  const getAssets = useCallback((telegramAccountId: string) => {
    return assetsByAccount[telegramAccountId] || _assetsCache[telegramAccountId] || { nfts: [], offchain: [], isLoading: false, lastFetched: 0 };
  }, [assetsByAccount]);

  return { fetchAssets, getAssets };
}
