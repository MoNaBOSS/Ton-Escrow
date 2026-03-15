-- Add is_favourite column to wallets table for tracked wallet favouriting
ALTER TABLE public.wallets 
ADD COLUMN is_favourite BOOLEAN NOT NULL DEFAULT false;