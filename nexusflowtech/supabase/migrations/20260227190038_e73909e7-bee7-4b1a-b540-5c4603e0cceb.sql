
-- Clean up foreign key references first
DELETE FROM goodies_action_queue WHERE telegram_account_id IN (SELECT id FROM telegram_accounts);
DELETE FROM goodies_oauth_states WHERE telegram_account_id IN (SELECT id FROM telegram_accounts);
DELETE FROM wallet_balance_history WHERE telegram_account_id IN (SELECT id FROM telegram_accounts);
DELETE FROM transaction_history WHERE telegram_account_id IN (SELECT id FROM telegram_accounts);

-- Now unlink all existing telegram accounts
DELETE FROM telegram_accounts;

-- Create onboarding_tasks table
CREATE TABLE public.onboarding_tasks (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  task_type TEXT NOT NULL,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reward_granted NUMERIC NOT NULL DEFAULT 0.2,
  CONSTRAINT onboarding_tasks_user_task_unique UNIQUE (user_id, task_type)
);

ALTER TABLE public.onboarding_tasks ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own onboarding tasks"
ON public.onboarding_tasks FOR SELECT
USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own onboarding tasks"
ON public.onboarding_tasks FOR INSERT
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Deny updates to onboarding tasks"
ON public.onboarding_tasks FOR UPDATE
USING (false);

CREATE POLICY "Deny deletes from onboarding tasks"
ON public.onboarding_tasks FOR DELETE
USING (false);
