-- Contenidos · registro de ejecuciones de IA (copy, mejoras, wireframes y auditorías).
-- Aditiva: crea una tabla nueva, no modifica ni borra datos existentes.
-- Escribe solo el servidor (service_role) desde /api/content-ai; los usuarios internos con acceso
-- a Contenidos del cliente la consultan. No hay UPDATE ni DELETE para usuarios: es un registro.
-- NO APLICADA en Supabase: requiere autorización (ver docs/CONTENIDOS_EVOLUCION_2026-12.md).
begin;

create table if not exists public.content_ai_runs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  client_id uuid not null,
  content_key text not null check (char_length(content_key) between 1 and 120),
  action text not null check (action in ('copy', 'improve', 'variants', 'tone', 'wireframe', 'audit')),
  provider text not null check (char_length(provider) between 1 and 40),
  model text not null check (char_length(model) between 1 and 120),
  status text not null check (status in ('ok', 'error')),
  error_code text check (error_code is null or char_length(error_code) <= 60),
  duration_ms integer not null default 0 check (duration_ms >= 0),
  input_tokens integer check (input_tokens is null or input_tokens >= 0),
  output_tokens integer check (output_tokens is null or output_tokens >= 0),
  guidelines_revision integer not null default 0 check (guidelines_revision >= 0),
  content_version text not null default '' check (char_length(content_version) <= 60),
  result jsonb,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (organization_id, client_id) references public.clients(organization_id, id) on delete cascade
);

create index if not exists content_ai_runs_client_time_idx on public.content_ai_runs (organization_id, client_id, created_at desc);
create index if not exists content_ai_runs_content_idx on public.content_ai_runs (client_id, content_key, created_at desc);

alter table public.content_ai_runs enable row level security;
revoke all on public.content_ai_runs from public, anon, authenticated;
grant select on public.content_ai_runs to authenticated;
grant select, insert on public.content_ai_runs to service_role;

drop policy if exists content_ai_runs_read on public.content_ai_runs;
create policy content_ai_runs_read on public.content_ai_runs
  for select to authenticated
  using (private.is_internal(organization_id) and private.can_read_service(client_id, 'contenidos'));

commit;
