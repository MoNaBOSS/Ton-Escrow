CREATE POLICY "Deny all updates to subscription payments"
ON public.subscription_payments
FOR UPDATE
USING (false);

CREATE POLICY "Deny all deletes from subscription payments"
ON public.subscription_payments
FOR DELETE
USING (false);