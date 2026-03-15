CREATE POLICY "Deny all updates to referral rewards"
ON public.referral_rewards
AS RESTRICTIVE
FOR UPDATE
USING (false);

CREATE POLICY "Deny all deletes from referral rewards"
ON public.referral_rewards
AS RESTRICTIVE
FOR DELETE
USING (false);