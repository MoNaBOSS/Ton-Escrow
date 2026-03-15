-- Fix 1: Add restrictive DELETE policy on user_security_settings
CREATE POLICY "Deny all deletes from security settings"
ON public.user_security_settings
FOR DELETE
USING (false);

-- Fix 2: Add restrictive UPDATE policy on wallet_balance_history
CREATE POLICY "Deny all updates to balance history"
ON public.wallet_balance_history
FOR UPDATE
USING (false);

-- Fix 3: Restore open offers RLS policy (using receiver_user_id column)
CREATE POLICY "Users can view open offers"
ON public.escrow_offers
FOR SELECT
USING (receiver_user_id IS NULL AND auth.uid() IS NOT NULL);