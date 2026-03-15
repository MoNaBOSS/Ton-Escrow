
-- Add subscription_cancelled flag to profiles
ALTER TABLE public.profiles
ADD COLUMN subscription_cancelled boolean NOT NULL DEFAULT false;
