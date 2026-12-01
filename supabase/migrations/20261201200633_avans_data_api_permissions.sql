-- The Data API now requires explicit table grants. Row policies still control
-- which organizations and clients each authenticated user may access.
begin;

grant select on public.organizations, public.organization_members, public.profiles to authenticated;
grant update (full_name, avatar_url) on public.profiles to authenticated;
grant select, insert, update, delete on
  public.leads, public.lead_messages, public.discoveries, public.proposals,
  public.onboarding_checklists, public.onboarding_items, public.brand_profiles,
  public.content_items, public.report_metrics, public.approvals, public.agents
  to authenticated;

-- Server operations on the original schema previously inherited default grants.
-- These are restricted to server credentials. Audit and history grants stay separate.
grant select, insert, update, delete on
  public.organizations, public.organization_members, public.profiles, public.clients,
  public.projects, public.tasks, public.documents, public.reports,
  public.leads, public.lead_messages, public.discoveries, public.proposals,
  public.onboarding_checklists, public.onboarding_items, public.brand_profiles,
  public.content_items, public.report_metrics, public.approvals, public.agents
  to service_role;

create or replace function private.can_view_financials(target_organization_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.member_has_role(target_organization_id, array['socio']::public.member_role[]);
$$;

-- A permissive FOR ALL policy also contributes to SELECT. Match both policies.
alter policy client_financials_manage on public.client_financials
  using (private.can_view_financials(organization_id))
  with check (private.can_view_financials(organization_id));

-- Applies equally to historical and new before/after snapshots. All other events
-- retain their existing organization and client-level visibility.
create policy partner_financial_audit on public.audit_events
  as restrictive for select to authenticated
  using (table_name <> 'client_financials' or private.can_view_financials(organization_id));

commit;
