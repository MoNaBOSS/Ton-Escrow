CREATE POLICY "Deny all deletes from profiles"
ON public.profiles
FOR DELETE
USING (false);