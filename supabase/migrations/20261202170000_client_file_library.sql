-- Shared client file library. Objects are private and are only accessed by
-- the authenticated application API; the service-role key never reaches clients.
begin;

create table if not exists public.client_files (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  client_id uuid not null,
  storage_path text not null unique,
  title text not null,
  file_name text not null,
  mime_type text not null,
  size_bytes bigint not null check (size_bytes between 1 and 20971520),
  category text not null default 'Otros',
  folder text not null default '',
  description text not null default '',
  uploaded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organization_id, client_id)
    references public.clients(organization_id, id) on delete cascade
);

create index if not exists client_files_client_created_idx
  on public.client_files (organization_id, client_id, created_at desc);
create index if not exists client_files_client_folder_idx
  on public.client_files (organization_id, client_id, folder);

drop trigger if exists set_client_files_updated_at on public.client_files;
create trigger set_client_files_updated_at
  before update on public.client_files
  for each row execute function public.set_updated_at();

alter table public.client_files enable row level security;
revoke all on public.client_files from anon;
grant select on public.client_files to authenticated;
grant all on public.client_files to service_role;

drop policy if exists client_files_read on public.client_files;
create policy client_files_read on public.client_files
  for select to authenticated
  using (
    private.is_org_member(organization_id)
    and (
      private.member_has_role(organization_id, array[
        'admin'::public.member_role,
        'socio'::public.member_role,
        'gerencia'::public.member_role
      ])
      or private.is_client_assigned(client_id)
    )
  );

drop policy if exists client_files_manage on public.client_files;
create policy client_files_manage on public.client_files
  for all to authenticated
  using (
    private.is_org_member(organization_id)
    and (
      private.member_has_role(organization_id, array[
        'admin'::public.member_role,
        'socio'::public.member_role,
        'gerencia'::public.member_role
      ])
      or private.can_manage_client(client_id)
    )
  )
  with check (
    private.is_org_member(organization_id)
    and (
      private.member_has_role(organization_id, array[
        'admin'::public.member_role,
        'socio'::public.member_role,
        'gerencia'::public.member_role
      ])
      or private.can_manage_client(client_id)
    )
  );

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'avans-client-files',
  'avans-client-files',
  false,
  20971520,
  array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/csv',
    'text/plain',
    'text/markdown',
    'image/png',
    'image/jpeg',
    'image/webp',
    'video/mp4',
    'video/quicktime',
    'audio/mpeg',
    'audio/wav'
  ]
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

commit;
