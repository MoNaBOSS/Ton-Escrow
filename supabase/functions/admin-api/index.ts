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

Deno.serve(async (req) => {
  const cors = getCorsHeaders(req);
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: cors });
  }

  try {
    const authHeader = req.headers.get("authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...cors, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;

    // Verify user
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...cors, "Content-Type": "application/json" },
      });
    }

    // Check admin role
    const serviceClient = createClient(supabaseUrl, serviceKey);
    const { data: roleData } = await serviceClient
      .from("user_roles")
      .select("role")
      .eq("user_id", user.id)
      .eq("role", "admin")
      .maybeSingle();

    if (!roleData) {
      return new Response(JSON.stringify({ error: "Forbidden" }), {
        status: 403,
        headers: { ...cors, "Content-Type": "application/json" },
      });
    }

    const { action, ...params } = await req.json();

    if (action === "clear_all_queues") {
      // Delete all pending/in_progress queue items
      const { error } = await serviceClient
        .from("goodies_action_queue")
        .delete()
        .in("status", ["pending", "in_progress"]);
      if (error) throw error;
      return new Response(JSON.stringify({ success: true }), {
        headers: { ...cors, "Content-Type": "application/json" },
      });
    }

    if (action === "get_metrics") {
      // Pro membership revenue
      const { data: proRevenue } = await serviceClient
        .from("subscription_payments")
        .select("amount_usd, amount_token, payment_token, confirmed_at, status, user_id")
        .eq("status", "confirmed");

      // Escrow offers
      const { data: escrowOffers } = await serviceClient
        .from("escrow_offers")
        .select("status, fee_ton, created_at, completed_at");

      // Transaction history for fees
      const { data: txHistory } = await serviceClient
        .from("transaction_history")
        .select("service_fee_ton, transaction_type, created_at, user_id");

      // Goodies completed actions (mint, withdraw_nft, withdraw_ton, etc.)
      const { data: goodiesActions } = await serviceClient
        .from("goodies_action_queue")
        .select("user_id, action_type, completed_at")
        .eq("status", "completed")
        .not("action_type", "eq", "sync_nfts");

      // Build activity map from transactions + goodies actions
      const userActivity: Record<string, {
        count: number;
        userId: string;
        typeCounts: Record<string, number>;
        totalServiceFees: number;
      }> = {};

      const addActivity = (userId: string, type: string, serviceFee = 0) => {
        if (!userActivity[userId]) {
          userActivity[userId] = { count: 0, userId, typeCounts: {}, totalServiceFees: 0 };
        }
        const entry = userActivity[userId];
        entry.count++;
        entry.typeCounts[type] = (entry.typeCounts[type] || 0) + 1;
        entry.totalServiceFees += serviceFee;
      };

      (txHistory || []).forEach((tx: any) => {
        addActivity(tx.user_id, tx.transaction_type, Number(tx.service_fee_ton || 0));
      });

      (goodiesActions || []).forEach((ga: any) => {
        const label = `goodies_${ga.action_type}`;
        addActivity(ga.user_id, label);
      });

      // Build subscription revenue per user
      const userSubRevenue: Record<string, number> = {};
      (proRevenue || []).forEach((p: any) => {
        userSubRevenue[p.user_id] = (userSubRevenue[p.user_id] || 0) + Number(p.amount_usd);
      });

      // Merge: ensure users with subscription payments appear even without transactions
      const allUserIds = new Set<string>([
        ...Object.keys(userActivity),
        ...Object.keys(userSubRevenue),
      ]);

      const mergedUsers = Array.from(allUserIds).map((userId) => {
        const activity = userActivity[userId];
        return {
          userId,
          count: activity?.count ?? 0,
          typeCounts: activity?.typeCounts ?? {},
          totalServiceFees: activity?.totalServiceFees ?? 0,
          subscriptionRevenue: userSubRevenue[userId] ?? 0,
        };
      });

      // Sort by transaction count, then by subscription revenue as tiebreaker
      mergedUsers.sort((a, b) => b.count - a.count || b.subscriptionRevenue - a.subscriptionRevenue);
      const topUsers = mergedUsers; // Return all users — pagination handled client-side

      // Fetch display names for top users
      const topUserIds = topUsers.map((u) => u.userId);
      const { data: profiles } = await serviceClient
        .from("profiles")
        .select("user_id, display_name, escrow_key, subscription_tier, lifetime_pro")
        .in("user_id", topUserIds);

      // Fetch confirmed payment user IDs to distinguish trial from paid Pro
      const { data: confirmedPayments } = await serviceClient
        .from("subscription_payments")
        .select("user_id")
        .eq("status", "confirmed")
        .in("user_id", topUserIds);

      const paidUserIds = new Set((confirmedPayments || []).map((p: any) => p.user_id));

      const profileMap: Record<string, any> = {};
      (profiles || []).forEach((p: any) => {
        profileMap[p.user_id] = p;
      });

      const topUsersWithNames = topUsers.map((u) => {
        const mostFrequentType = Object.entries(u.typeCounts)
          .sort(([, a], [, b]) => b - a)[0]?.[0] || "—";
        const profile = profileMap[u.userId];
        const rawTier = profile?.subscription_tier || "free";
        const lifetimePro = profile?.lifetime_pro || false;
        const isTrial = rawTier === "pro" && !lifetimePro && !paidUserIds.has(u.userId);
        return {
          userId: u.userId,
          count: u.count,
          displayName: profile?.display_name || null,
          escrowKey: profile?.escrow_key || null,
          tier: isTrial ? "trial" : rawTier,
          mostFrequentType,
          typeCounts: u.typeCounts,
          totalServiceFees: u.totalServiceFees,
          subscriptionRevenue: u.subscriptionRevenue,
        };
      });

      return new Response(
        JSON.stringify({
          proRevenue: proRevenue || [],
          escrowOffers: escrowOffers || [],
          platformFees: txHistory || [],
          topUsers: topUsersWithNames,
        }),
        { headers: { ...cors, "Content-Type": "application/json" } }
      );
    }

    return new Response(JSON.stringify({ error: "Unknown action" }), {
      status: 400,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("admin-api error:", e);
    return new Response(JSON.stringify({ error: String(e) }), {
      status: 500,
      headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
    });
  }
});
