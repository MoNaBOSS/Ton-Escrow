import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { status: 200 });
  }

  // Authenticate: require service role key, CRON_API_KEY, or anon key (for pg_cron)
  const authHeader = req.headers.get("authorization") || "";
  const apiKey = req.headers.get("x-api-key") || "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const cronApiKey = Deno.env.get("CRON_API_KEY") || "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";

  const isServiceRole = serviceRoleKey && authHeader === `Bearer ${serviceRoleKey}`;
  const isCronKey = cronApiKey && apiKey === cronApiKey;
  const isAnonKey = anonKey && authHeader === `Bearer ${anonKey}`;

  if (!isServiceRole && !isCronKey && !isAnonKey) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const supabase = createClient(supabaseUrl, serviceRoleKey);

  // Find offers stuck in "initializing" for more than 15 minutes
  const cutoff = new Date(Date.now() - 15 * 60 * 1000).toISOString();

  const { data: staleOffers, error: fetchErr } = await supabase
    .from("escrow_offers")
    .select("id, offer_code, user_id, nft_addresses, offer_address")
    .eq("status", "initializing")
    .lt("created_at", cutoff);

  if (fetchErr) {
    console.error("[escrow-cleanup] fetch error:", fetchErr.message);
    return new Response(JSON.stringify({ error: "Failed to fetch stale offers" }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }

  if (!staleOffers || staleOffers.length === 0) {
    return new Response(JSON.stringify({ cleaned: 0 }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }

  console.log(`[escrow-cleanup] Found ${staleOffers.length} stale initializing offers`);

  let cleaned = 0;
  for (const offer of staleOffers) {
    // If contract was never deployed (pending:), just cancel it outright
    // If contract was deployed, set to expired so creator can claim any deposited NFTs on-chain
    const newStatus = offer.offer_address.startsWith("pending:") ? "cancelled" : "expired";

    const { error: updateErr } = await supabase
      .from("escrow_offers")
      .update({ status: newStatus, updated_at: new Date().toISOString() })
      .eq("id", offer.id);

    if (updateErr) {
      console.error(`[escrow-cleanup] Failed to update offer ${offer.id}:`, updateErr.message);
    } else {
      console.log(`[escrow-cleanup] Offer ${offer.offer_code} → ${newStatus}`);
      cleaned++;
    }
  }

  return new Response(JSON.stringify({ cleaned, total: staleOffers.length }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
});
