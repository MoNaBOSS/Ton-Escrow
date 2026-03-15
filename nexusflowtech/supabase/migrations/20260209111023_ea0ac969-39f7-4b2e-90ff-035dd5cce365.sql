-- Deny all user-level inserts to referral_rewards (only service_role via edge functions can insert)
CREATE POLICY "Deny direct insert on referral rewards"
ON public.referral_rewards
FOR INSERT
WITH CHECK (false);