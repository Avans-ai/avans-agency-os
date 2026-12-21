\set ON_ERROR_STOP on
select to_regclass('public.content_workspaces') is not null as shared_content \gset
\if :shared_content
begin;
insert into public.organizations (id,name,slug) values ('a1010000-0000-0000-0000-000000000001','Test Team','test-team'), ('a1010000-0000-0000-0000-000000000002','Test Other','test-other');
insert into public.clients(id,organization_id,name,slug) values
('a1020000-0000-0000-0000-000000000001','a1010000-0000-0000-0000-000000000001','A','a'),
('a1020000-0000-0000-0000-000000000002','a1010000-0000-0000-0000-000000000001','B','b'),
('a1020000-0000-0000-0000-000000000003','a1010000-0000-0000-0000-000000000002','C','c');
insert into auth.users(id,email,raw_user_meta_data) values
('a1030000-0000-0000-0000-000000000001','workspace-admin@avans.agency','{}'),
('a1030000-0000-0000-0000-000000000002','workspace-editor@avans.agency','{}'),
('a1030000-0000-0000-0000-000000000003','workspace-client@avans.agency','{}');
insert into public.organization_members(organization_id,user_id,role) values
('a1010000-0000-0000-0000-000000000001','a1030000-0000-0000-0000-000000000001','admin'),
('a1010000-0000-0000-0000-000000000001','a1030000-0000-0000-0000-000000000002','content_manager'),
('a1010000-0000-0000-0000-000000000001','a1030000-0000-0000-0000-000000000003','cliente');
insert into public.client_assignments(organization_id,client_id,user_id,service_id,can_edit) values
('a1010000-0000-0000-0000-000000000001','a1020000-0000-0000-0000-000000000001','a1030000-0000-0000-0000-000000000002','contenidos',true),
('a1010000-0000-0000-0000-000000000001','a1020000-0000-0000-0000-000000000001','a1030000-0000-0000-0000-000000000003',null,false);
set local role service_role;
insert into public.content_workspaces(organization_id,client_id,revision,document)
select organization_id,id,1,'{"draft":true}' from public.clients where slug in ('a','b','c');
update public.content_workspaces set revision=2,document='{"draft":false}' where client_id='a1020000-0000-0000-0000-000000000001' and revision=1;
update public.content_workspaces set revision=3 where client_id='a1020000-0000-0000-0000-000000000001' and revision=1;
-- La ficha se persiste aparte de las tareas. Su contenido bruto nunca
-- se comparte con editores de contenidos sin permiso de gestión.
insert into public.client_discoveries(organization_id,client_id,payload,revision,updated_by)
select organization_id,id,'{"workspaceV1":{"knowledge:v1":{"revision":1}}}',1,'a1030000-0000-0000-0000-000000000001' from public.clients where slug in ('a','c');
insert into public.knowledge_sources(organization_id,client_id,type,title,raw_text,visibility)
select organization_id,id,'document','Datos de prueba','Texto interno ficticio','managers' from public.clients where slug in ('a','c');
reset role;
select tests.ok(not has_table_privilege('anon','public.content_workspaces','SELECT,INSERT,UPDATE,DELETE'),'sin acceso anónimo');
select tests.ok(not has_table_privilege('service_role','public.content_ai_runs','UPDATE,DELETE,TRUNCATE'),'registro de IA sin edición de servidor');
select tests.login('a1030000-0000-0000-0000-000000000001');
select tests.ok(tests.rows('select 1 from public.content_workspaces')=2,'admin aislado por organización');
select tests.ok(tests.rows('select 1 from public.client_discoveries')=1,'gestión solo accede a las fichas de su organización');
select tests.ok(tests.rows('select 1 from public.knowledge_sources')=1,'fuentes privadas aisladas por organización');
select tests.throws($$update public.client_discoveries set revision=42$$,'sin cambios directos de ficha','%permission denied%');
select tests.logout();
select tests.login('a1030000-0000-0000-0000-000000000002');
select tests.ok(tests.rows('select 1 from public.content_workspaces')=1,'editor accede solo a su cliente');
select tests.ok(tests.rows('select 1 from public.content_workspaces where revision=2 and not (document->>''draft'')::boolean')=1,'dos usuarios leen el mismo cambio y el conflicto no lo pisa');
select tests.ok(tests.rows('select 1 from public.client_discoveries')=0,'sin permisos de gestión no recibe cuestionarios');
select tests.ok(tests.rows('select 1 from public.knowledge_sources')=0,'sin permisos de gestión no recibe fuentes privadas');
select tests.throws($$update public.content_workspaces set revision=9$$,'edición directa denegada','%permission denied%');
select tests.logout();
select tests.login('a1030000-0000-0000-0000-000000000003');
select tests.ok(tests.rows('select 1 from public.content_workspaces')=0,'cliente no ve información interna');
select tests.ok(tests.rows('select 1 from public.client_discoveries')=0,'sin acceso externo a fichas');
select tests.logout();
rollback;
\endif
