
-- Create global_floor_prices table for shared floor price caching
CREATE TABLE public.global_floor_prices (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  collection_address TEXT NOT NULL UNIQUE,
  collection_name TEXT,
  floor_price_ton NUMERIC NOT NULL DEFAULT 0,
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.global_floor_prices ENABLE ROW LEVEL SECURITY;

-- All authenticated users can read (public price data)
CREATE POLICY "Authenticated users can read global floor prices"
ON public.global_floor_prices
FOR SELECT
USING (auth.uid() IS NOT NULL);

-- Deny direct insert (service role only)
CREATE POLICY "Deny direct insert on global floor prices"
ON public.global_floor_prices
FOR INSERT
WITH CHECK (false);

-- Deny direct update (service role only)
CREATE POLICY "Deny direct update on global floor prices"
ON public.global_floor_prices
FOR UPDATE
USING (false);

-- Deny direct delete
CREATE POLICY "Deny direct delete on global floor prices"
ON public.global_floor_prices
FOR DELETE
USING (false);

-- Index for fast lookups by collection_address (already unique, but explicit)
CREATE INDEX idx_global_floor_prices_updated_at ON public.global_floor_prices (updated_at);
