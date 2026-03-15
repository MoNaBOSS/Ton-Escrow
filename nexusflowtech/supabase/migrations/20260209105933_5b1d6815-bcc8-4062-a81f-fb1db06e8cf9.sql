
-- Deny all user-level updates to telegram_link_requests (only service_role via edge functions can update)
CREATE POLICY "Deny all updates to link requests"
ON public.telegram_link_requests
FOR UPDATE
USING (false);

-- Deny all user-level deletes from telegram_link_requests
CREATE POLICY "Deny all deletes from link requests"
ON public.telegram_link_requests
FOR DELETE
USING (false);
