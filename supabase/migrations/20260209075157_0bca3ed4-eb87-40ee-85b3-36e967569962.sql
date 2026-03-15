-- Fix: Add explicit UPDATE and DELETE deny policies to transaction_history
-- Enforces immutability of audit records at the database level

CREATE POLICY "Deny all updates to transaction history"
  ON public.transaction_history FOR UPDATE
  USING (false);

CREATE POLICY "Deny all deletes from transaction history"
  ON public.transaction_history FOR DELETE
  USING (false);