
-- Add explicit deny policies for UPDATE and DELETE on collection_floor_prices
CREATE POLICY "Deny all updates to floor prices"
ON public.collection_floor_prices
FOR UPDATE
USING (false);

CREATE POLICY "Deny all deletes from floor prices"
ON public.collection_floor_prices
FOR DELETE
USING (false);
