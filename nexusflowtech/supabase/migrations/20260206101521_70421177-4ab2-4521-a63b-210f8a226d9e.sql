-- Add display_order column to wallets table for drag-and-drop ordering
ALTER TABLE public.wallets 
ADD COLUMN display_order integer NOT NULL DEFAULT 0;

-- Create index for faster ordering queries
CREATE INDEX idx_wallets_user_display_order ON public.wallets (user_id, display_order);