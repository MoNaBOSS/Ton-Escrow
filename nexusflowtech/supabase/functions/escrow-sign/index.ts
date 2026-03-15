import { createClient } from "npm:@supabase/supabase-js@2";
import { beginCell, Address, Cell } from "npm:@ton/core@0.63.0";
import { Buffer } from "node:buffer";
import nacl from "npm:tweetnacl";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

// ── Factory address: normalize to URL-safe bounceable ──
const rawFactoryAddr = Deno.env.get("FACTORY_ADDRESS") ?? "";
let FACTORY_ADDRESS = "";
try {
  if (!rawFactoryAddr) throw new Error("empty");
  FACTORY_ADDRESS = Address.parse(rawFactoryAddr).toString({ urlSafe: true, bounceable: true, testOnly: false });
} catch {
  // Will be caught at request time
}

const TONAPI_BASE = "https://testnet.tonapi.io/v2";
const OP_DEPLOY_ESCROW = 0x22222222;

// ── Helpers ──────────────────────────────────────────────────────────────

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.startsWith("0x") ? hex.slice(2) : hex;
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(clean.substring(i * 2, i * 2 + 2), 16);
  return bytes;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function jsonResponse(data: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function parseSigningKey(hex: string): { seed: Uint8Array } {
  const keyBytes = hexToBytes(hex.trim());
  const seed = keyBytes.length >= 32 ? keyBytes.slice(0, 32) : keyBytes;
  if (seed.length !== 32) throw new Error("ESCROW_SIGNING_PRIVATE_KEY must be 32-byte seed hex (64 chars)");
  return { seed };
}

// ── Tier lookup ──────────────────────────────────────────────────────────
function parseAddressFromGetterResponse(json: any): string | null {
  // 1) Try explicit decoded formats first (future-proof)
  const decoded = json?.decoded;
  const decodedCandidate =
    decoded?.escrow_address ??
    decoded?.escrowAddress ??
    decoded?.address ??
    decoded?.value;

  if (typeof decodedCandidate === "string") {
    try {
      return Address.parse(decodedCandidate).toRawString();
    } catch {
      // continue
    }
  }

  // 2) TonAPI getter stack item
  const stackCell =
    json?.stack?.find?.((item: any) => item?.type === "cell")?.cell ??
    json?.stack?.find?.((item: any) => item?.type === "slice")?.cell ??
    json?.stack?.[0]?.cell;

  if (typeof stackCell === "string" && stackCell.length > 0) {
    try {
      const bocBytes = /^[0-9a-fA-F]+$/.test(stackCell)
        ? hexToBytes(stackCell)
        : new Uint8Array(Buffer.from(stackCell, "base64"));

      const roots = Cell.fromBoc(bocBytes);
      const queue: Cell[] = [...roots];
      const seen = new Set<string>();

      while (queue.length > 0) {
        const current = queue.shift()!;
        const hashHex = current.hash().toString("hex");
        if (seen.has(hashHex)) continue;
        seen.add(hashHex);

        // Try direct and shifted reads because TonAPI can wrap stack slices.
        for (const skip of [0, 1, 2, 3, 4, 8, 16, 24, 32]) {
          try {
            const s = current.beginParse();
            if (skip > 0) {
              if (s.remainingBits <= skip) continue;
              s.loadBits(skip);
            }

            try {
              const addrAny = s.loadAddressAny();
              if (addrAny instanceof Address) return addrAny.toRawString();
            } catch {
              // continue
            }
          } catch {
            // continue
          }
        }

        for (const ref of current.refs) queue.push(ref);
      }

      console.error("[escrow-sign] Could not decode address from getter stack cell", {
        stackCellLen: stackCell.length,
        rootCount: roots.length,
        rootBits: roots[0]?.bits?.length ?? 0,
        rootRefs: roots[0]?.refs?.length ?? 0,
      });
    } catch (e) {
      console.error("[escrow-sign] Failed to decode getter stack cell:", e);
    }
  }

  // 3) Last-resort scan for raw address shape
  const s = JSON.stringify(json);
  const rawMatch = s.match(/(?:0|-1):[0-9a-fA-F]{64}/);
  if (rawMatch) {
    try {
      return Address.parseRaw(rawMatch[0]).toRawString();
    } catch {
      // continue
    }
  }

  return null;
}

async function getEscrowAddressViaGetter(
  seller: Address,
  salt: bigint,
  tonapiHeaders: Record<string, string>,
): Promise<string> {
  const sellerRaw = seller.toRawString(); // "0:...."
  const url =
    `${TONAPI_BASE}/blockchain/accounts/${FACTORY_ADDRESS}/methods/get_escrow_address` +
    `?args=${encodeURIComponent(sellerRaw)}&args=${encodeURIComponent(salt.toString())}`;

  console.log("[escrow-sign] TonAPI getter URL:", url);

  // Try with auth headers first, fallback to unauthenticated on 401
  let res = await fetch(url, {
    headers: tonapiHeaders,
    signal: AbortSignal.timeout(8000),
  });

  if (res.status === 401 && Object.keys(tonapiHeaders).length > 0) {
    console.warn("[escrow-sign] TonAPI 401 with auth key, retrying without auth header");
    res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  }

  const json = await res.json().catch(() => ({}));
  if (!res.ok || json?.success === false) {
    throw new Error(`TonAPI get_escrow_address failed: HTTP ${res.status} :: ${JSON.stringify(json)}`);
  }

  const parsed = parseAddressFromGetterResponse(json);
  if (!parsed) {
    throw new Error(`Could not parse escrow address from TonAPI response: ${JSON.stringify(json).slice(0, 300)}...`);
  }

  return parsed;
}

async function getUserTier(adminClient: any, userId: string): Promise<number> {
  const { data: profile } = await adminClient
    .from("profiles")
    .select("subscription_tier, subscription_expires_at, lifetime_pro")
    .eq("user_id", userId)
    .maybeSingle();

  if (!profile) return 0;
  if (profile.lifetime_pro) return 1;
  if (profile.subscription_tier === "pro" && profile.subscription_expires_at) {
    if (new Date(profile.subscription_expires_at) > new Date()) return 1;
  }
  return 0;
}

// ── Actions ──────────────────────────────────────────────────────────────

async function handleSignDeploy(
  userId: string,
  body: any,
  signingKeyHex: string,
  adminClient: any,
  tonapiHeaders: Record<string, string>,
) {
  const { seller_address, salt, price_nano, expiration, receiver_wallet_address } = body;

  if (!seller_address || salt == null || price_nano == null || expiration == null) {
    return jsonResponse({ error: "Missing fields: seller_address, salt, price_nano, expiration" }, 400);
  }

  console.log("[escrow-sign][sign_deploy] FACTORY_ADDRESS:", FACTORY_ADDRESS, "(raw:", rawFactoryAddr, ")");

  const seller = Address.parse(seller_address);
  const saltBig = BigInt(salt);
  const priceBig = BigInt(price_nano);
  const expirationBig = BigInt(expiration);

  const tier = await getUserTier(adminClient, userId);

  // Keypair from seed
  const { seed } = parseSigningKey(signingKeyHex);
  const keyPair = nacl.sign.keyPair.fromSeed(seed);
  const backendPubkeyHex = bytesToHex(keyPair.publicKey);
  const backendPubkeyBig = BigInt("0x" + backendPubkeyHex);
  console.log("[deploy] seedLen:", seed.length, "derivedPubkeyHex:", backendPubkeyHex);

  // Build signature payload exactly as factory.fc verifies:
  const verifyPayload = beginCell()
    .storeAddress(seller)
    .storeUint(tier, 8)
    .storeUint(saltBig, 64)
    .storeCoins(priceBig)
    .storeUint(expirationBig, 64)
    .endCell();

  const payloadHash = verifyPayload.hash();
  const signature = nacl.sign.detached(new Uint8Array(payloadHash), keyPair.secretKey);

  // Self verify (debug)
  const ok = nacl.sign.detached.verify(new Uint8Array(payloadHash), signature, keyPair.publicKey);
  console.log("[deploy] self-verify:", ok);

  // Factory.fc parses fields in this order:
  // op(32), salt(64), SIGNATURE(512), price(coins), expiration(64), tier(8), backend_pubkey(256)
  // Single authoritative payload — no alternate/retry layout.
  const messageBody = beginCell()
    .storeUint(OP_DEPLOY_ESCROW, 32)
    .storeUint(saltBig, 64)
    .storeBuffer(Buffer.from(signature), 64) // signature right after salt
    .storeCoins(priceBig)
    .storeUint(expirationBig, 64)
    .storeUint(tier, 8)
    .storeUint(backendPubkeyBig, 256)
    .endCell();

  if (messageBody.refs.length !== 0) {
    return jsonResponse({ error: `BUG: deploy body has refs (${messageBody.refs.length})` }, 500);
  }

  const bodyBase64 = Buffer.from(messageBody.toBoc()).toString("base64");
  console.log("[escrow-sign][sign_deploy] payload bits:", messageBody.bits.length, "refs:", messageBody.refs.length, "boc_len:", bodyBase64.length);

  // Derive escrow address via factory getter
  let escrowAddress: string | null = null;
  try {
    escrowAddress = await getEscrowAddressViaGetter(seller, saltBig, tonapiHeaders);
    console.log("[escrow-sign][sign_deploy] escrow_address:", escrowAddress);
  } catch (e) {
    console.error("[deploy] get_escrow_address getter failed:", e);
  }

  return jsonResponse({
    signature: bytesToHex(signature),
    backend_pubkey: backendPubkeyHex,
    tier,
    message_body_boc: bodyBase64,
    escrow_address: escrowAddress,
  });
}

async function handleComputeAddress(body: any, tonapiHeaders: Record<string, string>) {
  const { seller_address, salt } = body;
  if (!seller_address || salt == null) return jsonResponse({ error: "Missing seller_address or salt" }, 400);

  const seller = Address.parse(seller_address);
  const saltBig = BigInt(salt);

  const escrow_address = await getEscrowAddressViaGetter(seller, saltBig, tonapiHeaders);
  return jsonResponse({ escrow_address });
}

async function handleSignAccept(
  userId: string,
  body: any,
  signingKeyHex: string,
  adminClient: any,
  _tonapiHeaders: Record<string, string>,
) {
  const { offer_id } = body;
  if (!offer_id || typeof offer_id !== "string") return jsonResponse({ error: "offer_id required" }, 400);

  const { data: offer, error: offerErr } = await adminClient
    .from("escrow_offers")
    .select("*")
    .eq("id", offer_id)
    .maybeSingle();

  if (offerErr || !offer) return jsonResponse({ error: "Offer not found" }, 404);

  if (offer.user_id === userId) return jsonResponse({ error: "Cannot accept your own offer" }, 400);
  if (offer.status !== "active") return jsonResponse({ error: `Offer is ${offer.status}, not active` }, 400);
  if (offer.offer_address?.startsWith?.("pending:")) return jsonResponse({ error: "Escrow not deployed yet" }, 400);

  const seller = Address.parse(offer.creator_wallet_address);
  const tier = await getUserTier(adminClient, userId);

  const payload = beginCell().storeAddress(seller).storeUint(tier, 8).endCell();
  const hash = payload.hash();

  const { seed } = parseSigningKey(signingKeyHex);
  const keyPair = nacl.sign.keyPair.fromSeed(seed);
  const signature = nacl.sign.detached(new Uint8Array(hash), keyPair.secretKey);

  const ok = nacl.sign.detached.verify(new Uint8Array(hash), signature, keyPair.publicKey);
  console.log("[accept] self-verify:", ok, "tier:", tier);

  return jsonResponse({
    signature: bytesToHex(signature),
    tier,
  });
}

// ── Main ─────────────────────────────────────────────────────────────────

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  console.log("ESCROW_SIGN_VERSION=2026-03-03-FACTORY-V2");
  console.log("[escrow-sign] FACTORY_ADDRESS:", FACTORY_ADDRESS, "(raw env:", rawFactoryAddr, ")");

  try {
    if (!FACTORY_ADDRESS) {
      return jsonResponse({ error: "FACTORY_ADDRESS not configured or unparseable. Raw value: " + rawFactoryAddr }, 500);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const signingKeyHex = Deno.env.get("ESCROW_SIGNING_PRIVATE_KEY");

    if (!signingKeyHex) return jsonResponse({ error: "ESCROW_SIGNING_PRIVATE_KEY not configured" }, 500);

    const authHeader = req.headers.get("authorization") ?? "";
    const token = authHeader.replace("Bearer ", "");

    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
    });

    const { data: userData, error: userError } = await userClient.auth.getUser(token);
    if (userError || !userData?.user) return jsonResponse({ error: "Unauthorized" }, 401);
    const userId = userData.user.id;

    const adminClient = createClient(supabaseUrl, supabaseServiceKey);

    const body = await req.json();
    const action = body.action ?? "sign_accept";

    const tonapiKey = Deno.env.get("TONAPI_KEY");
    const tonapiHeaders: Record<string, string> = {};
    if (tonapiKey) tonapiHeaders["Authorization"] = `Bearer ${tonapiKey}`;

    if (action === "sign_deploy") {
      return await handleSignDeploy(userId, body, signingKeyHex, adminClient, tonapiHeaders);
    }
    if (action === "compute_address") {
      return await handleComputeAddress(body, tonapiHeaders);
    }
    return await handleSignAccept(userId, body, signingKeyHex, adminClient, tonapiHeaders);
  } catch (err) {
    console.error("escrow-sign error:", err);
    return jsonResponse({ error: "Unexpected error. Check function logs." }, 500);
  }
});
