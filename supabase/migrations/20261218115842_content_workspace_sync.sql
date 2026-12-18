-- One versioned document per client. Changes are validated by the server.
create table public.content_workspaces (
  client_id uuid primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  revision integer not null check(revision > 0),
  document jsonb not null check(jsonb_typeof(document)='object' and octet_length(document::text) <= 3500000),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  foreign key (organization_id,client_id) references public.clients(organization_id,id) on delete cascade
);
create index content_workspaces_org_idx on public.content_workspaces(organization_id, client_id);
create index content_workspaces_editor_idx on public.content_workspaces(updated_by);
alter table public.content_workspaces enable row level security;
revoke all on public.content_workspaces from public,anon,authenticated,service_role;
grant select on public.content_workspaces to authenticated;
grant select,insert,update on public.content_workspaces to service_role;
create policy content_workspace_internal on public.content_workspaces for select to authenticated
using (private.is_internal(organization_id) and private.can_read_service(client_id,'contenidos'));
create trigger set_content_workspaces_updated_at before update on public.content_workspaces
for each row execute function public.set_updated_at();
