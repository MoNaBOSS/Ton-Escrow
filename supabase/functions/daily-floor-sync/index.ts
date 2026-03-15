import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { Address } from "https://esm.sh/@ton/core@0.63.0";

const PUBLISHED_ORIGIN = "https://nexusflowtech.lovable.app";
const CUSTOM_DOMAIN = "https://nexusflowtech.pro";

function isAllowedOrigin(origin: string): boolean {
  if (origin === PUBLISHED_ORIGIN || origin === CUSTOM_DOMAIN) return true;
  if (/^https:\/\/[a-z0-9-]+\.lovable\.app$/.test(origin)) return true;
  if (/^https:\/\/[a-z0-9-]+\.lovableproject\.com$/.test(origin)) return true;
  return false;
}

function getCorsHeaders(req: Request) {
  const origin = req.headers.get("origin") || "";
  const allowed = isAllowedOrigin(origin) ? origin : PUBLISHED_ORIGIN;
  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
  };
}

const GETGEMS_API_BASE = "https://api.getgems.io/public-api/v1";
const TONAPI_BASE = "https://tonapi.io/v2";

/**
 * Retry-aware fetch with exponential backoff for 429 rate limits.
 */
async function fetchWithRetry(
  url: string,
  options: RequestInit,
  maxRetries = 3
): Promise<Response> {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const res = await fetch(url, options);
    if (res.status === 429 && attempt < maxRetries) {
      const delay = Math.pow(2, attempt + 1) * 1000;
      console.warn(`Rate limited on ${url.slice(0, 80)}, retry in ${delay}ms`);
      await new Promise((r) => setTimeout(r, delay));
      continue;
    }
    return res;
  }
  return fetch(url, options);
}

/**
 * Fetch floor price for a single collection using the GetGems Public API.
 * Falls back to TonAPI only for the collection name if GetGems doesn't provide one.
 */
async function fetchCollectionFloorPrice(
  collectionAddress: string,
  getgemsApiKey: string,
  tonapiKey: string
): Promise<{
  floorPriceTon: number;
  collectionName: string | null;
  marketplaceName: string | null;
  itemsCount: number | null;
  holdersCount: number | null;
  totalVolumeSoldTon: number | null;
} | null> {
  try {
    const getgemsRes = await fetchWithRetry(
      `${GETGEMS_API_BASE}/collection/stats/${collectionAddress}`,
      {
        headers: {
          "Authorization": getgemsApiKey,
          "accept": "application/json",
        },
      }
    );

    if (!getgemsRes.ok) {
      const errText = await getgemsRes.text();
      console.error(`GetGems API failed for ${collectionAddress}: ${getgemsRes.status} - ${errText.slice(0, 200)}`);
      return null;
    }

    const getgemsData = await getgemsRes.json();
    const stats = getgemsData.response || getgemsData;

    let floorPriceTon = 0;
    if (stats.floorPriceNano) {
      floorPriceTon = parseFloat(stats.floorPriceNano) / 1e9;
    } else if (typeof stats.floorPrice === "number") {
      floorPriceTon = stats.floorPrice;
    }

    let collectionName: string | null = stats.name || stats.collectionName || null;
    const marketplaceName: string | null = stats.marketplace?.name || stats.marketplaceName || stats.marketplace_name || null;

    const itemsCount: number | null = typeof stats.itemsCount === "number" ? stats.itemsCount : null;
    const holdersCount: number | null = typeof stats.holders === "number" ? stats.holders : (typeof stats.holdersCount === "number" ? stats.holdersCount : null);
    let totalVolumeSoldTon: number | null = null;
    if (stats.totalVolumeSoldNano) {
      totalVolumeSoldTon = parseFloat(stats.totalVolumeSoldNano) / 1e9;
    } else if (typeof stats.totalVolumeSold === "number") {
      totalVolumeSoldTon = stats.totalVolumeSold;
    }

    if (!collectionName && tonapiKey) {
      try {
        const tonapiHeaders: HeadersInit = { accept: "application/json" };
        if (tonapiKey) tonapiHeaders["Authorization"] = `Bearer ${tonapiKey}`;

        const colRes = await fetchWithRetry(
          `${TONAPI_BASE}/nfts/collections/${collectionAddress}`,
          { headers: tonapiHeaders }
        );
        if (colRes.ok) {
          const colData = await colRes.json();
          collectionName = colData.metadata?.name || null;
        } else {
          await colRes.text();
        }
      } catch {
        // Ignore TonAPI fallback errors
      }
    }

    console.log(
      `${collectionAddress} (${collectionName}): floor=${floorPriceTon} TON, items=${itemsCount}, holders=${holdersCount}, volume=${totalVolumeSoldTon}, marketplace=${marketplaceName}`
    );

    return { floorPriceTon, collectionName, marketplaceName, itemsCount, holdersCount, totalVolumeSoldTon };
  } catch (error) {
    console.error(`Error for ${collectionAddress}:`, error);
    return null;
  }
}

/**
 * Normalize TON addresses to url-safe bounceable format so API/DB address formats match.
 */
function normalizeTonAddress(address?: string | null): string | null {
  if (!address || typeof address !== "string") return null;
  const trimmed = address.trim();
  if (!trimmed) return null;
  try {
    return Address.parse(trimmed).toString({
      urlSafe: true,
      bounceable: true,
      testOnly: false,
    });
  } catch {
    return trimmed;
  }
}

type StickerPage = {
  items: any[];
  nextAfterRaw: unknown;
  nextCursorRaw: unknown;
};

function getAddressLookupKeys(address?: string | null): string[] {
  if (!address || typeof address !== "string") return [];

  const trimmed = address.trim();
  if (!trimmed) return [];

  const keys = new Set<string>([trimmed, trimmed.toLowerCase()]);
  const normalized = normalizeTonAddress(trimmed);
  if (normalized) {
    keys.add(normalized);
    keys.add(normalized.toLowerCase());
  }

  return Array.from(keys);
}

function normalizeCollectionNameKey(name?: string | null): string | null {
  if (!name || typeof name !== "string") return null;
  const normalized = name.trim().toLowerCase().replace(/\s+/g, " ");
  return normalized || null;
}

function extractStickerPage(payload: any): StickerPage {
  const responseObj = payload?.response ?? payload ?? {};

  const items = Array.isArray(responseObj?.items)
    ? responseObj.items
    : Array.isArray(responseObj?.collections)
      ? responseObj.collections
      : Array.isArray(responseObj)
        ? responseObj
        : [];

  return {
    items,
    nextAfterRaw:
      responseObj?.after ??
      responseObj?.pagination?.after ??
      responseObj?.nextAfter ??
      responseObj?.next_after ??
      null,
    nextCursorRaw:
      responseObj?.cursor ??
      responseObj?.nextCursor ??
      responseObj?.next_cursor ??
      responseObj?.pagination?.cursor ??
      responseObj?.pagination?.nextCursor ??
      responseObj?.pagination?.next_cursor ??
      null,
  };
}

function serializePaginationToken(raw: unknown): string | null {
  if (raw == null) return null;

  if (typeof raw === "string") {
    const trimmed = raw.trim();
    return trimmed || null;
  }

  if (typeof raw === "number" || typeof raw === "bigint") {
    return String(raw);
  }

  if (typeof raw === "object") {
    try {
      const json = JSON.stringify(raw);
      return json && json !== "{}" ? json : null;
    } catch {
      return null;
    }
  }

  return null;
}

async function requestStickerPage(
  getgemsApiKey: string,
  limit: number,
  afterToken?: string
): Promise<{ ok: boolean; page?: StickerPage; status?: number; errorText?: string }> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (afterToken) params.set("after", afterToken);

  const res = await fetchWithRetry(
    `${GETGEMS_API_BASE}/stickers/collections?${params.toString()}`,
    {
      headers: {
        "Authorization": getgemsApiKey,
        "accept": "application/json",
      },
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    return { ok: false, status: res.status, errorText: errText.slice(0, 200) };
  }

  const data = await res.json();
  return { ok: true, page: extractStickerPage(data) };
}

/**
 * Fetch ALL sticker collections from GetGems with explicit `after` pagination.
 * Token source can be `after` or `cursor` in response, but request param is always `after`.
 */
async function fetchAllStickerCollections(getgemsApiKey: string): Promise<any[]> {
  const PAGE_LIMIT = 100;
  const MAX_PAGES = 300;
  const PAGE_DELAY_MS = 250;

  const allItems: any[] = [];
  const seenPageFingerprints = new Set<string>();
  const seenAfterTokens = new Set<string>();

  let afterToken: string | null = null;

  for (let pageNumber = 1; pageNumber <= MAX_PAGES; pageNumber++) {
    if (pageNumber > 1 && !afterToken) break;

    if (afterToken) {
      if (seenAfterTokens.has(afterToken)) {
        console.log(`[stickers] repeated after token on page ${pageNumber}, stopping`);
        break;
      }
      seenAfterTokens.add(afterToken);
    }

    const pageResult = await requestStickerPage(getgemsApiKey, PAGE_LIMIT, afterToken ?? undefined);
    if (!pageResult.ok || !pageResult.page) {
      console.error(`GetGems stickers/collections failed on page ${pageNumber}: ${pageResult.status} - ${pageResult.errorText}`);
      break;
    }

    const { items, nextAfterRaw, nextCursorRaw } = pageResult.page;
    if (items.length === 0) break;

    const fingerprint = `${items[0]?.address || items[0]?.collectionAddress || "no-address"}:${items.length}`;
    if (seenPageFingerprints.has(fingerprint)) {
      console.log(`[stickers] page ${pageNumber}: duplicate page detected, stopping`);
      break;
    }
    seenPageFingerprints.add(fingerprint);

    allItems.push(...items);
    console.log(`[stickers] page ${pageNumber}: +${items.length} items (total=${allItems.length})`);

    afterToken = serializePaginationToken(nextAfterRaw) || serializePaginationToken(nextCursorRaw);
    if (!afterToken) break;

    await new Promise((r) => setTimeout(r, PAGE_DELAY_MS));
  }

  console.log(`[stickers] total fetched collections: ${allItems.length}`);
  return allItems;
}

/**
 * Fetch all sticker collections from GetGems to extract marketplace names.
 * Returns both address-based and collection-name-based indexes for resilient matching.
 */
async function fetchMarketplaceNames(
  getgemsApiKey: string
): Promise<{ addressMap: Map<string, string>; nameMap: Map<string, string> }> {
  const addressMap = new Map<string, string>();
  const nameMap = new Map<string, string>();
  try {
    const allItems = await fetchAllStickerCollections(getgemsApiKey);

    for (const col of allItems) {
      const rawAddress = col.address || col.collectionAddress || col.collection_address || null;
      const collectionName = col.name || col.collectionName || col.collection_name || null;
      const marketplaceName = col.marketplace?.name || col.marketplaceName || col.marketplace_name || null;
      if (!marketplaceName) continue;

      if (rawAddress) {
        for (const key of getAddressLookupKeys(rawAddress)) {
          addressMap.set(key, marketplaceName);
        }
      }

      const nameKey = normalizeCollectionNameKey(collectionName);
      if (nameKey) {
        nameMap.set(nameKey, marketplaceName);
      }
    }

    console.log(`Fetched marketplace indexes: addresses=${addressMap.size}, names=${nameMap.size}, collections=${allItems.length}`);
  } catch (error) {
    console.error("Error fetching sticker collections:", error);
  }
  return { addressMap, nameMap };
}

/**
 * Run the full sync process. This is the heavy work that runs in the background.
 *
 * 1. Query cached_assets to find unique collection addresses across all users.
 * 2. Fetch the latest floor price for each collection via GetGems API (deduplicated).
 * 3. Insert a floor price record for each user who holds NFTs from that collection.
 * 4. Sync marketplace names from GetGems stickers/collections endpoint.
 */
async function runSync() {
  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  );

  const getgemsApiKey = Deno.env.get("GETGEMS_API_KEY") || "";
  const tonapiKey = Deno.env.get("TONAPI_KEY") || "";
  console.log("Starting floor price sync via GetGems API...");

  // Step 1: Get all unique collection addresses from cached_assets
  const { data: assets, error: assetsError } = await supabase
    .from("cached_assets")
    .select("asset_metadata, wallet_id")
    .eq("asset_type", "nft")
    .not("asset_metadata", "is", null);

  if (assetsError || !assets || assets.length === 0) {
    console.log(assetsError ? `Error: ${assetsError.message}` : "No NFT assets found.");
    return;
  }

  // Step 2: Get wallet -> user_id mapping
  const walletIds = [...new Set(assets.map((a) => a.wallet_id))];
  const { data: wallets, error: walletsError } = await supabase
    .from("wallets")
    .select("id, user_id")
    .in("id", walletIds);

  if (walletsError || !wallets) {
    console.error("Error fetching wallets:", walletsError);
    return;
  }

  const walletUserMap = new Map<string, string>();
  wallets.forEach((w) => walletUserMap.set(w.id, w.user_id));

  // Step 3: Build collection -> set of user_ids (with network mode)
  const collectionUsers = new Map<string, { userIds: Set<string>; name: string | null; networkMode: string }>();

  for (const asset of assets) {
    const metadata = asset.asset_metadata as Record<string, unknown> | null;
    const collAddr = metadata?.collectionAddress as string | undefined;
    if (!collAddr) continue;

    const userId = walletUserMap.get(asset.wallet_id);
    if (!userId) continue;

    const assetNetwork = (metadata?.networkMode as string) || "testnet";

    if (!collectionUsers.has(collAddr)) {
      collectionUsers.set(collAddr, {
        userIds: new Set(),
        name: (metadata?.collection as string) || null,
        networkMode: assetNetwork,
      });
    }
    collectionUsers.get(collAddr)!.userIds.add(userId);
  }

  const uniqueCollections = Array.from(collectionUsers.entries());
  console.log(`Found ${uniqueCollections.length} unique collections across ${wallets.length} wallets`);

  // Step 4: Fetch floor prices sequentially with 1s delays (GetGems allows 400 req/5min)
  let synced = 0;
  let failed = 0;

  for (let i = 0; i < uniqueCollections.length; i++) {
    const [collAddr, { userIds, name, networkMode }] = uniqueCollections[i];

    // 1s delay between collections
    if (i > 0) await new Promise((r) => setTimeout(r, 1000));

    const result = await fetchCollectionFloorPrice(collAddr, getgemsApiKey, tonapiKey);
    if (!result) {
      failed++;
      console.warn(`Failed to fetch floor price for ${collAddr}`);
      continue;
    }

    // Fetch current price from global cache to save as previous
    const { data: existingRow } = await supabase
      .from("global_floor_prices")
      .select("floor_price_ton, marketplace_name")
      .eq("collection_address", collAddr)
      .maybeSingle();

    const previousPrice = existingRow ? existingRow.floor_price_ton : null;

    // Upsert into global shared cache
    await supabase.from("global_floor_prices").upsert(
      {
        collection_address: collAddr,
        collection_name: result.collectionName || name || null,
        marketplace_name: result.marketplaceName || existingRow?.marketplace_name || null,
        floor_price_ton: result.floorPriceTon,
        previous_floor_price_ton: previousPrice,
        items_count: result.itemsCount,
        holders_count: result.holdersCount,
        total_volume_sold_ton: result.totalVolumeSoldTon,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "collection_address" }
    );

    // Upsert into global floor price history (one record per collection per day)
    await supabase.from("global_floor_price_history").upsert(
      {
        collection_address: collAddr,
        collection_name: result.collectionName || name || null,
        floor_price_ton: result.floorPriceTon,
        recorded_date: new Date().toISOString().slice(0, 10),
      },
      { onConflict: "collection_address,recorded_date" }
    );

    // Insert per-user history records
    const inserts = Array.from(userIds).map((uid) => ({
      user_id: uid,
      collection_address: collAddr,
      collection_name: result.collectionName || name || null,
      floor_price_ton: result.floorPriceTon,
      network_mode: networkMode,
    }));

    const { error: insertError } = await supabase
      .from("collection_floor_prices")
      .insert(inserts);

    if (insertError) {
      console.error(`Error inserting for ${collAddr}:`, insertError);
      failed++;
    } else {
      synced++;
    }
  }

  console.log(`Daily sync complete: ${synced}/${uniqueCollections.length} synced, ${failed} failed`);

  console.log("Syncing marketplace names...");
  const { addressMap, nameMap } = await fetchMarketplaceNames(getgemsApiKey);
  if (addressMap.size > 0 || nameMap.size > 0) {
    const { data: globalRows, error: globalRowsError } = await supabase
      .from("global_floor_prices")
      .select("id, collection_address, collection_name, marketplace_name");

    if (globalRowsError) {
      console.error("Failed to read global floor prices for marketplace sync:", globalRowsError);
      return;
    }

    const updatesById = new Map<string, string>();
    const unresolvedRows: Array<{ id: string; collection_address: string; collection_name: string | null; marketplace_name: string | null }> = [];

    for (const row of globalRows || []) {
      const nameKey = normalizeCollectionNameKey(row.collection_name);
      const marketplaceName =
        getAddressLookupKeys(row.collection_address)
          .map((key) => addressMap.get(key))
          .find((name): name is string => Boolean(name)) ||
        (nameKey ? nameMap.get(nameKey) || null : null);

      if (marketplaceName) {
        if (marketplaceName !== row.marketplace_name) {
          updatesById.set(row.id, marketplaceName);
        }
        continue;
      }

      if (!row.marketplace_name) {
        unresolvedRows.push(row);
      }
    }

    for (let i = 0; i < unresolvedRows.length; i++) {
      if (i > 0) await new Promise((r) => setTimeout(r, 250));

      const row = unresolvedRows[i];
      const fallback = await fetchCollectionFloorPrice(row.collection_address, getgemsApiKey, tonapiKey);
      const fallbackMarketplace = fallback?.marketplaceName || null;
      if (fallbackMarketplace) {
        updatesById.set(row.id, fallbackMarketplace);
      }
    }

    const updates = Array.from(updatesById.entries()).map(([id, marketplace_name]) => ({
      id,
      marketplace_name,
    }));

    let mpUpdated = 0;
    const chunkSize = 200;
    for (let i = 0; i < updates.length; i += chunkSize) {
      const chunk = updates.slice(i, i + chunkSize);
      const { error } = await supabase
        .from("global_floor_prices")
        .upsert(chunk, { onConflict: "id" });
      if (!error) mpUpdated += chunk.length;
    }

    console.log(`Updated marketplace names for ${mpUpdated} tracked collections (source addresses=${addressMap.size}, source names=${nameMap.size})`);
  }

  // Step 6: Snapshot wallet TON balances
  await syncWalletBalances();
}

/**
 * Snapshot TON balances for all user wallets and telegram accounts server-side.
 * Uses service role to bypass RLS. Skips wallets that already have a snapshot for today.
 */
async function syncWalletBalances() {
  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  );

  const tonapiKey = Deno.env.get("TONAPI_KEY") || "";

  // Determine network mode from admin_settings
  const { data: adminSettings } = await supabase
    .from("admin_settings")
    .select("network_mode")
    .limit(1)
    .maybeSingle();

  const networkMode = adminSettings?.network_mode || "testnet";
  const tonApiBase = networkMode === "mainnet"
    ? "https://tonapi.io/v2"
    : "https://testnet.tonapi.io/v2";

  console.log(`[balance-sync] Starting wallet balance sync (network: ${networkMode})`);

  // --- Part 1: Regular wallets ---
  const { data: allWallets, error: walletsErr } = await supabase
    .from("wallets")
    .select("id, user_id, wallet_address")
    .eq("is_active", true);

  if (walletsErr || !allWallets) {
    console.error("[balance-sync] Error fetching wallets:", walletsErr);
    return;
  }

  const today = new Date().toISOString().slice(0, 10); // YYYY-MM-DD

  // Fetch existing snapshots for today to skip duplicates (batch query)
  const walletIds = allWallets.map((w) => w.id);
  const { data: existingSnapshots } = await supabase
    .from("wallet_balance_history")
    .select("wallet_id, telegram_account_id, recorded_at")
    .gte("recorded_at", `${today}T00:00:00Z`)
    .lt("recorded_at", `${today}T23:59:59Z`);

  const snappedWalletIds = new Set(
    (existingSnapshots || [])
      .filter((s) => s.wallet_id && !s.telegram_account_id)
      .map((s) => s.wallet_id)
  );

  const walletsToSync = allWallets.filter((w) => !snappedWalletIds.has(w.id));
  console.log(`[balance-sync] ${walletsToSync.length}/${allWallets.length} wallets need balance snapshot today`);

  let walletSynced = 0;
  let walletFailed = 0;

  for (let i = 0; i < walletsToSync.length; i++) {
    if (i > 0) await new Promise((r) => setTimeout(r, 500));

    const wallet = walletsToSync[i];
    try {
      const addr = normalizeTonAddress(wallet.wallet_address) || wallet.wallet_address;
      const headers: HeadersInit = { accept: "application/json" };
      if (tonapiKey) headers["Authorization"] = `Bearer ${tonapiKey}`;

      const res = await fetchWithRetry(`${tonApiBase}/accounts/${addr}`, { headers });
      if (!res.ok) {
        const errText = await res.text();
        console.warn(`[balance-sync] TonAPI failed for wallet ${wallet.id}: ${res.status} - ${errText.slice(0, 100)}`);
        walletFailed++;
        continue;
      }

      const accountData = await res.json();
      const balanceTon = parseInt(accountData.balance || "0", 10) / 1e9;

      const { error: insertErr } = await supabase
        .from("wallet_balance_history")
        .insert({
          user_id: wallet.user_id,
          wallet_id: wallet.id,
          balance_ton: balanceTon,
          network_mode: networkMode,
        });

      if (insertErr) {
        console.warn(`[balance-sync] Insert failed for wallet ${wallet.id}:`, insertErr.message);
        walletFailed++;
      } else {
        walletSynced++;
      }
    } catch (err) {
      console.warn(`[balance-sync] Error syncing wallet ${wallet.id}:`, err);
      walletFailed++;
    }
  }

  console.log(`[balance-sync] Wallets done: ${walletSynced} synced, ${walletFailed} failed`);

  // --- Part 2: Telegram/Goodies accounts ---
  const { data: telegramAccounts, error: tgErr } = await supabase
    .from("telegram_accounts")
    .select("id, user_id, goodies_access_token, goodies_refresh_token, goodies_token_expires_at");

  if (tgErr || !telegramAccounts) {
    console.error("[balance-sync] Error fetching telegram accounts:", tgErr);
    return;
  }

  const accountsWithTokens = telegramAccounts.filter((a) => a.goodies_access_token);
  const snappedTelegramIds = new Set(
    (existingSnapshots || [])
      .filter((s) => s.telegram_account_id)
      .map((s) => s.telegram_account_id)
  );

  const telegramToSync = accountsWithTokens.filter((a) => !snappedTelegramIds.has(a.id));
  console.log(`[balance-sync] ${telegramToSync.length}/${accountsWithTokens.length} telegram accounts need balance snapshot today`);

  let tgSynced = 0;
  let tgFailed = 0;

  // Resolve Goodies API base
  const goodiesApiBase = (adminSettings as any)?.goodies_environment === "production"
    ? "https://api-prod.goodies.study"
    : "https://api-devel.goodies.study";

  for (let i = 0; i < telegramToSync.length; i++) {
    if (i > 0) await new Promise((r) => setTimeout(r, 500));

    const account = telegramToSync[i];
    try {
      // Check if token is expired, try refresh
      let accessToken = account.goodies_access_token;
      const expiresAt = account.goodies_token_expires_at;
      if (expiresAt && new Date(expiresAt) < new Date() && account.goodies_refresh_token) {
        // Skip expired tokens — refresh is complex and handled by goodies-api function
        console.log(`[balance-sync] Skipping telegram ${account.id}: token expired`);
        continue;
      }

      // Fetch wallet address from Goodies
      const walletRes = await fetchWithRetry(`${goodiesApiBase}/api/ton-wallet`, {
        headers: {
          "Authorization": `Bearer ${accessToken}`,
          "accept": "application/json",
        },
      });

      if (!walletRes.ok) {
        console.warn(`[balance-sync] Goodies wallet fetch failed for ${account.id}: ${walletRes.status}`);
        tgFailed++;
        continue;
      }

      const walletData = await walletRes.json();
      const rawAddress = walletData.address || walletData.wallet_address || walletData.raw_address;
      if (!rawAddress) {
        console.warn(`[balance-sync] No wallet address for telegram account ${account.id}`);
        tgFailed++;
        continue;
      }

      // Fetch balance from TonAPI (Goodies wallets are always mainnet)
      const addr = normalizeTonAddress(rawAddress) || rawAddress;
      const headers: HeadersInit = { accept: "application/json" };
      if (tonapiKey) headers["Authorization"] = `Bearer ${tonapiKey}`;

      const balRes = await fetchWithRetry(`https://tonapi.io/v2/accounts/${addr}`, { headers });
      if (!balRes.ok) {
        console.warn(`[balance-sync] TonAPI failed for telegram ${account.id}: ${balRes.status}`);
        tgFailed++;
        continue;
      }

      const balData = await balRes.json();
      const balanceTon = parseInt(balData.balance || "0", 10) / 1e9;

      const { error: insertErr } = await supabase
        .from("wallet_balance_history")
        .insert({
          user_id: account.user_id,
          telegram_account_id: account.id,
          balance_ton: balanceTon,
          network_mode: networkMode,
        });

      if (insertErr) {
        console.warn(`[balance-sync] Insert failed for telegram ${account.id}:`, insertErr.message);
        tgFailed++;
      } else {
        tgSynced++;
      }
    } catch (err) {
      console.warn(`[balance-sync] Error syncing telegram ${account.id}:`, err);
      tgFailed++;
    }
  }

  console.log(`[balance-sync] Telegram done: ${tgSynced} synced, ${tgFailed} failed`);
  console.log(`[balance-sync] Complete: ${walletSynced + tgSynced} total snapshots recorded`);
}

Deno.serve(async (req) => {
  const corsHeaders = getCorsHeaders(req);
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  // Authenticate: require service role key or CRON_API_KEY
  const authHeader = req.headers.get("authorization") || "";
  const apiKey = req.headers.get("x-api-key") || "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const cronApiKey = Deno.env.get("CRON_API_KEY") || "";

  const isServiceRole = serviceRoleKey && authHeader === `Bearer ${serviceRoleKey}`;
  const isCronKey = cronApiKey && apiKey === cronApiKey;

  if (!isServiceRole && !isCronKey) {
    return new Response(
      JSON.stringify({ error: "Unauthorized" }),
      { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  // Await sync fully before returning — Deno edge functions kill the isolate after response
  try {
    await runSync();
    return new Response(
      JSON.stringify({ success: true, message: "Daily floor price + wallet balance sync completed" }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    console.error("Floor sync error:", err);
    return new Response(
      JSON.stringify({ success: false, error: String(err) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
