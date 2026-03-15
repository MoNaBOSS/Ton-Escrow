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

interface TelegramAuthData {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
  auth_date: number;
  hash: string;
}

const encoder = new TextEncoder();

function toHex(bytes: Uint8Array) {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function timingSafeEqualHex(a: string, b: string) {
  if (a.length !== b.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i++) {
    out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return out === 0;
}

async function sha256Bytes(data: Uint8Array) {
  const digest = await crypto.subtle.digest("SHA-256", data.buffer as ArrayBuffer);
  return new Uint8Array(digest);
}

async function hmacSha256(keyBytes: Uint8Array, message: string) {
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

async function verifyTelegramAuth(authData: TelegramAuthData, botToken: string) {
  const { hash, ...rest } = authData;

  const checkString = Object.entries(rest)
    .filter(([, v]) => v !== undefined && v !== null)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${String(v)}`)
    .join("\n");

  const secretKey = await sha256Bytes(encoder.encode(botToken));
  const calculated = toHex(await hmacSha256(secretKey, checkString));

  if (!timingSafeEqualHex(calculated, hash)) return false;

  // Allow 1 day
  const now = Math.floor(Date.now() / 1000);
  if (now - authData.auth_date > 86400) return false;

  return true;
}

function authenticateUser(req: Request) {
  const authHeader = req.headers.get("authorization");
  if (!authHeader) {
    return { authHeader: null, error: "Missing authorization header" };
  }
  return { authHeader, error: null };
}

serve(async (req) => {
  const corsHeaders = getCorsHeaders(req);

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const botToken = Deno.env.get("TELEGRAM_BOT_TOKEN");
    if (!botToken) {
      return new Response(
        JSON.stringify({ error: "Telegram bot token is not configured.", setup_required: true }),
        { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !supabaseServiceKey) {
      return new Response(
        JSON.stringify({ error: "Backend is not configured." }),
        { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Authenticate the calling user via their JWT
    const { authHeader, error: authError } = authenticateUser(req);
    if (authError || !authHeader) {
      return new Response(
        JSON.stringify({ error: authError || "Missing authorization header" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const supabaseUser = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const userToken = authHeader.replace("Bearer ", "");
    const { data: claimsResult, error: userError } = await supabaseUser.auth.getClaims(userToken);
    if (userError || !claimsResult?.claims) {
      return new Response(
        JSON.stringify({ error: "Unauthorized" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }
    const user = { id: claimsResult.claims.sub as string };

    const body = await req.json();
    const action = body?.action;

    // Validate action if provided
    if (action && action !== "create_link_request") {
      // Not a known action, fall through to widget link flow
    }

    // Route: create_link_request (bot deep link flow)
    if (action === "create_link_request") {
      return await handleCreateLinkRequest(supabaseAdmin, user.id, botToken, corsHeaders);
    }

    // Route: widget-based linking (original flow)
    return await handleWidgetLink(supabaseAdmin, user.id, body as Partial<TelegramAuthData>, botToken, corsHeaders);
  } catch (error: unknown) {
    console.error("Link Telegram error:", error);
    return new Response(
      JSON.stringify({ error: "An error occurred. Please try again later." }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});

// deno-lint-ignore no-explicit-any
async function handleCreateLinkRequest(
  supabaseAdmin: any,
  userId: string,
  _botToken: string,
  corsHeaders: Record<string, string>,
) {
  // Generate a unique token
  const token = crypto.randomUUID();

  // Get the bot name from env
  const botName = Deno.env.get("VITE_TELEGRAM_BOT_NAME");
  if (!botName) {
    return new Response(
      JSON.stringify({ error: "Bot name not configured" }),
      { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }

  // Cancel any existing pending requests for this user
  await supabaseAdmin
    .from("telegram_link_requests")
    .update({ status: "expired" })
    .eq("user_id", userId)
    .eq("status", "pending");

  // Insert the new link request
  const { error: insertError } = await supabaseAdmin
    .from("telegram_link_requests")
    .insert({
      user_id: userId,
      token,
      status: "pending",
    });

  if (insertError) {
    console.error("Error creating link request:", insertError);
    throw insertError;
  }

  const deepLink = `https://t.me/${botName}?start=link_${token}`;

  console.log("Created link request:", { userId, token, deepLink });

  return new Response(
    JSON.stringify({ success: true, token, deep_link: deepLink, bot_name: botName }),
    { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
  );
}

// deno-lint-ignore no-explicit-any
async function handleWidgetLink(
  supabaseAdmin: any,
  userId: string,
  authData: Partial<TelegramAuthData>,
  botToken: string,
  corsHeaders: Record<string, string>,
) {
  if (
    typeof authData?.id !== "number" ||
    typeof authData?.first_name !== "string" ||
    typeof authData?.auth_date !== "number" ||
    typeof authData?.hash !== "string"
  ) {
    return new Response(
      JSON.stringify({ error: "Invalid Telegram payload" }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }

  const isValid = await verifyTelegramAuth(authData as TelegramAuthData, botToken);
  if (!isValid) {
    return new Response(
      JSON.stringify({ error: "Invalid Telegram authentication data" }),
      { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }

  const telegramId = String(authData.id);

  // Check if this Telegram account is already linked to this user
  const { data: existing } = await supabaseAdmin
    .from("telegram_accounts")
    .select("id")
    .eq("user_id", userId)
    .eq("telegram_id", telegramId)
    .maybeSingle();

  if (existing) {
    return new Response(
      JSON.stringify({ error: "This Telegram account is already linked." }),
      { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }

  // Enforce 1 Telegram account limit
  const { count } = await supabaseAdmin
    .from("telegram_accounts")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId);

  if ((count ?? 0) >= 1) {
    return new Response(
      JSON.stringify({ error: "You can only link one Telegram account" }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }

  const isPrimary = true;

  const { error: insertError } = await supabaseAdmin
    .from("telegram_accounts")
    .insert({
      user_id: userId,
      telegram_id: telegramId,
      telegram_username: authData.username ?? null,
      telegram_first_name: authData.first_name ?? null,
      telegram_photo_url: authData.photo_url ?? null,
      is_primary: isPrimary,
    });

  if (insertError) {
    console.error("Error linking Telegram account:", insertError);
    throw insertError;
  }

  return new Response(
    JSON.stringify({ success: true, is_primary: isPrimary }),
    { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
  );
}
