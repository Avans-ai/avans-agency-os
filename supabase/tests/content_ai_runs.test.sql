-- RLS del registro de IA de Contenidos. Se omite en la fase de la base anterior,
-- antes de que exista la migración de content_ai_runs.
\set ON_ERROR_STOP on
select to_regclass('public.content_ai_runs') is not null as has_content_ai_runs \gset
\if :has_content_ai_runs
begin;

insert into public.organizations (id, name, slug)
values ('e0000000-0000-0000-0000-00000000000e', 'Content AI Org', 'content-ai-test')
on conflict (slug) do nothing;

insert into public.clients (id, organization_id, name, slug) values
  ('e1000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-00000000000e', 'Cliente con Contenidos', 'cai-asignado'),
  ('e1000000-0000-0000-0000-000000000002', 'e0000000-0000-0000-0000-00000000000e', 'Otro cliente', 'cai-otro');

insert into auth.users (id, email, raw_user_meta_data) values
  ('e2000000-0000-0000-0000-000000000001', 'cai-admin@avans.agency', '{}'),
  ('e2000000-0000-0000-0000-000000000002', 'cai-content@avans.agency', '{}'),
  ('e2000000-0000-0000-0000-000000000003', 'cai-paid@avans.agency', '{}'),
  ('e2000000-0000-0000-0000-000000000004', 'cai-cliente@avans.agency', '{}');

insert into public.organization_members (organization_id, user_id, role) values
  ('e0000000-0000-0000-0000-00000000000e', 'e2000000-0000-0000-0000-000000000001', 'admin'),
  ('e0000000-0000-0000-0000-00000000000e', 'e2000000-0000-0000-0000-000000000002', 'content_manager'),
  ('e0000000-0000-0000-0000-00000000000e', 'e2000000-0000-0000-0000-000000000003', 'trafficker'),
  ('e0000000-0000-0000-0000-00000000000e', 'e2000000-0000-0000-0000-000000000004', 'cliente');

insert into public.client_assignments (organization_id, client_id, user_id, service_id, can_manage, can_edit) values
  ('e0000000-0000-0000-0000-00000000000e', 'e1000000-0000-0000-0000-000000000001', 'e2000000-0000-0000-0000-000000000002', 'contenidos', false, true),
  ('e0000000-0000-0000-0000-00000000000e', 'e1000000-0000-0000-0000-000000000001', 'e2000000-0000-0000-0000-000000000003', 'publicidad-digital', false, true),
  ('e0000000-0000-0000-0000-00000000000e', 'e1000000-0000-0000-0000-000000000001', 'e2000000-0000-0000-0000-000000000004', null, false, false);

-- El servidor (service_role) registra las ejecuciones.
set local role service_role;
insert into public.content_ai_runs (id, organization_id, client_id, content_key, action, provider, model, status, duration_ms, input_tokens, output_tokens, guidelines_revision, content_version) values
  ('e3000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-00000000000e', 'e1000000-0000-0000-0000-000000000001', 'PZA-1', 'audit', 'anthropic', 'modelo', 'ok', 1200, 900, 300, 3, 'Propuesta v1'),
  ('e3000000-0000-0000-0000-000000000002', 'e0000000-0000-0000-0000-00000000000e', 'e1000000-0000-0000-0000-000000000002', 'PZA-9', 'copy', 'openai', 'modelo', 'error', 400, null, null, 0, 'Propuesta v1');
reset role;

select tests.throws(
  $$insert into public.content_ai_runs (organization_id, client_id, content_key, action, provider, model, status) values ('e0000000-0000-0000-0000-00000000000e', 'e1000000-0000-0000-0000-000000000001', 'PZA-1', 'publicar', 'x', 'y', 'ok')$$,
  'la acción debe ser una de las acciones de IA de Contenidos',
  '%content_ai_runs_action_check%'
);
select tests.throws(
  $$insert into public.content_ai_runs (organization_id, client_id, content_key, action, provider, model, status) values ('e0000000-0000-0000-0000-00000000000e', 'f1000000-0000-0000-0000-000000000009', 'PZA-1', 'copy', 'x', 'y', 'ok')$$,
  'una ejecución no puede apuntar a un cliente de otra organización',
  '%foreign key%'
);

select tests.login('e2000000-0000-0000-0000-000000000001');
select tests.ok(tests.rows('select 1 from public.content_ai_runs') = 2, 'admin ve el registro de IA de todos los clientes de su organización');
select tests.logout();

select tests.login('e2000000-0000-0000-0000-000000000002');
select tests.ok(tests.rows('select 1 from public.content_ai_runs') = 1, 'Content Manager asignado ve solo el registro de su cliente');
select tests.throws(
  $$insert into public.content_ai_runs (organization_id, client_id, content_key, action, provider, model, status) values ('e0000000-0000-0000-0000-00000000000e', 'e1000000-0000-0000-0000-000000000001', 'PZA-2', 'copy', 'x', 'y', 'ok')$$,
  'un usuario no puede escribir el registro: solo el servidor',
  '%permission denied%'
);
select tests.throws(
  $$update public.content_ai_runs set status = 'ok' where id = 'e3000000-0000-0000-0000-000000000001'$$,
  'un usuario no puede modificar una ejecución registrada',
  '%permission denied%'
);
select tests.throws(
  $$delete from public.content_ai_runs where id = 'e3000000-0000-0000-0000-000000000001'$$,
  'un usuario no puede borrar una ejecución registrada',
  '%permission denied%'
);
select tests.logout();

select tests.login('e2000000-0000-0000-0000-000000000003');
select tests.ok(tests.rows('select 1 from public.content_ai_runs') = 0, 'un usuario asignado a otro servicio no ve el registro de Contenidos');
select tests.logout();

select tests.login('e2000000-0000-0000-0000-000000000004');
select tests.ok(tests.rows('select 1 from public.content_ai_runs') = 0, 'el cliente no ve el registro interno de IA');
select tests.logout();

rollback;
\else
\echo 'skip - content_ai_runs aún no fue creada en esta fase de migraciones'
\endif
