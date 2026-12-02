-- A legacy viewer membership is read-only even if an assignment was mistakenly
-- saved with can_edit=true. These policies also apply to the public Data API.
create policy tasks_viewer_readonly_insert on public.tasks as restrictive
  for insert to authenticated with check (
    not private.member_has_role(organization_id, array['viewer']::public.member_role[])
  );
create policy tasks_viewer_readonly_update on public.tasks as restrictive
  for update to authenticated using (
    not private.member_has_role(organization_id, array['viewer']::public.member_role[])
  ) with check (
    not private.member_has_role(organization_id, array['viewer']::public.member_role[])
  );

-- The pilot's request key is its immutable identity. Service availability and
-- assignment eligibility are checked in the write transaction, including when
-- the Data API is called directly. Other modules keep their own task workflows.
create function private.guard_pilot_task()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  validate_assignee boolean := true;
begin
  if tg_op = 'UPDATE' then
    if old.external_key is distinct from new.external_key and
      (left(old.external_key, 11) = 'pilot-task:' or left(new.external_key, 11) = 'pilot-task:') then
      raise exception 'AVANS_PILOT_KEY_IMMUTABLE' using errcode = '42501';
    end if;
  end if;
  if left(coalesce(new.external_key, ''), 11) <> 'pilot-task:' then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    validate_assignee := old.assigned_to is distinct from new.assigned_to or old.service_id is distinct from new.service_id;
    if old.organization_id is distinct from new.organization_id or old.client_id is distinct from new.client_id then
      raise exception 'AVANS_PILOT_SCOPE_IMMUTABLE' using errcode = '42501';
    end if;
  elsif auth.uid() is not null then
    if split_part(new.external_key, ':', 2) is distinct from new.client_id::text
      or split_part(new.external_key, ':', 3) is distinct from auth.uid()::text then
      raise exception 'AVANS_PILOT_KEY_SCOPE' using errcode = '42501';
    end if;
  end if;

  perform 1 from public.client_services s
    where s.organization_id = new.organization_id and s.client_id = new.client_id
      and s.service_id = new.service_id and s.active
    for share;
  if not found then
    raise exception 'AVANS_PILOT_INACTIVE_SERVICE' using errcode = '42501';
  end if;

  if new.assigned_to is not null and validate_assignee then
    perform 1 from public.client_assignments a
      join public.organization_members m on m.organization_id = a.organization_id and m.user_id = a.user_id
      where a.organization_id = new.organization_id and a.client_id = new.client_id and a.user_id = new.assigned_to
        and a.active and a.can_edit and (a.service_id is null or a.service_id = new.service_id)
        and m.role not in ('cliente', 'viewer')
      for share of a, m;
    if not found then
      raise exception 'AVANS_PILOT_INVALID_ASSIGNEE' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.guard_pilot_task() from public, anon, authenticated;
create trigger guard_pilot_task_write
  before insert or update of external_key, organization_id, client_id, service_id, assigned_to, status
  on public.tasks for each row execute function private.guard_pilot_task();
