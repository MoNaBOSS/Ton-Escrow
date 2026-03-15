
-- Escrow offers tracking table for backend indexing
CREATE TABLE public.escrow_offers (
    id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID NOT NULL,
    offer_address TEXT NOT NULL,
    offer_code TEXT NOT NULL,
    creator_wallet_address TEXT NOT NULL,
    receiver_wallet_address TEXT,
    nft_addresses TEXT[] NOT NULL DEFAULT '{}',
    nft_names TEXT[] DEFAULT '{}',
    nft_images TEXT[] DEFAULT '{}',
    asking_price_ton NUMERIC NOT NULL,
    expiration_timestamp TIMESTAMPTZ NOT NULL,
    status TEXT NOT NULL DEFAULT 'initializing',
    buyer_wallet_address TEXT,
    fee_ton NUMERIC DEFAULT 0,
    factory_nonce BIGINT,
    transaction_hash TEXT,
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    metadata JSONB
);

-- Indexes
CREATE INDEX idx_escrow_offers_user_id ON public.escrow_offers(user_id);
CREATE INDEX idx_escrow_offers_status ON public.escrow_offers(status);
CREATE INDEX idx_escrow_offers_offer_code ON public.escrow_offers(offer_code);
CREATE INDEX idx_escrow_offers_offer_address ON public.escrow_offers(offer_address);
CREATE INDEX idx_escrow_offers_receiver ON public.escrow_offers(receiver_wallet_address);

-- Enable RLS
ALTER TABLE public.escrow_offers ENABLE ROW LEVEL SECURITY;

-- Users can view offers they created or are the receiver of
CREATE POLICY "Users can view their offers"
ON public.escrow_offers FOR SELECT
USING (auth.uid() = user_id);

-- Users can view offers sent to their wallet addresses
CREATE POLICY "Users can view received offers"
ON public.escrow_offers FOR SELECT
USING (
    receiver_wallet_address IN (
        SELECT wallet_address FROM wallets WHERE wallets.user_id = auth.uid()
    )
);

-- Open offers (no receiver) are viewable by anyone authenticated
CREATE POLICY "Users can view open offers"
ON public.escrow_offers FOR SELECT
USING (receiver_wallet_address IS NULL AND auth.uid() IS NOT NULL);

-- Users can insert their own offers
CREATE POLICY "Users can create their own offers"
ON public.escrow_offers FOR INSERT
WITH CHECK (auth.uid() = user_id);

-- Users can update their own offers (status changes)
CREATE POLICY "Users can update their own offers"
ON public.escrow_offers FOR UPDATE
USING (auth.uid() = user_id);

-- No direct deletes
CREATE POLICY "Deny all deletes from escrow offers"
ON public.escrow_offers FOR DELETE
USING (false);

-- Updated_at trigger
CREATE TRIGGER update_escrow_offers_updated_at
BEFORE UPDATE ON public.escrow_offers
FOR EACH ROW
EXECUTE FUNCTION public.update_updated_at_column();
