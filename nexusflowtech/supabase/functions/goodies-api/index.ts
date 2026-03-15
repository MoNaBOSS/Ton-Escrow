import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const PUBLISHED_ORIGIN = "https://nexusflowtech.lovable.app";
const CUSTOM_DOMAIN = "https://nexusflowtech.pro";

const GOODIES_API_BASES: Record<string, string> = {
  devel: "https://api.bazaar-marketplace.devel.cleevio.dev",
  production: "https://api-goodies.cleeviox.com",
};

async function resolveGoodiesApiBase(serviceClient: any): Promise<string> {
  const { data } = await serviceClient.from("admin_settings").select("goodies_environment").limit(1).maybeSingle();
  const env = data?.goodies_environment || "devel";
  return env === "production" ? GOODIES_API_BASES.production : GOODIES_API_BASES.devel;
}

async function resolveGoodiesCredentials(serviceClient: any): Promise<{ clientId: string; clientSecret: string }> {
  const { data } = await serviceClient.from("admin_settings").select("goodies_environment").limit(1).maybeSingle();
  const isProd = data?.goodies_environment === "production";
  return {
    clientId: Deno.env.get(isProd ? "GOODIES_PROD_CLIENT_ID" : "GOODIES_CLIENT_ID") || "",
    clientSecret: Deno.env.get(isProd ? "GOODIES_PROD_CLIENT_SECRET" : "GOODIES_CLIENT_SECRET") || "",
  };
}
const FETCH_TIMEOUT_MS = 15_000; // 15s timeout for read API calls
const MUTATION_TIMEOUT_MS = 60_000; // 60s timeout for write/mutation API calls (withdrawals, mints)

// Mutable per-request API base - resolved from admin_settings at request start
let GOODIES_API_BASE = GOODIES_API_BASES.devel;
let GOODIES_CLIENT_ID_RESOLVED = "";
let GOODIES_CLIENT_SECRET_RESOLVED = "";

function fetchWithTimeout(url: string, init?: RequestInit, timeoutMs = FETCH_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { ...init, signal: controller.signal }).finally(() => clearTimeout(timer));
}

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

interface TelegramAccountWithTokens {
  id: string;
  telegram_id: string;
  telegram_first_name: string | null;
  telegram_username: string | null;
  goodies_access_token: string | null;
  goodies_refresh_token: string | null;
  goodies_token_expires_at: string | null;
}

async function refreshGoodiesToken(
  serviceClient: ReturnType<typeof createClient>,
  accountId: string,
  refreshToken: string
): Promise<string | null> {
  const clientId = GOODIES_CLIENT_ID_RESOLVED;
  const clientSecret = GOODIES_CLIENT_SECRET_RESOLVED;

  try {
    const res = await fetchWithTimeout(`${GOODIES_API_BASE}/oauth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        grantType: "refresh_token",
        refreshToken,
        clientId,
        clientSecret,
      }),
    });

    if (!res.ok) {
      console.error(`Token refresh failed for ${accountId}: ${res.status}`);
      return null;
    }

    const data = await res.json();
    const expiresAt = new Date(Date.now() + (data.expiresIn || 3600) * 1000).toISOString();

    await serviceClient
      .from("telegram_accounts")
      .update({
        goodies_access_token: data.accessToken,
        goodies_refresh_token: data.refreshToken,
        goodies_token_expires_at: expiresAt,
      })
      .eq("id", accountId);

    return data.accessToken;
  } catch (err) {
    console.error(`Token refresh error for ${accountId}:`, err);
    return null;
  }
}

async function getValidToken(
  serviceClient: ReturnType<typeof createClient>,
  account: TelegramAccountWithTokens
): Promise<string | null> {
  if (!account.goodies_access_token) return null;

  if (account.goodies_token_expires_at) {
    const expiresAt = new Date(account.goodies_token_expires_at).getTime();
    if (Date.now() > expiresAt - 60_000) {
      if (account.goodies_refresh_token) {
        return refreshGoodiesToken(serviceClient, account.id, account.goodies_refresh_token);
      }
      return null;
    }
  }

  return account.goodies_access_token;
}

async function fetchWalletInfo(token: string): Promise<{ address: string; rawAddress: string } | null> {
  try {
    const response = await fetchWithTimeout(`${GOODIES_API_BASE}/wallets/info`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) return null;
    const data = await response.json();
    return { address: data.address || "", rawAddress: data.rawAddress || "" };
  } catch {
    return null;
  }
}

function parseNumeric(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function parseTonBalanceFromPayload(data: Record<string, unknown>): { balance: number; maxWithdrawAmount: number } | null {
  const directBalance =
    parseNumeric(data.balance) ??
    parseNumeric(data.walletBalance) ??
    parseNumeric(data.availableBalance) ??
    parseNumeric(data.amount);

  const rawBalance = parseNumeric(data.rawBalance);
  const directMaxWithdraw = parseNumeric(data.maxWithdrawAmount) ?? parseNumeric(data.withdrawableAmount);

  // If payload has no usable amount fields, return null so caller can apply fallback.
  if (directBalance === null && rawBalance === null && directMaxWithdraw === null) {
    return null;
  }

  // If API only returns raw nanoton values, normalize to TON.
  const normalizedBalance =
    directBalance ??
    (rawBalance !== null ? rawBalance / 1e9 : 0);

  const normalizedMaxWithdraw =
    directMaxWithdraw ??
    (rawBalance !== null ? rawBalance / 1e9 : normalizedBalance);

  return {
    balance: normalizedBalance,
    maxWithdrawAmount: normalizedMaxWithdraw,
  };
}

async function fetchWalletBalance(token: string): Promise<{ balance: number; maxWithdrawAmount: number } | null> {
  try {
    const response = await fetchWithTimeout(`${GOODIES_API_BASE}/wallets/balance`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) return null;

    const text = await response.text();
    if (!text || text.trim().length === 0) return null;

    const raw = JSON.parse(text) as Record<string, unknown>;
    return parseTonBalanceFromPayload(raw);
  } catch {
    return null;
  }
}

async function fetchOnchainTonBalance(rawAddress: string): Promise<number | null> {
  const tonApiKey = Deno.env.get("TONAPI_KEY") || Deno.env.get("VITE_TONAPI_KEY") || "";
  if (!rawAddress) return null;

  try {
    const response = await fetchWithTimeout(
      `https://testnet.tonapi.io/v2/accounts/${encodeURIComponent(rawAddress)}`,
      {
        headers: tonApiKey ? { Authorization: `Bearer ${tonApiKey}` } : undefined,
      },
      8_000
    );

    if (!response.ok) return null;
    const payload = (await response.json()) as Record<string, unknown>;
    const nanoBalance = parseNumeric(payload.balance);
    if (nanoBalance === null) return null;
    return nanoBalance / 1e9;
  } catch {
    return null;
  }
}

// ─── Asset Fetching ────────────────────────────────────────────────

function extractItems(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;

  const queue: unknown[] = [raw];
  const seen = new Set<unknown>();

  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || typeof current !== "object") continue;
    if (seen.has(current)) continue;
    seen.add(current);

    const record = current as Record<string, unknown>;

    // Known Goodies API wrapper keys
    const knownKeys = ["collections", "openedPacks", "blindboxPacks", "possibleDrops", "externalNfts", "nfts", "items", "results", "data"];
    for (const key of knownKeys) {
      if (Array.isArray(record[key])) return record[key] as unknown[];
    }

    // Generic fallback: first direct array value
    for (const value of Object.values(record)) {
      if (Array.isArray(value)) return value;
    }

    // Continue searching nested objects (handles wrapped payloads like { data: { externalNfts: [] } })
    for (const value of Object.values(record)) {
      if (value && typeof value === "object") {
        queue.push(value);
      }
    }
  }

  return [];
}

async function fetchUnwrappedPacks(token: string) {
  try {
    const res = await fetchWithTimeout(`${GOODIES_API_BASE}/packs/unwrapped`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      console.error(`fetchUnwrappedPacks failed: ${res.status} ${await res.text()}`);
      return [];
    }
    const raw = await res.json();
    console.log("fetchUnwrappedPacks raw keys:", raw ? (Array.isArray(raw) ? `array[${raw.length}]` : Object.keys(raw)) : "null");
    return extractItems(raw);
  } catch (err) {
    console.error("fetchUnwrappedPacks error:", err);
    return [];
  }
}

async function fetchBlindboxes(token: string) {
  try {
    const res = await fetchWithTimeout(`${GOODIES_API_BASE}/packs/blindboxes`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      console.error(`fetchBlindboxes failed: ${res.status} ${await res.text()}`);
      return [];
    }
    const raw = await res.json();
    console.log("fetchBlindboxes raw keys:", raw ? (Array.isArray(raw) ? `array[${raw.length}]` : Object.keys(raw)) : "null");
    return extractItems(raw);
  } catch (err) {
    console.error("fetchBlindboxes error:", err);
    return [];
  }
}

async function fetchExternalNfts(token: string) {
  try {
    const res = await fetchWithTimeout(`${GOODIES_API_BASE}/workshop/external-nfts`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      console.error(`fetchExternalNfts failed: ${res.status} ${await res.text()}`);
      return [];
    }
    const raw = await res.json();
    console.log("fetchExternalNfts raw keys:", raw ? (Array.isArray(raw) ? `array[${raw.length}]` : Object.keys(raw)) : "null");
    return extractItems(raw);
  } catch (err) {
    console.error("fetchExternalNfts error:", err);
    return [];
  }
}

async function fetchPossibleDrops(token: string, packId: string) {
  try {
    const res = await fetchWithTimeout(`${GOODIES_API_BASE}/packs/${packId}/possible-drops`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return [];
    const raw = await res.json();
    console.log("fetchPossibleDrops raw for", packId, ":", JSON.stringify(raw).slice(0, 500));
    const normalizeImage = (drop: Record<string, unknown>) => {
      const nestedNft = (drop.nft as Record<string, unknown> | undefined) ??
        (drop.item as Record<string, unknown> | undefined) ??
        (drop.drop as Record<string, unknown> | undefined);
      const nestedMetadata = nestedNft?.metadata as Record<string, unknown> | undefined;
      return (
        drop.image ||
        drop.imageUrl ||
        drop.collectionImageUrl ||
        drop.previewImageUrl ||
        drop.preview_url ||
        drop.image_url ||
        nestedNft?.image ||
        nestedNft?.imageUrl ||
        nestedMetadata?.image ||
        null
      );
    };

    const normalizeName = (drop: Record<string, unknown>) => {
      const nestedNft = (drop.nft as Record<string, unknown> | undefined) ??
        (drop.item as Record<string, unknown> | undefined) ??
        (drop.drop as Record<string, unknown> | undefined);
      const nestedMetadata = nestedNft?.metadata as Record<string, unknown> | undefined;
      return (
        drop.name ||
        drop.collectionName ||
        drop.collection_name ||
        nestedNft?.name ||
        nestedMetadata?.name ||
        "Unknown drop"
      );
    };

    const items = extractItems(raw);
    return items.map((drop: Record<string, unknown>) => ({
      ...drop,
      id: drop.id || drop.packId || drop.nftId || drop.collectionId,
      name: normalizeName(drop),
      image: normalizeImage(drop),
      probability: drop.probability ?? drop.dropProbability ?? drop.dropChance ?? drop.chance ?? undefined,
    }));
  } catch (err) {
    console.error("fetchPossibleDrops error:", err);
    return [];
  }
}

// ─── Actions ───────────────────────────────────────────────────────

async function fetchNftMetadata(token: string, collectionId: string, nftId: string) {
  try {
    const res = await fetchWithTimeout(`${GOODIES_API_BASE}/nft-metadata/${collectionId}/${nftId}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch { return null; }
}

async function mintNft(token: string, packId: string) {
  const res = await fetchWithTimeout(`${GOODIES_API_BASE}/nft/mint/${packId}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
  }, MUTATION_TIMEOUT_MS);
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Mint failed (${res.status}): ${errText}`);
  }
  const text = await res.text();
  if (!text || text.trim().length === 0) return {};
  try { return JSON.parse(text); } catch { return {}; }
}

async function withdrawNft(token: string, params: { packId: string; address: string }) {
  if (!params.address || typeof params.address !== "string") {
    throw new Error("Missing recipient address for NFT transfer");
  }
  if (!params.packId || typeof params.packId !== "string") {
    throw new Error("Missing packId for NFT transfer");
  }

  const requestHeaders = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

  // Goodies API expects the route param and (in newer validation) packId in body as well.
  const res = await fetchWithTimeout(`${GOODIES_API_BASE}/nft/withdraw/${params.packId}`, {
    method: "POST",
    headers: requestHeaders,
    body: JSON.stringify({
      packId: params.packId,
      toAddress: params.address,
    }),
  }, MUTATION_TIMEOUT_MS);

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Withdraw NFT failed (${res.status}): ${errText}`);
  }

  // Goodies API may return empty body on success — handle gracefully
  const text = await res.text();
  try { return text ? JSON.parse(text) : { success: true }; } catch { return { success: true }; }
}

async function withdrawExternalNft(token: string, params: { externalNftId: string; address: string }) {
  if (!params.address || typeof params.address !== "string") {
    throw new Error("Missing recipient address for NFT transfer");
  }

  const res = await fetchWithTimeout(`${GOODIES_API_BASE}/nft/withdraw-external/${params.externalNftId}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ toAddress: params.address }),
  }, MUTATION_TIMEOUT_MS);
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Withdraw external NFT failed (${res.status}): ${errText}`);
  }
  const extText = await res.text();
  try { return extText ? JSON.parse(extText) : { success: true }; } catch { return { success: true }; }
}

async function withdrawTon(token: string, params: { address: string; amount: string }) {
  const res = await fetchWithTimeout(`${GOODIES_API_BASE}/wallets/withdraw`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      toAddress: params.address,
      amount: params.amount,
    }),
  }, MUTATION_TIMEOUT_MS);
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Withdraw TON failed (${res.status}): ${errText}`);
  }

  const tonText = await res.text();
  const parsed = (() => {
    try {
      return tonText ? JSON.parse(tonText) : { success: true };
    } catch {
      return { success: true };
    }
  })() as Record<string, unknown>;

  const status = typeof parsed.status === "string" ? parsed.status.toLowerCase() : null;
  const hasTransactionId = typeof parsed.transactionId === "string" && parsed.transactionId.length > 0;
  const message = typeof parsed.message === "string" ? parsed.message.toLowerCase() : "";

  // Critical: do NOT mark as success while provider still reports pending.
  const isInitiatedButUnconfirmed =
    status === "pending" ||
    status === "processing" ||
    status === "queued" ||
    (!status && hasTransactionId && message.includes("initiated"));

  if (isInitiatedButUnconfirmed) {
    throw new Error(
      "TON withdrawal was only initiated (pending) and is not confirmed yet. Please retry after it is confirmed."
    );
  }

  return parsed;
}

async function syncDepositedNfts(token: string) {
  const res = await fetchWithTimeout(`${GOODIES_API_BASE}/nft/sync-deposited-nfts`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
  }, MUTATION_TIMEOUT_MS);
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Sync failed (${res.status}): ${errText}`);
  }
  const syncText = await res.text();
  try { return syncText ? JSON.parse(syncText) : { success: true }; } catch { return { success: true }; }
}

async function fetchCollectionForVerification(token: string, path: string): Promise<unknown[] | null> {
  try {
    const response = await fetchWithTimeout(`${GOODIES_API_BASE}${path}`, {
      headers: { Authorization: `Bearer ${token}` },
    }, 10_000);

    if (!response.ok) return null;
    const payload = await response.json();
    return extractItems(payload);
  } catch {
    return null;
  }
}

function extractPotentialIds(item: Record<string, unknown>): string[] {
  const nested = item.nft as Record<string, unknown> | undefined;
  return [
    item.id,
    item.packId,
    item.blindboxId,
    item.externalNftId,
    nested?.id,
    nested?.packId,
    nested?.externalNftId,
  ]
    .filter((value): value is string => typeof value === "string" && value.length > 0);
}

async function wasWithdrawNftLikelyCompleted(token: string, packId: string): Promise<boolean> {
  if (!packId) return false;

  const [unwrapped, blindboxes] = await Promise.all([
    fetchCollectionForVerification(token, "/packs/unwrapped"),
    fetchCollectionForVerification(token, "/packs/blindboxes"),
  ]);

  if (!unwrapped || !blindboxes) return false;

  const targetId = String(packId);
  const matchingEntry = [...unwrapped, ...blindboxes]
    .filter((entry): entry is Record<string, unknown> => !!entry && typeof entry === "object")
    .find((entry) => extractPotentialIds(entry).includes(targetId));

  if (!matchingEntry) {
    // No matching pack found anymore => transfer likely completed.
    return true;
  }

  const nestedNft = matchingEntry.nft;
  const hasEmbeddedNft = !!nestedNft && typeof nestedNft === "object";

  // Important: pack records can remain after transfer (off-chain metadata only).
  // We only consider it still present if the matched pack still contains an NFT object.
  return !hasEmbeddedNft;
}

async function wasWithdrawExternalNftLikelyCompleted(token: string, externalNftId: string): Promise<boolean> {
  if (!externalNftId) return false;

  const externalNfts = await fetchCollectionForVerification(token, "/workshop/external-nfts");
  if (!externalNfts) return false;

  const targetId = String(externalNftId);
  const stillPresent = externalNfts
    .filter((entry): entry is Record<string, unknown> => !!entry && typeof entry === "object")
    .some((entry) => extractPotentialIds(entry).includes(targetId));

  return !stillPresent;
}

type QueueDuplicateFilter =
  | { kind: "packId"; value: string }
  | { kind: "externalNftId"; value: string }
  | null;

function buildDuplicateQueueFilter(actionType: string, actionParams: Record<string, unknown>): QueueDuplicateFilter {
  if (actionType === "withdraw_nft") {
    const packId = typeof actionParams.packId === "string" ? actionParams.packId : "";
    return packId ? { kind: "packId", value: packId } : null;
  }

  if (actionType === "withdraw_external_nft") {
    const externalNftId = typeof actionParams.externalNftId === "string" ? actionParams.externalNftId : "";
    return externalNftId ? { kind: "externalNftId", value: externalNftId } : null;
  }

  return null;
}

// ─── Helper: get account + valid token ─────────────────────────────

async function getAccountAndToken(
  serviceClient: ReturnType<typeof createClient>,
  userId: string,
  telegramAccountId: string
) {
  const { data: account, error } = await serviceClient
    .from("telegram_accounts")
    .select("id, telegram_id, telegram_first_name, telegram_username, goodies_access_token, goodies_refresh_token, goodies_token_expires_at")
    .eq("id", telegramAccountId)
    .eq("user_id", userId)
    .single();

  if (error || !account) throw new Error("Account not found");

  const token = await getValidToken(serviceClient, account as TelegramAccountWithTokens);
  if (!token) throw new Error("token_expired");

  return { account, token };
}

// ─── Queue processing ──────────────────────────────────────────────

async function processNextQueueItem(
  serviceClient: ReturnType<typeof createClient>,
  userId: string,
  telegramAccountId: string
) {
  // Check if there's already an in_progress item
  const { data: inProgress } = await serviceClient
    .from("goodies_action_queue")
    .select("id, started_at")
    .eq("telegram_account_id", telegramAccountId)
    .eq("user_id", userId)
    .eq("status", "in_progress")
    .order("started_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (inProgress) {
    const startedAt = inProgress.started_at ? new Date(inProgress.started_at).getTime() : null;
    const isStale = startedAt !== null && Date.now() - startedAt > 180_000;

    if (isStale) {
      await serviceClient
        .from("goodies_action_queue")
        .update({
          status: "failed",
          completed_at: new Date().toISOString(),
          error_message: "Action timed out while processing. Please retry.",
        })
        .eq("id", inProgress.id)
        .eq("status", "in_progress");
    } else {
      return { status: "in_progress", itemId: inProgress.id };
    }
  }

  // Get next pending item
  const { data: nextItem } = await serviceClient
    .from("goodies_action_queue")
    .select("*")
    .eq("telegram_account_id", telegramAccountId)
    .eq("user_id", userId)
    .eq("status", "pending")
    .order("display_order", { ascending: true })
    .order("created_at", { ascending: true })
    .limit(1)
    .single();

  if (!nextItem) return null;

  // Mark as in_progress (atomic claim)
  const { data: claimedItem } = await serviceClient
    .from("goodies_action_queue")
    .update({ status: "in_progress", started_at: new Date().toISOString() })
    .eq("id", nextItem.id)
    .eq("status", "pending")
    .select("id")
    .maybeSingle();

  // Another processor claimed/cancelled it first. Let that processor continue.
  if (!claimedItem) {
    return { status: "in_progress", itemId: nextItem.id };
  }

  let processingToken = "";

  try {
    const accountData = await getAccountAndToken(serviceClient, userId, telegramAccountId);
    processingToken = accountData.token;
    const token = processingToken;
    const params = nextItem.action_params as Record<string, unknown>;
    let result: unknown;

    switch (nextItem.action_type) {
      case "mint": {
        const mintResult = await mintNft(token, params.packId as string);
        // After minting, try to fetch metadata for the newly minted NFT
        try {
          const mintData = mintResult as Record<string, unknown>;
          const collectionId = mintData.collectionId || mintData.collection_id || (mintData as any)?.nft?.collectionId;
          const nftId = mintData.nftId || mintData.nft_id || mintData.id || (mintData as any)?.nft?.id;
          if (collectionId && nftId) {
            const metadata = await fetchNftMetadata(token, String(collectionId), String(nftId));
            if (metadata) {
              (mintResult as Record<string, unknown>).metadata = metadata;
            }
          }
        } catch (metaErr) {
          console.error("Failed to fetch post-mint metadata:", metaErr);
        }
        result = mintResult;
        break;
      }
      case "withdraw_nft": {
        const packId = String(params.packId ?? "");
        const alreadyTransferred = await wasWithdrawNftLikelyCompleted(token, packId);
        if (alreadyTransferred) {
          result = {
            recovered: true,
            reason: "Asset is no longer in source account. Treated as already transferred.",
          };
          break;
        }

        result = await withdrawNft(token, {
          packId,
          address: params.address as string,
        });
        break;
      }
      case "withdraw_external_nft": {
        const externalNftId = String(params.externalNftId ?? "");
        const alreadyTransferred = await wasWithdrawExternalNftLikelyCompleted(token, externalNftId);
        if (alreadyTransferred) {
          result = {
            recovered: true,
            reason: "External NFT is no longer in source account. Treated as already transferred.",
          };
          break;
        }

        result = await withdrawExternalNft(token, {
          externalNftId,
          address: params.address as string,
        });
        break;
      }
      case "withdraw_ton":
        result = await withdrawTon(token, { address: params.address as string, amount: params.amount as string });
        break;
      case "sync_nfts":
        result = await syncDepositedNfts(token);
        break;
      default:
        throw new Error(`Unknown action type: ${nextItem.action_type}`);
    }

    const { data: completedItem } = await serviceClient
      .from("goodies_action_queue")
      .update({
        status: "completed",
        completed_at: new Date().toISOString(),
        result: result as Record<string, unknown>,
      })
      .eq("id", nextItem.id)
      .eq("status", "in_progress")
      .select("id")
      .maybeSingle();

    if (!completedItem) {
      return {
        status: "cancelled",
        itemId: nextItem.id,
        action_type: nextItem.action_type,
        action_params: nextItem.action_params as Record<string, unknown>,
      };
    }

    return {
      status: "completed",
      itemId: nextItem.id,
      action_type: nextItem.action_type,
      action_params: nextItem.action_params as Record<string, unknown>,
    };
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : "Unknown error";
    const lowerError = errorMessage.toLowerCase();
    const is504 = lowerError.includes("504") || lowerError.includes("gateway timeout");
    const isAborted = lowerError.includes("signal") && lowerError.includes("aborted");
    const isRetryable =
      is504 ||
      isAborted ||
      lowerError.includes("another operation is in progress") ||
      lowerError.includes("already in progress") ||
      lowerError.includes("please wait") ||
      lowerError.includes("statuscode\":409") ||
      lowerError.includes("statuscode\":429") ||
      lowerError.includes("allowed every") ||
      /\b409\b/.test(errorMessage) ||
      /\b429\b/.test(errorMessage);

    // Recovery path: for NFT withdraws, timeout/aborted/not-owned may mean transfer succeeded remotely
    // but response was delayed or lost. Verify source ownership before retrying.
    const recoverableWithdrawError =
      is504 ||
      isAborted ||
      lowerError.includes("not found") ||
      lowerError.includes("not owned");

    if (recoverableWithdrawError) {
      const params = nextItem.action_params as Record<string, unknown>;
      const actionType = String(nextItem.action_type || "");

      let completedAfterVerification = false;
      if (actionType === "withdraw_nft") {
        completedAfterVerification = await wasWithdrawNftLikelyCompleted(processingToken, String(params.packId || ""));
      } else if (actionType === "withdraw_external_nft") {
        completedAfterVerification = await wasWithdrawExternalNftLikelyCompleted(processingToken, String(params.externalNftId || ""));
      }

      if (completedAfterVerification) {
        const { data: completedItem } = await serviceClient
          .from("goodies_action_queue")
          .update({
            status: "completed",
            completed_at: new Date().toISOString(),
            result: {
              recovered: true,
              reason: "Completed remotely; response timed out or returned an ownership mismatch.",
            },
            error_message: null,
          })
          .eq("id", nextItem.id)
          .eq("status", "in_progress")
          .select("id")
          .maybeSingle();

        if (!completedItem) {
          return {
            status: "cancelled",
            itemId: nextItem.id,
            action_type: nextItem.action_type,
            action_params: nextItem.action_params as Record<string, unknown>,
          };
        }

        return {
          status: "completed",
          itemId: nextItem.id,
          action_type: nextItem.action_type,
          action_params: nextItem.action_params as Record<string, unknown>,
        };
      }
    }

    const currentRetryCount = (nextItem as Record<string, unknown>).retry_count as number ?? 0;

    if (isRetryable && currentRetryCount < 6) {
      const { data: resetItem } = await serviceClient
        .from("goodies_action_queue")
        .update({ status: "pending", started_at: null, retry_count: currentRetryCount + 1 })
        .eq("id", nextItem.id)
        .eq("status", "in_progress")
        .select("id")
        .maybeSingle();

      if (!resetItem) {
        return {
          status: "cancelled",
          itemId: nextItem.id,
          action_type: nextItem.action_type,
          action_params: nextItem.action_params as Record<string, unknown>,
        };
      }

      return {
        status: "retry",
        itemId: nextItem.id,
        retryCount: currentRetryCount + 1,
        action_type: nextItem.action_type,
        action_params: nextItem.action_params as Record<string, unknown>,
      };
    }

    const finalErrorMessage = is504
      ? "Action unavailable, try again later."
      : isRetryable
      ? "Action was unsuccessful after multiple attempts. Please try again later."
      : errorMessage;

    const { data: failedItem } = await serviceClient
      .from("goodies_action_queue")
      .update({
        status: "failed",
        completed_at: new Date().toISOString(),
        error_message: finalErrorMessage,
      })
      .eq("id", nextItem.id)
      .eq("status", "in_progress")
      .select("id")
      .maybeSingle();

    if (!failedItem) {
      return {
        status: "cancelled",
        itemId: nextItem.id,
        action_type: nextItem.action_type,
        action_params: nextItem.action_params as Record<string, unknown>,
      };
    }

    return {
      status: "failed",
      itemId: nextItem.id,
      error: finalErrorMessage,
      action_type: nextItem.action_type,
      action_params: nextItem.action_params as Record<string, unknown>,
    };
  }
}

// ─── Main Handler ──────────────────────────────────────────────────

Deno.serve(async (req) => {
  const corsHeaders = getCorsHeaders(req);
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const token = authHeader.replace("Bearer ", "");
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } }
    );

    const { data: claimsData, error: claimsError } = await supabase.auth.getClaims(token);
    if (claimsError || !claimsData?.claims) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const userId = claimsData.claims.sub as string;

    const body = await req.json();
    const { action } = body;

    const serviceClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    // Resolve Goodies environment dynamically from admin settings
    GOODIES_API_BASE = await resolveGoodiesApiBase(serviceClient);
    const resolvedCreds = await resolveGoodiesCredentials(serviceClient);
    GOODIES_CLIENT_ID_RESOLVED = resolvedCreds.clientId;
    GOODIES_CLIENT_SECRET_RESOLVED = resolvedCreds.clientSecret;

    // ─── fetch_wallets ───────────────────────────────────────────
    if (action === "fetch_wallets") {
      const { data: accounts, error: accountsError } = await serviceClient
        .from("telegram_accounts")
        .select("id, telegram_id, telegram_first_name, telegram_username, goodies_access_token, goodies_refresh_token, goodies_token_expires_at")
        .eq("user_id", userId);

      if (accountsError) {
        console.error("Error fetching telegram accounts:", accountsError);
        return new Response(JSON.stringify({ error: "Failed to fetch telegram accounts" }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      if (!accounts || accounts.length === 0) {
        return new Response(JSON.stringify({ wallets: [] }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const wallets = [];

      for (const account of accounts as TelegramAccountWithTokens[]) {
        if (!account.goodies_access_token && !account.goodies_refresh_token) {
          wallets.push({
            telegramAccountId: account.id,
            telegramId: account.telegram_id,
            telegramUsername: account.telegram_username,
            telegramFirstName: account.telegram_first_name,
            address: null,
            rawAddress: null,
            balance: 0,
            error: "oauth_required",
          });
          continue;
        }

        try {
          const validToken = await getValidToken(serviceClient, account);

          if (!validToken) {
            const hasRefreshToken = !!account.goodies_refresh_token;
            wallets.push({
              telegramAccountId: account.id,
              telegramId: account.telegram_id,
              telegramUsername: account.telegram_username,
              telegramFirstName: account.telegram_first_name,
              address: null,
              rawAddress: null,
              balance: 0,
              error: hasRefreshToken ? "token_expired" : "oauth_required",
            });
            continue;
          }

          const [walletInfo, walletBalance] = await Promise.all([
            fetchWalletInfo(validToken),
            fetchWalletBalance(validToken),
          ]);

          const onchainBalanceFallback = walletInfo?.rawAddress
            ? await fetchOnchainTonBalance(walletInfo.rawAddress)
            : null;

          wallets.push({
            telegramAccountId: account.id,
            telegramId: account.telegram_id,
            telegramUsername: account.telegram_username,
            telegramFirstName: account.telegram_first_name,
            address: walletInfo?.address || null,
            rawAddress: walletInfo?.rawAddress || null,
            balance: walletBalance?.balance ?? onchainBalanceFallback ?? 0,
            error: null,
          });
        } catch (err) {
          console.error(`Error processing ${account.telegram_id}:`, err);
          wallets.push({
            telegramAccountId: account.id,
            telegramId: account.telegram_id,
            telegramUsername: account.telegram_username,
            telegramFirstName: account.telegram_first_name,
            address: null,
            rawAddress: null,
            balance: 0,
            error: "Failed to fetch wallet data",
          });
        }
      }

      return new Response(JSON.stringify({ wallets }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ─── fetch_assets ────────────────────────────────────────────
    if (action === "fetch_assets") {
      const { telegramAccountId } = body;
      if (!telegramAccountId) {
        return new Response(JSON.stringify({ error: "Missing telegramAccountId" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      try {
        const { token: validToken } = await getAccountAndToken(serviceClient, userId, telegramAccountId);

        // Fetch wallet info to get rawAddress for bulk TonAPI resolution
        const walletInfo = await fetchWalletInfo(validToken);

        const [unwrapped, blindboxes, externalNfts] = await Promise.all([
          fetchUnwrappedPacks(validToken),
          fetchBlindboxes(validToken),
          fetchExternalNfts(validToken),
        ]);

        // Fetch possible drops for each blindbox
        const blindboxesWithDrops = await Promise.all(
          (Array.isArray(blindboxes) ? blindboxes : []).map(async (box: Record<string, unknown>) => {
            const packId = String(box.id || box.packId || box.blindboxId || "");
            const drops = packId ? await fetchPossibleDrops(validToken, packId) : [];
            return { ...box, possibleDrops: drops };
          })
        );

        // Categorize: NFTs vs off-chain
        // - external-nfts endpoint => external NFTs (withdraw via withdraw-external)
        // - any nested `nft` object in unwrapped/blindboxes => NFT assets too
        // - unwrapped/blindbox records remain off-chain assets for mint flows
        let loggedSample = false;
        let loggedExternalCollection = false;
        const tonApiKey = Deno.env.get("TONAPI_KEY") || Deno.env.get("VITE_TONAPI_KEY") || "";
        const collectionByNftAddress = new Map<string, string | null>();
        const nameByNftAddress = new Map<string, string>();

        // Normalize address to raw format "workchain:hex" for consistent lookups
        const normalizeAddr = (addr: string): string => {
          if (!addr) return addr;
          // Already raw format "0:hex..."
          if (/^-?\d+:[0-9a-fA-F]{64}$/.test(addr)) return addr.toLowerCase();
          // Bounceable/non-bounceable base64 format — decode to raw
          try {
            const raw = addr.replace(/[-_]/g, (c) => (c === "-" ? "+" : "/"));
            const bytes = Uint8Array.from(atob(raw), (c) => c.charCodeAt(0));
            if (bytes.length !== 36) return addr;
            const workchain = bytes[1] === 0xff ? -1 : bytes[1];
            const hash = Array.from(bytes.slice(2, 34))
              .map((b) => b.toString(16).padStart(2, "0"))
              .join("");
            return `${workchain}:${hash}`;
          } catch {
            return addr;
          }
        };

        const resolveCollectionKey = (asset: Record<string, unknown>, fallback?: Record<string, unknown> | undefined) => {
          const col = asset.collection as Record<string, unknown> | undefined;
          const extCol = asset.externalCollection as Record<string, unknown> | undefined;
          const metadata = asset.metadata as Record<string, unknown> | undefined;
          const fallbackCol = fallback?.collection as Record<string, unknown> | undefined;

          // Log externalCollection structure once for debugging
          if (!loggedExternalCollection && extCol && typeof extCol === "object") {
            loggedExternalCollection = true;
            console.log("[Goodies] externalCollection keys:", Object.keys(extCol),
              "values sample:", JSON.stringify(extCol).slice(0, 500));
          }

          const key =
            asset.nftGetGemsCollectionId ||
            asset.collectionAddress ||
            asset.contractAddress ||
            asset.collection_address ||
            metadata?.nftGetGemsCollectionId ||
            metadata?.collectionAddress ||
            metadata?.collection_address ||
            col?.nftGetGemsCollectionId ||
            col?.address ||
            col?.collectionAddress ||
            col?.contractAddress ||
            extCol?.nftGetGemsCollectionId ||
            extCol?.collectionAddress ||
            extCol?.address ||
            extCol?.contractAddress ||
            fallback?.nftGetGemsCollectionId ||
            fallback?.collectionAddress ||
            fallback?.contractAddress ||
            fallbackCol?.nftGetGemsCollectionId ||
            fallbackCol?.collectionAddress ||
            fallbackCol?.address ||
            null;
          return typeof key === "string" && key.trim().length > 0 ? key : null;
        };

        /** Fetch from TonAPI with automatic auth-fallback on 401 */
        const fetchTonApiWithFallback = async (url: string, timeoutMs = 10_000): Promise<Response | null> => {
          try {
            const headers: HeadersInit = { accept: "application/json" };
            if (tonApiKey) headers["Authorization"] = `Bearer ${tonApiKey}`;

            let res = await fetchWithTimeout(url, { headers }, timeoutMs);

            // If auth rejected, retry without Authorization header
            if (res.status === 401 && tonApiKey) {
              console.warn("[Goodies] TonAPI rejected API key, retrying without auth");
              res = await fetchWithTimeout(url, { headers: { accept: "application/json" } }, timeoutMs);
            }

            if (!res.ok) {
              return null;
            }
            return res;
          } catch {
            return null;
          }
        };

        const resolveCollectionFromNftAddress = async (nftAddress: string): Promise<string | null> => {
          if (!nftAddress || typeof nftAddress !== "string") return null;
          const normalized = normalizeAddr(nftAddress);
          if (collectionByNftAddress.has(normalized)) {
            return collectionByNftAddress.get(normalized) ?? null;
          }

          const res = await fetchTonApiWithFallback(
            `https://tonapi.io/v2/nfts/${encodeURIComponent(nftAddress)}`
          );

          if (!res) {
            collectionByNftAddress.set(normalized, null);
            return null;
          }

          try {
            const payload = await res.json();
            const collection = payload?.collection as Record<string, unknown> | undefined;
            const resolved =
              (typeof collection?.address === "string" && collection.address) ||
              (typeof collection?.collectionAddress === "string" && collection.collectionAddress) ||
              null;

            // Capture TonAPI name for enrichment
            const nftName = (payload?.metadata as Record<string, unknown>)?.name as string | undefined;
            if (nftName) nameByNftAddress.set(normalized, nftName);

            collectionByNftAddress.set(normalized, resolved);
            return resolved;
          } catch {
            collectionByNftAddress.set(normalized, null);
            return null;
          }
        };

        // Bulk resolve: fetch all NFTs for the wallet via TonAPI accounts endpoint (single call),
        // then fall back to per-NFT resolution for any remaining unresolved addresses.
        const batchResolveCollections = async (assets: Record<string, unknown>[]) => {
          // Step 1: Bulk resolution via wallet address
          if (walletInfo?.rawAddress) {
            try {
              const res = await fetchTonApiWithFallback(
                `https://tonapi.io/v2/accounts/${encodeURIComponent(walletInfo.rawAddress)}/nfts?limit=1000`,
                15_000
              );
              if (res) {
                const payload = await res.json();
                const nftItems = payload?.nft_items || [];
                for (const item of nftItems) {
                  const nftAddr = item.address as string | undefined;
                  const colAddr = (item.collection as Record<string, unknown> | undefined)?.address as string | undefined;
                  if (nftAddr && colAddr) {
                    collectionByNftAddress.set(normalizeAddr(nftAddr), colAddr);
                  }
                  // Capture TonAPI name (e.g. "Teddie #1234") for enrichment
                  const nftName = (item.metadata as Record<string, unknown>)?.name as string | undefined;
                  if (nftAddr && nftName) {
                    nameByNftAddress.set(normalizeAddr(nftAddr), nftName);
                  }
                }
                console.log(`[Goodies] Bulk resolved ${nftItems.length} NFTs via accounts endpoint`);
              } else {
                console.warn("[Goodies] Bulk NFT resolution returned no data");
              }
            } catch (err) {
              console.warn("[Goodies] Bulk NFT resolution failed, falling back to per-NFT:", err);
            }
          }

          // Step 2: Fall back to per-NFT TonAPI calls for unresolved
          const needsResolution: string[] = [];
          const seen = new Set<string>();

          for (const asset of assets) {
            const existing = resolveCollectionKey(asset, (asset.unwrapped as Record<string, unknown> | undefined));
            if (existing) continue;

            const nftAddress =
              (asset.nftAddress as string | undefined) ||
              (asset.address as string | undefined) ||
              "";
            if (!nftAddress) continue;
            const norm = normalizeAddr(nftAddress);
            if (seen.has(norm)) continue;
            seen.add(norm);

            if (!collectionByNftAddress.has(norm)) {
              needsResolution.push(nftAddress);
            }
          }

          if (needsResolution.length === 0) return;

          console.log(`[Goodies] Fallback: resolving ${needsResolution.length} NFT address(es) via per-NFT TonAPI`);

          const CONCURRENCY = 5;
          for (let i = 0; i < needsResolution.length; i += CONCURRENCY) {
            const batch = needsResolution.slice(i, i + CONCURRENCY);
            await Promise.all(batch.map((addr) => resolveCollectionFromNftAddress(addr)));
          }
        };

        const normalizedExternalNfts = (Array.isArray(externalNfts) ? externalNfts : [])
          .map((nft: Record<string, unknown>) => {
            // Extract collection lookup key from all known Goodies payload variants
            const col = nft.collection as Record<string, unknown> | undefined;
            const collectionAddress = resolveCollectionKey(nft);
            if (!loggedSample && nft) {
              loggedSample = true;
              console.log("External NFT sample keys:", Object.keys(nft), "collection keys:", col ? Object.keys(col) : "none");
            }
            return {
              ...nft,
              _source: "external_nft",
              isExternal: true,
              collectionAddress,
              nftGetGemsCollectionId: (nft.nftGetGemsCollectionId as string | undefined) || collectionAddress,
              image:
                nft.image ||
                nft.imageUrl ||
                (nft.nft as Record<string, unknown> | undefined)?.image ||
                (nft.nft as Record<string, unknown> | undefined)?.imageUrl ||
                (nft.externalCollection as Record<string, unknown> | undefined)?.image ||
                null,
              name: nft.name || (nft.nft as Record<string, unknown> | undefined)?.name || "NFT",
            };
          })
          .filter((nft) => nft.id);

        const embeddedNftsRaw = [
          ...(Array.isArray(unwrapped) ? unwrapped : []),
          ...blindboxesWithDrops,
        ]
          .filter((item): item is Record<string, unknown> => !!item && typeof item === "object")
          .map((item) => {
            const nestedNft = item.nft as Record<string, unknown> | null;
            if (!nestedNft || typeof nestedNft !== "object") return null;
            const uw = item.unwrapped as Record<string, unknown> | undefined;
            return {
              ...nestedNft,
              id: nestedNft.id || nestedNft.address || item.id,
              withdrawPackId: item.id,
              isExternal: false,
              _source: "external_nft",
              image:
                nestedNft.image ||
                nestedNft.imageUrl ||
                ((nestedNft.metadata as Record<string, unknown> | undefined)?.image as string | undefined) ||
                uw?.imageUrl ||
                null,
              name:
                nestedNft.name ||
                ((nestedNft.metadata as Record<string, unknown> | undefined)?.name as string | undefined) ||
                item.name ||
                uw?.collectionName ||
                "NFT",
              // Propagate stakedTill from parent pack/blindbox
              stakedTill: item.stakedTill ?? uw?.stakedTill ?? null,
              // Carry collection info for metadata enrichment and floor prices
              collectionId: nestedNft.collectionId || nestedNft.collection_id || (nestedNft.collection as Record<string, unknown> | undefined)?.id || "",
              nftGetGemsCollectionId: resolveCollectionKey(nestedNft, uw),
              collectionAddress: resolveCollectionKey(nestedNft, uw),
              nftAddress:
                (nestedNft.nftAddress as string | undefined) ||
                (nestedNft.address as string | undefined) ||
                (item.nftAddress as string | undefined) ||
                null,
            };
          })
          .filter((nft): nft is Record<string, unknown> => !!nft && !!nft.id);

        // Enrich embedded NFTs missing image or with generic name
        const embeddedNftsFromOffchain = await Promise.all(
          embeddedNftsRaw.map(async (nft) => {
            if (nft.image && nft.name !== "NFT") return nft;
            const collectionId = String(nft.collectionId || "");
            const nftId = String(nft.id || "");
            if (!collectionId || !nftId) return nft;
            try {
              const meta = await fetchNftMetadata(validToken, collectionId, nftId);
              if (!meta) return nft;
              return {
                ...nft,
                image: nft.image || meta.image || meta.imageUrl || null,
                name: (nft.name === "NFT" ? null : nft.name) || meta.name || "NFT",
                description: nft.description || meta.description || null,
              };
            } catch {
              return nft;
            }
          })
        );

        const nftAssetsRaw = [...normalizedExternalNfts, ...embeddedNftsFromOffchain];

        // Normalize offchain — extract image/name from nested unwrapped/blindbox data
        // Filter out items that already have a nested nft object (already minted = shown in NFTs tab)
        const offchainAssetsRaw = [
          ...(Array.isArray(unwrapped) ? unwrapped : [])
            .filter((item: Record<string, unknown>) => {
              const nestedNft = item.nft as Record<string, unknown> | null;
              return !nestedNft || typeof nestedNft !== "object";
            })
            .map((item: Record<string, unknown>) => {
              const uw = item.unwrapped as Record<string, unknown> | undefined;
              const collectionKey = resolveCollectionKey(item, uw);
              return {
                ...item,
                _source: "unwrapped_pack",
                image: item.image || item.imageUrl || uw?.imageUrl || null,
                name: item.name || uw?.collectionName || "Pack",
                stakedTill: item.stakedTill ?? uw?.stakedTill ?? null,
                isMintable: item.isMintable ?? uw?.isMintable ?? true,
                isNonTradeable: item.isNonTradeable ?? uw?.isNonTradeable ?? false,
                nftGetGemsCollectionId: collectionKey,
                collectionAddress: collectionKey,
                nftAddress:
                  (item.nftAddress as string | undefined) ||
                  (uw?.nftAddress as string | undefined) ||
                  null,
              };
            }),
          ...blindboxesWithDrops
            .filter((item) => {
              const bb = item as Record<string, unknown>;
              const nestedNft = bb.nft as Record<string, unknown> | null;
              return !nestedNft || typeof nestedNft !== "object";
            })
            .map((item) => {
              const bb = item as Record<string, unknown>;
              const collectionKey = resolveCollectionKey(bb);
              return {
                ...bb,
                _source: "blindbox",
                image: bb.image || bb.imageUrl || null,
                name: bb.name || "Blindbox",
                stakedTill: bb.stakedTill ?? null,
                isMintable: bb.isMintable ?? true,
                isNonTradeable: bb.isNonTradeable ?? false,
                nftGetGemsCollectionId: collectionKey,
                collectionAddress: collectionKey,
                nftAddress:
                  (bb.nftAddress as string | undefined) ||
                  null,
              };
            }),
        ];

        // Batch resolve all TonAPI lookups up-front (deduplicated, concurrency=5)
        const allAssetsForResolution = [
          ...nftAssetsRaw.map((a) => a as Record<string, unknown>),
          ...offchainAssetsRaw.map((a) => a as Record<string, unknown>),
        ];
        await batchResolveCollections(allAssetsForResolution);

        // Now apply resolved collection addresses synchronously
        const applyResolvedCollection = (asset: Record<string, unknown>): Record<string, unknown> => {
          const existing = resolveCollectionKey(asset, (asset.unwrapped as Record<string, unknown> | undefined));

          const nftAddress =
            (asset.nftAddress as string | undefined) ||
            (asset.address as string | undefined) ||
            "";

          let enriched: Record<string, unknown>;

          if (existing) {
            enriched = {
              ...asset,
              collectionAddress: existing,
              nftGetGemsCollectionId: (asset.nftGetGemsCollectionId as string | undefined) || existing,
            };
          } else if (nftAddress) {
            const resolved = collectionByNftAddress.get(normalizeAddr(nftAddress)) ?? null;
            if (!resolved) {
              enriched = { ...asset };
            } else {
              enriched = {
                ...asset,
                collectionAddress: resolved,
                nftGetGemsCollectionId: (asset.nftGetGemsCollectionId as string | undefined) || resolved,
              };
            }
          } else {
            enriched = { ...asset };
          }

          // Enrich name from TonAPI if current name lacks item number
          const currentName = enriched.name as string | undefined;
          if (nftAddress && (!currentName || !currentName.includes("#"))) {
            const tonApiName = nameByNftAddress.get(normalizeAddr(nftAddress));
            if (tonApiName && tonApiName.includes("#")) {
              enriched.name = tonApiName;
            }
          }

          return enriched;
        };

        const nftAssets = nftAssetsRaw.map((a) => applyResolvedCollection(a as Record<string, unknown>));
        const offchainAssets = offchainAssetsRaw.map((a) => applyResolvedCollection(a as Record<string, unknown>));

        const nftsWithCol = nftAssets.filter((nft) => !!(nft as Record<string, unknown>).collectionAddress).length;
        const nftsWithout = nftAssets.length - nftsWithCol;
        console.log("fetch_assets counts:", {
          externalNfts: normalizedExternalNfts.length,
          embeddedNfts: embeddedNftsFromOffchain.length,
          offchain: offchainAssets.length,
          nftsWithCollection: nftsWithCol,
          offchainWithCollection: offchainAssets.filter((asset) => !!(asset as Record<string, unknown>).collectionAddress).length,
        });
        if (nftsWithout > 0) {
          const unresolvedSample = nftAssets
            .filter((nft) => !(nft as Record<string, unknown>).collectionAddress)
            .slice(0, 3)
            .map((nft) => {
              const r = nft as Record<string, unknown>;
              return { id: r.id, nftAddress: r.nftAddress, name: r.name };
            });
          console.warn(`[Goodies] ${nftsWithout} NFTs missing collectionAddress. Sample:`, JSON.stringify(unresolvedSample));
        }

        return new Response(JSON.stringify({ nfts: nftAssets, offchain: offchainAssets }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Unknown error";
        return new Response(JSON.stringify({ error: msg }), {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    // ─── execute_action (immediate, for free users doing 1 at a time) ──
    if (action === "execute_action") {
      const { telegramAccountId, actionType, actionParams } = body;
      if (!telegramAccountId || !actionType) {
        return new Response(JSON.stringify({ error: "Missing required fields" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Check no in-progress action exists for this account — auto-fail stale ones first
      const { data: inProgressItems } = await serviceClient
        .from("goodies_action_queue")
        .select("id, status, started_at")
        .eq("telegram_account_id", telegramAccountId)
        .eq("user_id", userId)
        .in("status", ["in_progress", "pending"])
        .order("created_at", { ascending: true });

      if (inProgressItems && inProgressItems.length > 0) {
        // Auto-fail any in_progress items older than 180s (stale recovery)
        const now = Date.now();
        const STALE_MS = 180_000;
        for (const item of inProgressItems) {
          if (item.status === "in_progress" && item.started_at) {
            const age = now - new Date(item.started_at).getTime();
            if (age > STALE_MS) {
              await serviceClient
                .from("goodies_action_queue")
                .update({
                  status: "failed",
                  completed_at: new Date().toISOString(),
                  error_message: "Action timed out while processing. Please retry.",
                })
                .eq("id", item.id)
                .eq("status", "in_progress");
            }
          }
        }

        // Re-check after cleanup
        const { data: stillActive } = await serviceClient
          .from("goodies_action_queue")
          .select("id")
          .eq("telegram_account_id", telegramAccountId)
          .eq("user_id", userId)
          .in("status", ["in_progress", "pending"])
          .limit(1);

        if (stillActive && stillActive.length > 0) {
          return new Response(JSON.stringify({ error: "Another action is already in progress. Wait for it to complete." }), {
            status: 409,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      }

      try {
        const { token: validToken } = await getAccountAndToken(serviceClient, userId, telegramAccountId);
        let result: unknown;

        switch (actionType) {
          case "mint":
            result = await mintNft(validToken, actionParams.packId);
            break;
          case "withdraw_nft":
            result = await withdrawNft(validToken, {
              packId: actionParams.packId,
              address: actionParams.address,
            });
            break;
          case "withdraw_external_nft":
            result = await withdrawExternalNft(validToken, {
              externalNftId: actionParams.externalNftId,
              address: actionParams.address,
            });
            break;
          case "withdraw_ton":
            result = await withdrawTon(validToken, { address: actionParams.address, amount: actionParams.amount });
            break;
          case "sync_nfts":
            result = await syncDepositedNfts(validToken);
            break;
          default:
            return new Response(JSON.stringify({ error: "Invalid action type" }), {
              status: 400,
              headers: { ...corsHeaders, "Content-Type": "application/json" },
            });
        }

        // Log as completed queue item (skip for sync_nfts — not a queued action)
        if (actionType !== "sync_nfts") {
          await serviceClient.from("goodies_action_queue").insert({
            user_id: userId,
            telegram_account_id: telegramAccountId,
            action_type: actionType,
            action_params: actionParams || {},
            status: "completed",
            started_at: new Date().toISOString(),
            completed_at: new Date().toISOString(),
            result: result as Record<string, unknown>,
          });
        }

        return new Response(JSON.stringify({ success: true, result }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Unknown error";
        return new Response(JSON.stringify({ error: msg }), {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    // ─── enqueue_action (for pro users) ──────────────────────────
    if (action === "enqueue_action") {
      const { telegramAccountId, actionType, actionParams } = body;
      if (!telegramAccountId || !actionType) {
        return new Response(JSON.stringify({ error: "Missing required fields" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const normalizedParams = (actionParams && typeof actionParams === "object"
        ? actionParams
        : {}) as Record<string, unknown>;

      const duplicateFilter = buildDuplicateQueueFilter(actionType, normalizedParams);
      if (duplicateFilter) {
        let duplicateQuery = serviceClient
          .from("goodies_action_queue")
          .select("*")
          .eq("telegram_account_id", telegramAccountId)
          .eq("user_id", userId)
          .eq("action_type", actionType)
          .in("status", ["pending", "in_progress"])
          .order("created_at", { ascending: true })
          .limit(1);

        if (duplicateFilter.kind === "packId") {
          duplicateQuery = duplicateQuery.contains("action_params", { packId: duplicateFilter.value });
        } else {
          duplicateQuery = duplicateQuery.contains("action_params", { externalNftId: duplicateFilter.value });
        }

        const { data: existingDuplicate } = await duplicateQuery.maybeSingle();
        if (existingDuplicate) {
          return new Response(JSON.stringify({ success: true, alreadyQueued: true, queueItem: existingDuplicate }), {
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      }

      // Get max display_order
      const { data: maxOrderData } = await serviceClient
        .from("goodies_action_queue")
        .select("display_order")
        .eq("telegram_account_id", telegramAccountId)
        .eq("user_id", userId)
        .in("status", ["pending", "in_progress"])
        .order("display_order", { ascending: false })
        .limit(1);

      const nextOrder = (maxOrderData?.[0]?.display_order ?? -1) + 1;

      const estimatedDuration = actionType === "sync_nfts" ? 60 : 30;

      const { data: inserted, error: insertErr } = await serviceClient
        .from("goodies_action_queue")
        .insert({
          user_id: userId,
          telegram_account_id: telegramAccountId,
          action_type: actionType,
          action_params: normalizedParams,
          display_order: nextOrder,
          estimated_duration_seconds: estimatedDuration,
        })
        .select("*")
        .single();

      if (insertErr) {
        return new Response(JSON.stringify({ error: "Failed to enqueue action" }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      return new Response(JSON.stringify({ success: true, queueItem: inserted }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ─── process_queue ───────────────────────────────────────────
    if (action === "process_queue") {
      const { telegramAccountId } = body;
      if (!telegramAccountId) {
        return new Response(JSON.stringify({ error: "Missing telegramAccountId" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const result = await processNextQueueItem(serviceClient, userId, telegramAccountId);

      return new Response(JSON.stringify({ result }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ─── get_queue ───────────────────────────────────────────────
    if (action === "get_queue") {
      const { telegramAccountId } = body;
      if (!telegramAccountId) {
        return new Response(JSON.stringify({ error: "Missing telegramAccountId" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data: items, error: queueErr } = await serviceClient
        .from("goodies_action_queue")
        .select("*")
        .eq("telegram_account_id", telegramAccountId)
        .eq("user_id", userId)
        .in("status", ["pending", "in_progress", "completed", "failed", "cancelled"])
        .order("created_at", { ascending: false })
        .limit(50);

      if (queueErr) {
        return new Response(JSON.stringify({ error: "Failed to fetch queue" }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      return new Response(JSON.stringify({ queue: items || [] }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ─── cancel_queue_item ───────────────────────────────────────
    if (action === "cancel_queue_item") {
      const { queueItemId } = body;
      if (!queueItemId) {
        return new Response(JSON.stringify({ error: "Missing queueItemId" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data: item } = await serviceClient
        .from("goodies_action_queue")
        .select("status")
        .eq("id", queueItemId)
        .eq("user_id", userId)
        .single();

      if (!item) {
        return new Response(JSON.stringify({ error: "Queue item not found" }), {
          status: 404,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Allow cancelling pending, in_progress, and failed items.
      // If already completed/cancelled, treat as idempotent success to avoid noisy 409 races.
      if (item.status !== "pending" && item.status !== "in_progress" && item.status !== "failed") {
        return new Response(JSON.stringify({ success: true, alreadyFinal: true }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      await serviceClient
        .from("goodies_action_queue")
        .update({ status: "cancelled", completed_at: new Date().toISOString() })
        .eq("id", queueItemId)
        .eq("user_id", userId)
        .in("status", ["pending", "in_progress", "failed"]);

      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ─── cancel_all_queue ────────────────────────────────────────
    if (action === "cancel_all_queue") {
      const { telegramAccountId } = body;
      if (!telegramAccountId) {
        return new Response(JSON.stringify({ error: "Missing telegramAccountId" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Cancel All only cancels pending items — in_progress items are left running
      await serviceClient
        .from("goodies_action_queue")
        .update({ status: "cancelled", completed_at: new Date().toISOString() })
        .eq("telegram_account_id", telegramAccountId)
        .eq("user_id", userId)
        .in("status", ["pending"]);

      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ─── retry_queue_item ────────────────────────────────────────
    if (action === "retry_queue_item") {
      const { queueItemId } = body;
      if (!queueItemId) {
        return new Response(JSON.stringify({ error: "Missing queueItemId" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data: item } = await serviceClient
        .from("goodies_action_queue")
        .select("status")
        .eq("id", queueItemId)
        .eq("user_id", userId)
        .single();

      if (!item) {
        return new Response(JSON.stringify({ error: "Queue item not found" }), {
          status: 404,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      if (item.status !== "failed") {
        return new Response(JSON.stringify({ error: "Only failed items can be retried" }), {
          status: 409,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      await serviceClient
        .from("goodies_action_queue")
        .update({ status: "pending", started_at: null, completed_at: null, error_message: null, retry_count: 0 })
        .eq("id", queueItemId);

      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ error: "Invalid action" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    console.error("Edge function error:", error);
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
