-- Drop the partial unique index that PostgREST can't use for ON CONFLICT
DROP INDEX IF EXISTS cached_assets_wallet_asset_unique;

-- Create a non-partial unique constraint that PostgREST CAN use for ON CONFLICT
ALTER TABLE public.cached_assets ADD CONSTRAINT cached_assets_wallet_asset_unique UNIQUE (wallet_id, asset_address);