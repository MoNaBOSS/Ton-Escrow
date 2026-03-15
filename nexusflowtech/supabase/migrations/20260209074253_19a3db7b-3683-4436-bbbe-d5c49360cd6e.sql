-- Fix 1: Add defense-in-depth INSERT policy on referrals table
-- Prevents fraud even if edge function is bypassed
CREATE POLICY "Users can only be referred once"
  ON public.referrals FOR INSERT
  WITH CHECK (
    auth.uid() = referred_user_id 
    AND referred_user_id != referrer_user_id
    AND NOT EXISTS (
      SELECT 1 FROM public.referrals r WHERE r.referred_user_id = auth.uid()
    )
  );

-- Fix 2: Add explicit UPDATE deny policy on referrals to prevent tampering
CREATE POLICY "Referrals cannot be updated by users"
  ON public.referrals FOR UPDATE
  USING (false);

-- Fix 3: Add explicit DELETE deny policy on referrals  
CREATE POLICY "Referrals cannot be deleted by users"
  ON public.referrals FOR DELETE
  USING (false);