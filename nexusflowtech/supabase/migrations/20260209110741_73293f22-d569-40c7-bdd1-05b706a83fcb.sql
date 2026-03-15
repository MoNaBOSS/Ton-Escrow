-- Add UNIQUE constraint on transaction_id to prevent duplicate payment records
ALTER TABLE public.subscription_payments 
ADD CONSTRAINT unique_transaction_id UNIQUE (transaction_id);