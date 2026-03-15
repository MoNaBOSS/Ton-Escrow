import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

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

const encoder = new TextEncoder();

async function hmacSha256(keyBytes: Uint8Array, message: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes.buffer as ArrayBuffer,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return new Uint8Array(sig);
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function validateInitData(
  initDataRaw: string,
  botToken: string,
): Promise<{ valid: boolean; data: Record<string, string> }> {
  const params = new URLSearchParams(initDataRaw);
  const hash = params.get("hash");
  if (!hash) return { valid: false, data: {} };

  const entries: [string, string][] = [];
  params.forEach((value, key) => {
    if (key !== "hash") entries.push([key, value]);
  });
  entries.sort(([a], [b]) => a.localeCompare(b));
  const dataCheckString = entries.map(([k, v]) => `${k}=${v}`).join("\n");

  const secretKey = await hmacSha256(encoder.encode("WebAppData"), botToken);
  const calculated = toHex(await hmacSha256(secretKey, dataCheckString));

  if (calculated.length !== hash.length) return { valid: false, data: {} };
  let diff = 0;
  for (let i = 0; i < calculated.length; i++) {
    diff |= calculated.charCodeAt(i) ^ hash.charCodeAt(i);
  }
  if (diff !== 0) return { valid: false, data: {} };

  const authDate = parseInt(params.get("auth_date") || "0", 10);
  const now = Math.floor(Date.now() / 1000);
  if (now - authDate > 86400) return { valid: false, data: {} };

  const dataMap: Record<string, string> = {};
  params.forEach((value, key) => {
    dataMap[key] = value;
  });

  return { valid: true, data: dataMap };
}

function jsonResponse(body: unknown, status: number, corsHeaders: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

serve(async (req) => {
  const corsHeaders = getCorsHeaders(req);

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const botToken = Deno.env.get("TELEGRAM_BOT_TOKEN");
    if (!botToken) {
      return jsonResponse({ error: "Telegram not configured" }, 503, corsHeaders);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    const body = await req.json();
    const { init_data } = body;

    if (!init_data || typeof init_data !== "string") {
      return jsonResponse({ error: "Missing init_data" }, 400, corsHeaders);
    }

    const { valid, data } = await validateInitData(init_data, botToken);
    if (!valid) {
      return jsonResponse({ error: "Invalid or expired initData" }, 401, corsHeaders);
    }

    const userJson = data["user"];
    if (!userJson) {
      return jsonResponse({ error: "No user in initData" }, 400, corsHeaders);
    }

    let tgUser: {
      id: number;
      first_name: string;
      last_name?: string;
      username?: string;
      photo_url?: string;
    };
    try {
      tgUser = JSON.parse(userJson);
    } catch {
      return jsonResponse({ error: "Invalid user JSON in initData" }, 400, corsHeaders);
    }

    const telegramId = String(tgUser.id);
    const tgEmail = `telegram_${telegramId}@nexusflow.app`;
    const displayName = tgUser.first_name + (tgUser.last_name ? ` ${tgUser.last_name}` : "");

    console.log("[tma-auth] telegramId:", telegramId, "tgEmail:", tgEmail);

    // ── Step 1: Check telegram_accounts for a linked user (email-registered user who linked TG) ──
    const linkedUserId = await findLinkedUserIdByTelegramIdentity(
      supabase,
      telegramId,
      tgUser.username,
    );

    if (linkedUserId) {
      console.log("[tma-auth] Found linked telegram identity for user:", linkedUserId);
      const { data: userData } = await supabase.auth.admin.getUserById(linkedUserId);

      if (userData?.user?.email) {
        const { data: linkData, error: linkErr } = await supabase.auth.admin.generateLink({
          type: "magiclink",
          email: userData.user.email,
        });

        if (!linkErr && linkData?.properties?.action_link) {
          // Ensure numeric Telegram ID is paired for future exact matching
          await ensureTelegramPairingRecord(supabase, linkedUserId, telegramId, tgUser);

          // Update profile if needed
          await updateProfileIfNeeded(supabase, linkedUserId, tgUser);

          return jsonResponse({
            success: true,
            action: "login",
            redirect_url: linkData.properties.action_link,
            user: { id: linkedUserId, email: userData.user.email },
          }, 200, corsHeaders);
        }
        console.error("[tma-auth] Failed to generate link for linked account:", linkErr);
      }
    }

    // ── Step 2: Try magic link for telegram_*@nexusflow.app (returning TG-native user) ──
    try {
      const { data: linkData, error: linkErr } = await supabase.auth.admin.generateLink({
        type: "magiclink",
        email: tgEmail,
      });

      if (!linkErr && linkData?.properties?.action_link) {
        // User exists with TG email — get their ID from the link data
        const userId = linkData.user?.id;
        console.log("[tma-auth] Existing TG-native user found:", userId);

        if (userId) {
          await updateProfileIfNeeded(supabase, userId, tgUser);
        }

        return jsonResponse({
          success: true,
          action: "login",
          redirect_url: linkData.properties.action_link,
          user: { id: userId, email: tgEmail },
        }, 200, corsHeaders);
      }
    } catch (err) {
      // generateLink throws if user doesn't exist — continue to creation
      console.log("[tma-auth] No existing TG-native user, will create:", (err as Error).message);
    }

    // ── Step 3: Create new user ──
    console.log("[tma-auth] Creating new user for TG:", telegramId);
    const password = crypto.randomUUID();
    const { data: newUser, error: createErr } = await supabase.auth.admin.createUser({
      email: tgEmail,
      password,
      email_confirm: true,
      user_metadata: {
        telegram_id: telegramId,
        telegram_username: tgUser.username,
        telegram_first_name: tgUser.first_name,
        telegram_last_name: tgUser.last_name,
        telegram_photo_url: tgUser.photo_url,
      },
    });

    if (createErr) {
      console.error("[tma-auth] Error creating user:", createErr);
      throw createErr;
    }

    const newUserId = newUser?.user?.id;

    if (newUserId) {
      // Wait for trigger to create profile, then update it
      await new Promise((r) => setTimeout(r, 500));
      await supabase
        .from("profiles")
        .update({
          display_name: displayName,
          avatar_url: tgUser.photo_url ?? null,
        })
        .eq("user_id", newUserId);

      // Auto-link telegram account for the new user
      await supabase.from("telegram_accounts").insert({
        user_id: newUserId,
        telegram_id: telegramId,
        telegram_username: tgUser.username ?? null,
        telegram_first_name: tgUser.first_name ?? null,
        telegram_photo_url: tgUser.photo_url ?? null,
        is_primary: true,
      });
      console.log("[tma-auth] Auto-linked telegram_account for new user:", newUserId);
    }

    // Generate magic link for the new user
    const { data: linkData, error: linkErr } = await supabase.auth.admin.generateLink({
      type: "magiclink",
      email: tgEmail,
    });

    if (linkErr || !linkData?.properties?.action_link) {
      throw linkErr ?? new Error("Failed to generate magic link");
    }

    return jsonResponse({
      success: true,
      action: "signup",
      redirect_url: linkData.properties.action_link,
      user: { id: newUserId, email: tgEmail },
    }, 200, corsHeaders);

  } catch (error: unknown) {
    console.error("[tma-auth] Error:", error);
    return jsonResponse(
      { error: "Authentication failed. Please try again." },
      500,
      corsHeaders,
    );
  }
});

async function findLinkedUserIdByTelegramIdentity(
  supabase: ReturnType<typeof createClient>,
  telegramId: string,
  telegramUsername?: string,
): Promise<string | null> {
  const { data: exactMatch } = await supabase
    .from("telegram_accounts")
    .select("user_id")
    .eq("telegram_id", telegramId)
    .order("linked_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (exactMatch?.user_id) {
    return exactMatch.user_id;
  }

  if (!telegramUsername) {
    return null;
  }

  const { data: usernameMatch } = await supabase
    .from("telegram_accounts")
    .select("user_id")
    .eq("telegram_username", telegramUsername)
    .order("is_primary", { ascending: false })
    .order("linked_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  return usernameMatch?.user_id ?? null;
}

async function ensureTelegramPairingRecord(
  supabase: ReturnType<typeof createClient>,
  userId: string,
  telegramId: string,
  tgUser: { first_name: string; username?: string; photo_url?: string },
) {
  const { data: existing } = await supabase
    .from("telegram_accounts")
    .select("id")
    .eq("user_id", userId)
    .eq("telegram_id", telegramId)
    .maybeSingle();

  if (existing) return;

  const { error } = await supabase.from("telegram_accounts").insert({
    user_id: userId,
    telegram_id: telegramId,
    telegram_username: tgUser.username ?? null,
    telegram_first_name: tgUser.first_name ?? null,
    telegram_photo_url: tgUser.photo_url ?? null,
    is_primary: false,
  });

  if (error) {
    console.warn("[tma-auth] Unable to persist telegram pairing record:", error.message);
  }
}

/** Update profile display_name and avatar_url if not already set */
async function updateProfileIfNeeded(
  supabase: ReturnType<typeof createClient>,
  userId: string,
  tgUser: { first_name: string; last_name?: string; photo_url?: string },
) {
  const { data: profile } = await supabase
    .from("profiles")
    .select("display_name, avatar_url")
    .eq("user_id", userId)
    .maybeSingle();

  if (!profile) return;

  const updates: Record<string, string> = {};
  if (!profile.display_name) {
    updates.display_name = tgUser.first_name + (tgUser.last_name ? ` ${tgUser.last_name}` : "");
  }
  if (!profile.avatar_url && tgUser.photo_url) {
    updates.avatar_url = tgUser.photo_url;
  }
  if (Object.keys(updates).length > 0) {
    await supabase.from("profiles").update(updates).eq("user_id", userId);
  }
}
