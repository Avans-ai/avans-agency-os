-- Older Data API defaults grant table writes to authenticated at creation time.
-- File mutations go through the server. Keep direct client access read-only.
revoke all privileges on table public.client_files from public, anon, authenticated;
grant select on table public.client_files to authenticated;
