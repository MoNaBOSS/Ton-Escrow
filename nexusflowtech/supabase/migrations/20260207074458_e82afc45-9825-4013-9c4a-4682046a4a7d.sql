-- Table to store historical NFT collection floor prices for analytics
CREATE TABLE public.collection_floor_prices (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  collection_address TEXT NOT NULL,
  collection_name TEXT,
  floor_price_ton NUMERIC NOT NULL DEFAULT 0,
  recorded_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.collection_floor_prices ENABLE ROW LEVEL SECURITY;

-- Users can view their own floor price history
CREATE POLICY "Users can view their own floor prices"
ON public.collection_floor_prices
FOR SELECT
USING (auth.uid() = user_id);

-- Users can insert their own floor price records
CREATE POLICY "Users can insert their own floor prices"
ON public.collection_floor_prices
FOR INSERT
WITH CHECK (auth.uid() = user_id);

-- Index for efficient querying by user and collection
CREATE INDEX idx_floor_prices_user_collection ON public.collection_floor_prices (user_id, collection_address, recorded_at DESC);

-- Also update cached_assets to store collection_address in metadata
-- We need to ensure the asset_metadata can hold collectionAddress