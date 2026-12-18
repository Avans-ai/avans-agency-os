-- Some existing projects grant ALL to service_role at table creation.
-- The audit log is append-only for the app, including its server client.
revoke all privileges on public.content_ai_runs from service_role;
grant select, insert on public.content_ai_runs to service_role;
