
-- Create action queue table for Goodies account operations
CREATE TABLE public.goodies_action_queue (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL,
  telegram_account_id UUID NOT NULL REFERENCES public.telegram_accounts(id) ON DELETE CASCADE,
  action_type TEXT NOT NULL, -- 'mint' | 'withdraw_nft' | 'withdraw_external_nft' | 'withdraw_ton' | 'sync_nfts'
  action_params JSONB NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending', -- 'pending' | 'in_progress' | 'completed' | 'failed' | 'cancelled'
  result JSONB,
  error_message TEXT,
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  started_at TIMESTAMP WITH TIME ZONE,
  completed_at TIMESTAMP WITH TIME ZONE,
  estimated_duration_seconds INTEGER DEFAULT 30
);

-- Enable RLS
ALTER TABLE public.goodies_action_queue ENABLE ROW LEVEL SECURITY;

-- RLS policies
CREATE POLICY "Users can view their own queue items"
  ON public.goodies_action_queue FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own queue items"
  ON public.goodies_action_queue FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own queue items"
  ON public.goodies_action_queue FOR UPDATE
  USING (auth.uid() = user_id);

CREATE POLICY "Users can delete their own queue items"
  ON public.goodies_action_queue FOR DELETE
  USING (auth.uid() = user_id);

-- Index for efficient queue processing
CREATE INDEX idx_goodies_queue_account_status ON public.goodies_action_queue(telegram_account_id, status);
CREATE INDEX idx_goodies_queue_user ON public.goodies_action_queue(user_id);
