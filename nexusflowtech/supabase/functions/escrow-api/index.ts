import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const APP_URL = "https://nexusflowtech.lovable.app";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

// deno-lint-ignore no-explicit-any
async function sendTelegramNotification(
  adminClient: any,
  recipientUserId: string,
  text: string,
  offerCode: string,
) {
  try {
    const botToken = Deno.env.get("TELEGRAM_BOT_TOKEN");
    if (!botToken) return;

    const { data: tgAccount } = await adminClient
      .from("telegram_accounts")
      .select("telegram_id")
      .eq("user_id", recipientUserId)
      .eq("is_primary", true)
      .maybeSingle();

    if (!tgAccount?.telegram_id) return;

    const offerUrl = `${APP_URL}/escrow?code=${offerCode}`;

    const payload = {
      chat_id: tgAccount.telegram_id,
      text,
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [[{ text: "🔗 View Offer", url: offerUrl }]],
      },
    };

    const res = await fetch(
      `https://api.telegram.org/bot${botToken}/sendMessage`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
    );
    if (!res.ok) {
      console.error("Telegram notification failed:", await res.text());
    }
  } catch (e) {
    console.error("Error sending Telegram notification:", e);
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY")!;

    const authHeader = req.headers.get("authorization") ?? "";
    const token = authHeader.replace("Bearer ", "");

    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
    });

    const {
      data: { user },
      error: authError,
    } = await userClient.auth.getUser(token);

    if (authError || !user) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const adminClient = createClient(supabaseUrl, supabaseServiceKey);
    const body = await req.json();
    const { action } = body;

    // ── GET MY ESCROW KEY ─────────────────────────────────
    if (action === "get_my_escrow_key") {
      const { data, error } = await userClient
        .from("profiles")
        .select("escrow_key")
        .eq("user_id", user.id)
        .maybeSingle();

      if (error || !data) {
        return new Response(JSON.stringify({ error: "Profile not found" }), {
          status: 404,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      return new Response(JSON.stringify({ escrow_key: data.escrow_key }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── RESOLVE ESCROW KEY ────────────────────────────────
    if (action === "resolve_escrow_key") {
      const { escrow_key } = body;
      if (!escrow_key || typeof escrow_key !== "string" || escrow_key.length !== 8) {
        return new Response(JSON.stringify({ error: "Invalid escrow key" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data, error } = await adminClient
        .from("profiles")
        .select("user_id, display_name")
        .eq("escrow_key", escrow_key.toUpperCase())
        .maybeSingle();

      if (error || !data) {
        return new Response(JSON.stringify({ error: "User not found with this Escrow Key" }), {
          status: 404,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      if (data.user_id === user.id) {
        return new Response(JSON.stringify({ error: "You cannot send an offer to yourself" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      return new Response(JSON.stringify({
        user_id: data.user_id,
        display_name: data.display_name || "User",
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── RESOLVE USER IDS TO ESCROW KEYS ───────────────────
    if (action === "resolve_user_escrow_keys") {
      const { user_ids } = body;
      if (!Array.isArray(user_ids) || user_ids.length === 0) {
        return new Response(JSON.stringify({ keys: {} }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Deduplicate and limit
      const uniqueIds = [...new Set(user_ids as string[])].slice(0, 50);

      const { data, error } = await adminClient
        .from("profiles")
        .select("user_id, escrow_key")
        .in("user_id", uniqueIds);

      if (error) {
        return new Response(JSON.stringify({ keys: {} }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const keys: Record<string, string> = {};
      for (const row of data || []) {
        keys[row.user_id] = row.escrow_key;
      }

      return new Response(JSON.stringify({ keys }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── CREATE OFFER ──────────────────────────────────────
    if (action === "create_offer") {
      const {
        offer_address,
        offer_code,
        creator_wallet_address,
        receiver_escrow_key,
        nft_addresses,
        nft_names,
        nft_images,
        asking_price_ton,
        expiration_timestamp,
        factory_nonce,
        transaction_hash,
      } = body;

      if (!offer_address || !offer_code || !creator_wallet_address || !asking_price_ton || !expiration_timestamp) {
        return new Response(JSON.stringify({ error: "Missing required fields" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      if (typeof asking_price_ton !== "number" || asking_price_ton < 1) {
        return new Response(JSON.stringify({ error: "Minimum asking price is 1 TON" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const tonAddrRegex = /^(UQ|EQ|0:)[A-Za-z0-9_\-+/]{32,64}$/;
      if (!tonAddrRegex.test(creator_wallet_address)) {
        return new Response(JSON.stringify({ error: "Invalid creator wallet address" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data: wallet } = await userClient
        .from("wallets")
        .select("id")
        .eq("wallet_address", creator_wallet_address)
        .eq("connection_type", "linked")
        .maybeSingle();

      if (!wallet) {
        return new Response(JSON.stringify({ error: "Wallet not linked to your account" }), {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      let receiverUserId: string | null = null;
      if (receiver_escrow_key && typeof receiver_escrow_key === "string" && receiver_escrow_key.length === 8) {
        const { data: receiverProfile } = await adminClient
          .from("profiles")
          .select("user_id")
          .eq("escrow_key", receiver_escrow_key.toUpperCase())
          .maybeSingle();

        if (!receiverProfile) {
          return new Response(JSON.stringify({ error: "Receiver Escrow Key not found" }), {
            status: 404,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }

        if (receiverProfile.user_id === user.id) {
          return new Response(JSON.stringify({ error: "Cannot create an offer to yourself" }), {
            status: 400,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }

        receiverUserId = receiverProfile.user_id;
      }

      const { data, error } = await userClient.from("escrow_offers").insert({
        user_id: user.id,
        offer_address,
        offer_code,
        creator_wallet_address,
        receiver_user_id: receiverUserId,
        receiver_wallet_address: null,
        nft_addresses: nft_addresses || [],
        nft_names: nft_names || [],
        nft_images: nft_images || [],
        asking_price_ton,
        expiration_timestamp: new Date(expiration_timestamp * 1000).toISOString(),
        factory_nonce: factory_nonce ?? null,
        transaction_hash: transaction_hash || null,
        status: "initializing",
      }).select().single();

      if (error) {
        console.error("Failed to create offer:", error);
        return new Response(JSON.stringify({ error: "Failed to create offer" }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // NOTE: Telegram notification is NOT sent here. It is sent when the
      // offer transitions to "active" (after NFTs are deposited) to avoid
      // notifying the receiver about an incomplete offer.

      return new Response(JSON.stringify({ offer: data }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── LIST OFFERS ───────────────────────────────────────
    // RLS only exposes offers where user is creator or receiver.
    // Open offers (no receiver) are NOT listed here — they can only
    // be found via get_offer by offer_code.
    if (action === "list_offers") {
      const { filter } = body;

      let query = userClient.from("escrow_offers").select("*").order("created_at", { ascending: false });

      if (filter === "created") {
        query = query.eq("user_id", user.id);
      }

      const { data, error } = await query;

      if (error) {
        console.error("Failed to list offers:", error);
        return new Response(JSON.stringify({ error: "Failed to list offers" }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      return new Response(JSON.stringify({ offers: data }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── GET OFFER ─────────────────────────────────────────
    // Uses userClient for all lookups — RLS now exposes open offers
    // (receiver_user_id IS NULL) to any authenticated user, so no
    // admin bypass is needed.
    if (action === "get_offer") {
      const { offer_id, offer_code: code } = body;

      if (!offer_id && !code) {
        return new Response(JSON.stringify({ error: "offer_id or offer_code required" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Both offer_id and offer_code lookups now use userClient — RLS covers
      // open offers (receiver_user_id IS NULL) as well as creator/receiver.
      let data;
      const lookupQuery = offer_id
        ? userClient.from("escrow_offers").select("*").eq("id", offer_id).maybeSingle()
        : userClient.from("escrow_offers").select("*").eq("offer_code", code).maybeSingle();

      const res = await lookupQuery;
      if (res.error) {
        console.error("Failed to get offer:", res.error);
        return new Response(JSON.stringify({ error: "Failed to get offer" }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      data = res.data;

      // Hide initializing offers from non-creators
      if (data && data.status === "initializing" && data.user_id !== user.id) {
        return new Response(JSON.stringify({ offer: null }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      return new Response(JSON.stringify({ offer: data }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── UPDATE STATUS ─────────────────────────────────────
    if (action === "update_status") {
      const { offer_id, status, buyer_wallet_address, transaction_hash: txHash } = body;

      if (!offer_id || !status) {
        return new Response(JSON.stringify({ error: "offer_id and status required" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const validStatuses = ["initializing", "active", "completed", "rejected", "expired", "claimed", "cancelled"];
      if (!validStatuses.includes(status)) {
        return new Response(JSON.stringify({ error: "Invalid status" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Fetch the offer BEFORE updating so we can notify the creator
      const { data: existingOffer } = await adminClient
        .from("escrow_offers")
        .select("user_id, receiver_user_id, offer_code, asking_price_ton, nft_names, status")
        .eq("id", offer_id)
        .maybeSingle();

      // For rejection by receiver: verify the user is the receiver
      if (status === "rejected" && existingOffer && existingOffer.user_id !== user.id) {
        if (existingOffer.receiver_user_id !== user.id) {
          return new Response(JSON.stringify({ error: "Only the creator or receiver can reject this offer" }), {
            status: 403,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        // Receiver is rejecting — use admin client to bypass RLS
        const updateData: Record<string, unknown> = { status: "rejected" };
        const { data, error } = await adminClient
          .from("escrow_offers")
          .update(updateData)
          .eq("id", offer_id)
          .select()
          .maybeSingle();

        if (error) {
          console.error("Failed to reject offer:", error);
          return new Response(JSON.stringify({ error: "Failed to reject offer" }), {
            status: 500,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }

        // Notify the creator that the receiver rejected
        if (existingOffer) {
          const nftNames = existingOffer.nft_names as string[] | null;
          const nftCount = nftNames?.length || 0;
          const nftLabel = nftCount === 1 ? (nftNames?.[0] || "1 NFT") : `${nftCount} NFTs`;
          const message =
            `🔔 <b>Escrow Offer Update</b>\n\n` +
            `Your offer for <b>${nftLabel}</b> (${existingOffer.asking_price_ton} TON) has been Rejected ❌ by the receiver.\n\n` +
            `Tap below to view details.`;
          sendTelegramNotification(adminClient, existingOffer.user_id, message, existingOffer.offer_code);
        }

        return new Response(JSON.stringify({ offer: data }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const updateData: Record<string, unknown> = { status };
      if (buyer_wallet_address) updateData.buyer_wallet_address = buyer_wallet_address;
      if (txHash) updateData.transaction_hash = txHash;
      if (status === "completed") {
        updateData.completed_at = new Date().toISOString();
        // If this is an open offer (no receiver), set the accepting user as receiver
        if (existingOffer && !existingOffer.receiver_user_id && existingOffer.user_id !== user.id) {
          updateData.receiver_user_id = user.id;
        }
      }

      // Determine if we need adminClient:
      // - The buyer of an open offer isn't creator or receiver yet, so RLS blocks userClient
      // - The creator updating their own offer's claim status also needs admin if "claimed" isn't in original RLS
      const isCreatorOrReceiver =
        existingOffer &&
        (existingOffer.user_id === user.id || existingOffer.receiver_user_id === user.id);

      const client = isCreatorOrReceiver ? userClient : adminClient;

      // If using adminClient, verify the user has a legitimate reason (e.g. accepting an open offer)
      if (!isCreatorOrReceiver && existingOffer) {
        // Only allow completing open offers (no receiver) or status sync
        const isOpenOfferAccept = !existingOffer.receiver_user_id && status === "completed";
        // Prevent creator from accepting their own open offer
        if (isOpenOfferAccept && existingOffer.user_id === user.id) {
          return new Response(JSON.stringify({ error: "You cannot accept your own offer" }), {
            status: 400,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        if (!isOpenOfferAccept) {
          return new Response(JSON.stringify({ error: "Not authorized to update this offer" }), {
            status: 403,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      }

      const { data, error } = await client
        .from("escrow_offers")
        .update(updateData)
        .eq("id", offer_id)
        .select()
        .maybeSingle();

      if (error) {
        console.error("Failed to update offer status:", error);
        return new Response(JSON.stringify({ error: "Failed to update status" }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Notify the RECEIVER when offer becomes active (NFTs deposited)
      if (existingOffer && data && status === "active" && existingOffer.status !== "active" && existingOffer.receiver_user_id) {
        const nftNames = existingOffer.nft_names as string[] | null;
        const nftCount = nftNames?.length || 0;
        const nftLabel = nftCount === 1 ? (nftNames?.[0] || "1 NFT") : `${nftCount} NFTs`;

        // Look up creator display name
        let creatorName = "Someone";
        try {
          const { data: creatorProfile } = await adminClient
            .from("profiles")
            .select("display_name")
            .eq("user_id", existingOffer.user_id)
            .maybeSingle();
          if (creatorProfile?.display_name) creatorName = creatorProfile.display_name;
        } catch { /* ignore */ }

        const message =
          `📩 <b>New Escrow Offer</b>\n\n` +
          `<b>${creatorName}</b> sent you an offer for <b>${nftLabel}</b> at <b>${existingOffer.asking_price_ton} TON</b>.\n\n` +
          `Tap below to view and accept or reject it.`;

        sendTelegramNotification(adminClient, existingOffer.receiver_user_id, message, existingOffer.offer_code);
      }

      // Notify offer creator about status change via Telegram
      // Skip notification if status is "rejected" (already handled above) or if it's a duplicate sync
      if (existingOffer && data && existingOffer.user_id !== user.id && status !== "rejected" && existingOffer.status !== status) {
        const statusLabels: Record<string, string> = {
          active: "is now Active ✅",
          completed: "has been Accepted 🎉",
          rejected: "has been Cancelled ❌",
          expired: "has Expired ⏰",
        };
        const statusText = statusLabels[status] || `changed to ${status}`;
        const nftNames = existingOffer.nft_names as string[] | null;
        const nftCount = nftNames?.length || 0;
        const nftLabel = nftCount === 1 ? (nftNames?.[0] || "1 NFT") : `${nftCount} NFTs`;

        const message =
          `🔔 <b>Escrow Offer Update</b>\n\n` +
          `Your offer for <b>${nftLabel}</b> (${existingOffer.asking_price_ton} TON) ${statusText}.\n\n` +
          `Tap below to view details.`;

        sendTelegramNotification(adminClient, existingOffer.user_id, message, existingOffer.offer_code);
      }

      return new Response(JSON.stringify({ offer: data }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ── REPAIR OFFER ADDRESS ─────────────────────────────
    // Fixes offers where offer_address was incorrectly stored as a raw BOC hex cell
    // instead of a proper TON address. Uses admin client to bypass RLS.
    if (action === "repair_offer_address") {
      const { offer_id, new_address } = body;

      if (!offer_id || !new_address || typeof new_address !== "string") {
        return new Response(JSON.stringify({ error: "offer_id and new_address required" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Validate it's a proper TON address format (raw 0:hex or friendly EQ/kQ)
      const validAddress = /^(0:[0-9a-f]{64}|[EkU]Q[A-Za-z0-9_-]{46})$/i.test(new_address);
      if (!validAddress) {
        return new Response(JSON.stringify({ error: "Invalid TON address format" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Ensure the offer belongs to this user
      const { data: existingOffer, error: fetchErr } = await adminClient
        .from("escrow_offers")
        .select("id, user_id, offer_address")
        .eq("id", offer_id)
        .maybeSingle();

      if (fetchErr || !existingOffer) {
        return new Response(JSON.stringify({ error: "Offer not found" }), {
          status: 404,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      if (existingOffer.user_id !== user.id) {
        return new Response(JSON.stringify({ error: "Unauthorized" }), {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      // Only repair if current address is a BOC hex (malformed)
      if (!existingOffer.offer_address.startsWith("b5ee") && !existingOffer.offer_address.startsWith("B5EE")) {
        return new Response(JSON.stringify({ message: "Address is already valid", offer_address: existingOffer.offer_address }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data: updated, error: updateErr } = await adminClient
        .from("escrow_offers")
        .update({ offer_address: new_address })
        .eq("id", offer_id)
        .select()
        .single();

      if (updateErr) {
        return new Response(JSON.stringify({ error: "Failed to repair address" }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      console.log(`[escrow] Repaired offer address for ${offer_id}: BOC → ${new_address}`);
      return new Response(JSON.stringify({ offer: updated }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ error: "Unknown action" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("Escrow API error:", err);
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
