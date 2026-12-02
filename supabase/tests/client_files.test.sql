-- RLS de la biblioteca compartida de archivos. Se omite en la primera fase
-- del quality gate, antes de que exista la migración de client_files.
\set ON_ERROR_STOP on
select to_regclass('public.client_files') is not null as has_client_files \gset
\if :has_client_files
begin;

insert into public.organizations (id, name, slug)
values ('d0000000-0000-0000-0000-00000000000d', 'Files Test Org', 'files-test')
on conflict (slug) do nothing;

insert into public.clients (id, organization_id, name, slug) values
  ('d1000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-00000000000d', 'Cliente asignado', 'files-asignado'),
  ('d1000000-0000-0000-0000-000000000002', 'd0000000-0000-0000-0000-00000000000d', 'Cliente no asignado', 'files-otro');

insert into auth.users (id, email, raw_user_meta_data) values
  ('d2000000-0000-0000-0000-000000000001', 'files-admin@avans.agency', '{}'),
  ('d2000000-0000-0000-0000-000000000002', 'files-pm@avans.agency', '{}'),
  ('d2000000-0000-0000-0000-000000000003', 'files-designer@avans.agency', '{}'),
  ('d2000000-0000-0000-0000-000000000004', 'files-viewer@avans.agency', '{}');

insert into public.organization_members (organization_id, user_id, role) values
  ('d0000000-0000-0000-0000-00000000000d', 'd2000000-0000-0000-0000-000000000001', 'admin'),
  ('d0000000-0000-0000-0000-00000000000d', 'd2000000-0000-0000-0000-000000000002', 'project_manager'),
  ('d0000000-0000-0000-0000-00000000000d', 'd2000000-0000-0000-0000-000000000003', 'designer'),
  ('d0000000-0000-0000-0000-00000000000d', 'd2000000-0000-0000-0000-000000000004', 'viewer');

insert into public.client_assignments (organization_id, client_id, user_id, service_id, can_manage, can_edit) values
  ('d0000000-0000-0000-0000-00000000000d', 'd1000000-0000-0000-0000-000000000001', 'd2000000-0000-0000-0000-000000000002', null, true, true),
  ('d0000000-0000-0000-0000-00000000000d', 'd1000000-0000-0000-0000-000000000001', 'd2000000-0000-0000-0000-000000000003', 'contenidos', false, true);

insert into public.client_files (id, organization_id, client_id, storage_path, title, file_name, mime_type, size_bytes, category, folder, uploaded_by) values
  ('d3000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-00000000000d', 'd1000000-0000-0000-0000-000000000001', 'd0000000-0000-0000-0000-00000000000d/d1000000-0000-0000-0000-000000000001/d3000000-0000-0000-0000-000000000001', 'Archivo asignado', 'asignado.pdf', 'application/pdf', 100, 'Documentos institucionales', 'Marca', 'd2000000-0000-0000-0000-000000000001'),
  ('d3000000-0000-0000-0000-000000000002', 'd0000000-0000-0000-0000-00000000000d', 'd1000000-0000-0000-0000-000000000002', 'd0000000-0000-0000-0000-00000000000d/d1000000-0000-0000-0000-000000000002/d3000000-0000-0000-0000-000000000002', 'Archivo no asignado', 'no-asignado.pdf', 'application/pdf', 100, 'Documentos institucionales', '', 'd2000000-0000-0000-0000-000000000001');

select tests.login('d2000000-0000-0000-0000-000000000001');
select tests.ok(tests.rows('select 1 from public.client_files') = 2, 'admin ve los archivos de todos los clientes de su organización');
select tests.logout();

select tests.login('d2000000-0000-0000-0000-000000000002');
select tests.ok(tests.rows('select 1 from public.client_files') = 1, 'PM asignado solo ve los archivos de su cliente');
select tests.throws(
  $$insert into public.client_files (organization_id, client_id, storage_path, title, file_name, mime_type, size_bytes) values ('d0000000-0000-0000-0000-00000000000d', 'd1000000-0000-0000-0000-000000000001', 'forbidden', 'No autorizado', 'no.pdf', 'application/pdf', 100)$$,
  'la API directa no permite insertar archivos aunque el PM administre el cliente',
  '%permission denied%'
);
select tests.logout();

select tests.login('d2000000-0000-0000-0000-000000000003');
select tests.ok(tests.rows('select 1 from public.client_files') = 1, 'usuario operativo asignado puede consultar archivos de su cliente');
select tests.throws(
  $$delete from public.client_files where id = 'd3000000-0000-0000-0000-000000000001'$$,
  'usuario operativo no puede borrar archivos compartidos',
  '%permission denied%'
);
select tests.logout();

select tests.login('d2000000-0000-0000-0000-000000000004');
select tests.ok(tests.rows('select 1 from public.client_files') = 0, 'usuario sin asignación no ve archivos de otros clientes');
select tests.logout();

select tests.ok((select public = false and file_size_limit = 20971520 from storage.buckets where id = 'avans-client-files'), 'el bucket de archivos queda privado y limitado a 20 MB');

rollback;
\else
\echo 'skip - client_files aún no fue creada en esta fase de migraciones'
\endif
