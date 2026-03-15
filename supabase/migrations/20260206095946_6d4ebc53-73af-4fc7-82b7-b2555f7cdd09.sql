-- Add connection_type column to wallets table
ALTER TABLE public.wallets 
ADD COLUMN connection_type TEXT NOT NULL DEFAULT 'tracked' 
CHECK (connection_type IN ('linked', 'tracked'));

-- Update existing wallets to be 'tracked' (default behavior)
-- New wallets connected via TON Connect will be set to 'linked'