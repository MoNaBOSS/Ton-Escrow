-- Add unique constraint for wallet_id + asset_address combination (for NFTs)
CREATE UNIQUE INDEX IF NOT EXISTS cached_assets_wallet_asset_unique 
ON public.cached_assets (wallet_id, asset_address) 
WHERE asset_address IS NOT NULL;

-- Add unique constraint for wallet_id + asset_type where asset_address is null (for TON balance)
CREATE UNIQUE INDEX IF NOT EXISTS cached_assets_wallet_type_unique 
ON public.cached_assets (wallet_id, asset_type) 
WHERE asset_address IS NULL;