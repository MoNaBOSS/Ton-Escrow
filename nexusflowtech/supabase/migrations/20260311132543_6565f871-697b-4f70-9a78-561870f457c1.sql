
-- Create global floor price history table for daily snapshots
CREATE TABLE public.global_floor_price_history (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  collection_address text NOT NULL,
  collection_name text,
  floor_price_ton numeric NOT NULL DEFAULT 0,
  recorded_date date NOT NULL DEFAULT CURRENT_DATE,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  UNIQUE (collection_address, recorded_date)
);

-- Enable RLS
ALTER TABLE public.global_floor_price_history ENABLE ROW LEVEL SECURITY;

-- All authenticated users can read (it's global data, not user-specific)
CREATE POLICY "Authenticated users can read global floor price history"
  ON public.global_floor_price_history
  FOR SELECT
  TO authenticated
  USING (auth.uid() IS NOT NULL);

-- Only service role can write (via edge functions)
CREATE POLICY "Deny direct insert on global floor price history"
  ON public.global_floor_price_history
  FOR INSERT
  WITH CHECK (false);

CREATE POLICY "Deny direct update on global floor price history"
  ON public.global_floor_price_history
  FOR UPDATE
  USING (false);

CREATE POLICY "Deny direct delete on global floor price history"
  ON public.global_floor_price_history
  FOR DELETE
  USING (false);

-- Index for efficient date-range queries
CREATE INDEX idx_global_floor_price_history_address_date 
  ON public.global_floor_price_history (collection_address, recorded_date DESC);

-- Seed historical data from existing collection_floor_prices (deduplicated: one record per collection per day, latest price wins)
INSERT INTO public.global_floor_price_history (collection_address, collection_name, floor_price_ton, recorded_date, created_at)
SELECT DISTINCT ON (collection_address, recorded_at::date)
  collection_address,
  collection_name,
  floor_price_ton,
  recorded_at::date as recorded_date,
  recorded_at as created_at
FROM public.collection_floor_prices
WHERE floor_price_ton > 0
ORDER BY collection_address, recorded_at::date, recorded_at DESC
ON CONFLICT (collection_address, recorded_date) DO NOTHING;
