-- Remove the overly permissive policy that exposes all open offers
DROP POLICY "Users can view open offers" ON public.escrow_offers;