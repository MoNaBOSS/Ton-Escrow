import type { NFTData } from "@/components/wallets/types";
import type { CollectionStats } from "@/hooks/useLatestFloorPrices";

/**
 * Extract a numeric item number from an NFT name.
 * E.g. "Teddie #1234" → 1234, "My NFT" → Infinity (sorts last)
 */
function extractItemNumber(name: string): number {
  const match = name.match(/#(\d+)/);
  return match ? parseInt(match[1], 10) : Infinity;
}

/**
 * Sort NFTs: group by marketplace → group by collection address → sort by item # ascending.
 * Supports multi-select marketplace and collection filters.
 */
export function sortNftsByMarketplaceAndCollection(
  nfts: NFTData[],
  collectionStats?: Map<string, CollectionStats>,
  marketplaceFilter?: string | string[],
  collectionFilter?: string[]
): NFTData[] {
  let filtered = nfts;

  // Apply marketplace filter
  const mpFilters = normalizeFilter(marketplaceFilter);
  if (mpFilters && collectionStats) {
    filtered = filtered.filter((nft) => {
      if (!nft.collectionAddress) return mpFilters.includes("Other");
      const stats = collectionStats.get(nft.collectionAddress);
      const mp = stats?.marketplaceName || "Other";
      return mpFilters.includes(mp);
    });
  }

  // Apply collection filter
  if (collectionFilter && collectionFilter.length > 0) {
    const colSet = new Set(collectionFilter);
    filtered = filtered.filter((nft) => {
      return nft.collectionAddress ? colSet.has(nft.collectionAddress) : false;
    });
  }

  return [...filtered].sort((a, b) => {
    const mpA = getMarketplace(a, collectionStats);
    const mpB = getMarketplace(b, collectionStats);
    if (mpA !== mpB) {
      if (mpA === "Other") return 1;
      if (mpB === "Other") return -1;
      return mpA.localeCompare(mpB);
    }

    const colA = a.collectionAddress || "";
    const colB = b.collectionAddress || "";
    if (colA !== colB) {
      if (!colA) return 1;
      if (!colB) return -1;
      return colA.localeCompare(colB);
    }

    return extractItemNumber(a.name) - extractItemNumber(b.name);
  });
}

function getMarketplace(nft: NFTData, collectionStats?: Map<string, CollectionStats>): string {
  if (!nft.collectionAddress || !collectionStats) return "Other";
  const stats = collectionStats.get(nft.collectionAddress);
  return stats?.marketplaceName || "Other";
}

/** Normalize a filter value that may be a single string or array. Returns null if "all". */
function normalizeFilter(filter?: string | string[]): string[] | null {
  if (!filter) return null;
  if (typeof filter === "string") {
    return filter === "all" ? null : [filter];
  }
  if (filter.length === 0) return null;
  return filter;
}

/**
 * Get unique marketplace names from a list of NFTs.
 */
export function getUniqueMarketplaces(
  nfts: NFTData[],
  collectionStats?: Map<string, CollectionStats>
): string[] {
  const marketplaces = new Set<string>();
  for (const nft of nfts) {
    marketplaces.add(getMarketplace(nft, collectionStats));
  }
  const sorted = Array.from(marketplaces).sort((a, b) => {
    if (a === "Other") return 1;
    if (b === "Other") return -1;
    return a.localeCompare(b);
  });
  return sorted;
}

export interface CollectionInfo {
  address: string;
  name: string;
  marketplace: string;
  count: number;
}

/**
 * Get unique collections with their name, marketplace, and asset count from NFTs.
 */
export function getUniqueCollections(
  nfts: NFTData[],
  collectionStats?: Map<string, CollectionStats>
): CollectionInfo[] {
  const map = new Map<string, CollectionInfo>();
  for (const nft of nfts) {
    if (!nft.collectionAddress) continue;
    const existing = map.get(nft.collectionAddress);
    if (existing) {
      existing.count++;
      continue;
    }
    const stats = collectionStats?.get(nft.collectionAddress);
    map.set(nft.collectionAddress, {
      address: nft.collectionAddress,
      name: nft.collection || nft.collectionAddress.slice(0, 8),
      marketplace: stats?.marketplaceName || "Other",
      count: 1,
    });
  }
  return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Get unique collections from generic assets (Goodies).
 */
export function getUniqueCollectionsFromAssets<T>(
  assets: T[],
  resolveCollectionKey: (asset: T) => string | undefined,
  collectionStats?: Map<string, CollectionStats>,
  getName?: (asset: T) => string
): CollectionInfo[] {
  const map = new Map<string, CollectionInfo>();
  for (const asset of assets) {
    const key = resolveCollectionKey(asset);
    if (!key) continue;
    const existing = map.get(key);
    if (existing) {
      existing.count++;
      continue;
    }
    const stats = collectionStats?.get(key);
    const name = getName?.(asset) || key.slice(0, 8);
    map.set(key, {
      address: key,
      name,
      marketplace: stats?.marketplaceName || "Other",
      count: 1,
    });
  }
  return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Sort generic assets (Goodies NFTs) by collection key → item number.
 * Supports multi-select marketplace and collection filters.
 */
export function sortAssetsByCollection<T extends { name?: string; [key: string]: unknown }>(
  assets: T[],
  resolveCollectionKey: (asset: T) => string | undefined,
  collectionStats?: Map<string, CollectionStats>,
  marketplaceFilter?: string | string[],
  collectionFilter?: string[]
): T[] {
  let filtered = assets;

  const mpFilters = normalizeFilter(marketplaceFilter);
  if (mpFilters && collectionStats) {
    filtered = filtered.filter((asset) => {
      const colKey = resolveCollectionKey(asset);
      if (!colKey) return mpFilters.includes("Other");
      const stats = collectionStats.get(colKey);
      const mp = stats?.marketplaceName || "Other";
      return mpFilters.includes(mp);
    });
  }

  if (collectionFilter && collectionFilter.length > 0) {
    const colSet = new Set(collectionFilter);
    filtered = filtered.filter((asset) => {
      const colKey = resolveCollectionKey(asset);
      return colKey ? colSet.has(colKey) : false;
    });
  }

  return [...filtered].sort((a, b) => {
    const colA = resolveCollectionKey(a) || "";
    const colB = resolveCollectionKey(b) || "";

    if (collectionStats) {
      const mpA = colA ? (collectionStats.get(colA)?.marketplaceName || "Other") : "Other";
      const mpB = colB ? (collectionStats.get(colB)?.marketplaceName || "Other") : "Other";
      if (mpA !== mpB) {
        if (mpA === "Other") return 1;
        if (mpB === "Other") return -1;
        return mpA.localeCompare(mpB);
      }
    }

    if (colA !== colB) {
      if (!colA) return 1;
      if (!colB) return -1;
      return colA.localeCompare(colB);
    }

    const nameA = (a.name as string) || "";
    const nameB = (b.name as string) || "";
    return extractItemNumber(nameA) - extractItemNumber(nameB);
  });
}

/**
 * Get unique marketplaces from generic assets.
 */
export function getUniqueMarketplacesFromAssets<T>(
  assets: T[],
  resolveCollectionKey: (asset: T) => string | undefined,
  collectionStats?: Map<string, CollectionStats>
): string[] {
  const marketplaces = new Set<string>();
  for (const asset of assets) {
    const colKey = resolveCollectionKey(asset);
    const mp = colKey && collectionStats?.get(colKey)?.marketplaceName || "Other";
    marketplaces.add(mp);
  }
  const sorted = Array.from(marketplaces).sort((a, b) => {
    if (a === "Other") return 1;
    if (b === "Other") return -1;
    return a.localeCompare(b);
  });
  return sorted;
}
