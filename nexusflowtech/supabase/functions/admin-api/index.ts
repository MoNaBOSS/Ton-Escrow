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
      // Fetch all data sources in parallel
      const [
        { data: proRevenue },
        { data: escrowOffers },
        { data: txHistory },
        { data: goodiesActions },
        { data: allProfiles },
      ] = await Promise.all([
        serviceClient
          .from("subscription_payments")
          .select("amount_usd, amount_token, payment_token, confirmed_at, status, user_id")
          .eq("status", "confirmed"),
        serviceClient
          .from("escrow_offers")
          .select("status, fee_ton, created_at, completed_at"),
        serviceClient
          .from("transaction_history")
          .select("service_fee_ton, transaction_type, created_at, user_id"),
        serviceClient
          .from("goodies_action_queue")
          .select("user_id, action_type, completed_at")
          .eq("status", "completed")
          .not("action_type", "eq", "sync_nfts"),
        serviceClient
          .from("profiles")
          .select("user_id, display_name, escrow_key, subscription_tier, lifetime_pro"),
      ]);

      // Build activity map from transactions + goodies actions
      const userActivity: Record<string, {
        count: number;
        typeCounts: Record<string, number>;
        totalServiceFees: number;
      }> = {};

      const addActivity = (userId: string, type: string, serviceFee = 0) => {
        if (!userActivity[userId]) {
          userActivity[userId] = { count: 0, typeCounts: {}, totalServiceFees: 0 };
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
        addActivity(ga.user_id, `goodies_${ga.action_type}`);
      });

      // Build subscription revenue per user
      const userSubRevenue: Record<string, number> = {};
      (proRevenue || []).forEach((p: any) => {
        userSubRevenue[p.user_id] = (userSubRevenue[p.user_id] || 0) + Number(p.amount_usd);
      });

      // Start from ALL profiles so every registered user appears
      const allUserIds = new Set<string>(
        (allProfiles || []).map((p: any) => p.user_id as string)
      );
      // Also include any user_id from activity/payments not yet in profiles (edge case)
      Object.keys(userActivity).forEach((id) => allUserIds.add(id));
      Object.keys(userSubRevenue).forEach((id) => allUserIds.add(id));

      // Build profile lookup
      const profileMap: Record<string, any> = {};
      (allProfiles || []).forEach((p: any) => {
        profileMap[p.user_id] = p;
      });

      // Confirmed payment user IDs to distinguish trial from paid Pro
      const paidUserIds = new Set(
        (proRevenue || []).map((p: any) => p.user_id as string)
      );

      const mergedUsers = Array.from(allUserIds).map((userId) => {
        const activity = userActivity[userId];
        const profile = profileMap[userId];
        const rawTier = profile?.subscription_tier || "free";
        const lifetimePro = profile?.lifetime_pro || false;
        const isTrial = rawTier === "pro" && !lifetimePro && !paidUserIds.has(userId);
        const typeCounts = activity?.typeCounts ?? {};
        const mostFrequentType = Object.entries(typeCounts)
          .sort(([, a], [, b]) => (b as number) - (a as number))[0]?.[0] || "—";

        return {
          userId,
          count: activity?.count ?? 0,
          displayName: profile?.display_name || null,
          escrowKey: profile?.escrow_key || null,
          tier: isTrial ? "trial" : rawTier,
          mostFrequentType,
          typeCounts,
          totalServiceFees: activity?.totalServiceFees ?? 0,
          subscriptionRevenue: userSubRevenue[userId] ?? 0,
        };
      });

      // Sort by action count desc, then subscription revenue as tiebreaker
      mergedUsers.sort((a, b) => b.count - a.count || b.subscriptionRevenue - a.subscriptionRevenue);

      return new Response(
        JSON.stringify({
          proRevenue: proRevenue || [],
          escrowOffers: escrowOffers || [],
          platformFees: txHistory || [],
          topUsers: mergedUsers,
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
