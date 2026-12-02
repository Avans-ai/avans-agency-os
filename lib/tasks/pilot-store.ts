import "server-only";

import { canEditService, canReadClient, canReadService, type AuthContext } from "../auth/authorize";
import { createSupabaseServerClient } from "../supabase/server";
import { createTaskInput, isUuid, TaskApiError, updateTaskInput } from "./pilot-input";
import type { PilotTask, PilotTaskStatus, PilotTaskWorkspace } from "./pilot-types";

const TASK_COLUMNS = "id,title,status,service_id,assigned_to,due_at,revision,chain_id,external_key";
type Db = Awaited<ReturnType<typeof createSupabaseServerClient>>;
type Scope = {
  db: Db;
  ctx: AuthContext;
  organizationId: string;
  client: PilotTaskWorkspace["client"];
  services: PilotTaskWorkspace["services"];
};
type TaskRow = {
  id: string; title: string; status: PilotTaskStatus; service_id: string | null;
  assigned_to: string | null; due_at: string | null; revision: number; chain_id: string | null; external_key: string | null;
};

function checkDb(error: { code: string; message: string } | null) {
  if (!error) return;
  if (error.code === "23514" && error.message.includes("AVANS_PILOT_INVALID_ASSIGNEE")) throw new TaskApiError(400, "INVALID_ASSIGNEE");
  if (error.code === "42501") throw new TaskApiError(403, "FORBIDDEN");
  throw new TaskApiError(503, "TASK_STORAGE_UNAVAILABLE");
}

export async function taskScope(ctx: AuthContext, key: string): Promise<Scope> {
  const membership = ctx.memberships.find((member) => member.organizationSlug === "avans");
  if (!membership) throw new TaskApiError(403, "NO_AVANS_MEMBERSHIP");
  const organizationId = membership.organizationId;
  const db = await createSupabaseServerClient();
  if (!key || key.length > 200) throw new TaskApiError(404, "CLIENT_NOT_FOUND");
  const clientResult = await db.from("clients").select("id,name").eq("organization_id", organizationId)
    .eq(isUuid(key) ? "id" : "slug", key).maybeSingle();
  checkDb(clientResult.error);
  const client = clientResult.data;
  if (!client || !canReadClient(ctx, organizationId, client.id)) throw new TaskApiError(404, "CLIENT_NOT_FOUND");
  const serviceResult = await db.from("client_services").select("service_id,label")
    .eq("organization_id", organizationId).eq("client_id", client.id).eq("active", true).order("label");
  checkDb(serviceResult.error);
  const services = (serviceResult.data ?? [])
    .filter((service) => canReadService(ctx, organizationId, client.id, service.service_id))
    .map((service) => ({
      id: service.service_id,
      label: service.label,
      canEdit: membership.role !== "viewer" && canEditService(ctx, organizationId, client.id, service.service_id),
    }));
  return { db, ctx, organizationId, client, services };
}

function taskDto(scope: Scope, row: TaskRow): PilotTask {
  return {
    id: row.id, title: row.title, status: row.status, assigneeId: row.assigned_to,
    serviceId: row.service_id, dueAt: row.due_at, revision: row.revision,
    canEdit: row.chain_id === null && row.external_key?.startsWith("pilot-task:") === true && scope.services.some((s) => s.id === row.service_id && s.canEdit),
  };
}

async function assignees(scope: Scope): Promise<PilotTaskWorkspace["assignees"]> {
  const result = await scope.db.from("client_assignments").select("user_id, service_id, profile:profiles(full_name)")
    .eq("organization_id", scope.organizationId).eq("client_id", scope.client.id).eq("active", true).eq("can_edit", true)
    .returns<{ user_id: string; service_id: string | null; profile: { full_name: string | null } | null }[]>();
  checkDb(result.error);
  const assignments = (result.data ?? []).filter((a) => a.service_id === null || scope.services.some((s) => s.id === a.service_id));
  const userIds = [...new Set(assignments.map((assignment) => assignment.user_id))];
  if (!userIds.length) return [];
  // RLS on memberships and assignments also limits the roster for external providers.
  const members = await scope.db.from("organization_members").select("user_id").eq("organization_id", scope.organizationId)
    .in("user_id", userIds).not("role", "in", "(cliente,viewer)");
  checkDb(members.error);
  const eligible = new Set((members.data ?? []).map((member) => member.user_id));
  const byId = new Map<string, PilotTaskWorkspace["assignees"][number]>();
  for (const assignment of assignments) {
    if (!eligible.has(assignment.user_id)) continue;
    const person: PilotTaskWorkspace["assignees"][number] = byId.get(assignment.user_id) ?? {
      id: assignment.user_id, name: assignment.profile?.full_name?.trim() || "Integrante del equipo", serviceIds: [],
    };
    person.serviceIds.push(assignment.service_id);
    byId.set(person.id, person);
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, "es"));
}

function scopedTasks(scope: Scope) {
  return scope.db.from("tasks").select(TASK_COLUMNS)
    .eq("organization_id", scope.organizationId).eq("client_id", scope.client.id);
}

async function openTasks(scope: Scope): Promise<PilotTask[]> {
  const tasks: PilotTask[] = [];
  let after: string | undefined;
  const pageSize = 200;
  while (true) {
    let query = scopedTasks(scope).is("archived_at", null).order("id").limit(pageSize);
    if (after) query = query.gt("id", after);
    const result = await query.returns<TaskRow[]>();
    checkDb(result.error);
    const rows = result.data ?? [];
    tasks.push(...rows.map((row) => taskDto(scope, row)));
    if (rows.length < pageSize) break;
    after = rows[rows.length - 1].id;
  }
  return tasks.sort((a, b) => (a.dueAt ?? "9999").localeCompare(b.dueAt ?? "9999") || a.title.localeCompare(b.title, "es"));
}

export async function readTasks(scope: Scope): Promise<PilotTaskWorkspace> {
  const [tasks, people] = await Promise.all([openTasks(scope), assignees(scope)]);
  return { client: scope.client, services: scope.services, tasks, assignees: people };
}

export async function addTask(scope: Scope, input: ReturnType<typeof createTaskInput>) {
  if (!scope.services.some((service) => service.id === input.serviceId && service.canEdit))
    throw new TaskApiError(403, "SERVICE_NOT_EDITABLE");
  const externalKey = ["pilot-task", scope.client.id, scope.ctx.userId, input.requestId].join(":");
  async function previous() {
    const result = await scopedTasks(scope).eq("external_key", externalKey).maybeSingle<TaskRow>();
    checkDb(result.error);
    const row = result.data;
    if (!row) return null;
    if (row.title !== input.title || row.service_id !== input.serviceId || row.assigned_to !== input.assigneeId || row.due_at !== input.dueAt)
      throw new TaskApiError(409, "REQUEST_ID_REUSED");
    return taskDto(scope, row);
  }
  const existing = await previous();
  if (existing) return { task: existing, created: false };
  if (input.assigneeId) {
    const people = await assignees(scope);
    if (!people.some((p) => p.id === input.assigneeId && (p.serviceIds.includes(null) || p.serviceIds.includes(input.serviceId))))
      throw new TaskApiError(400, "INVALID_ASSIGNEE");
  }
  const result = await scope.db.from("tasks").insert({
    organization_id: scope.organizationId, client_id: scope.client.id, service_id: input.serviceId,
    title: input.title, assigned_to: input.assigneeId, due_at: input.dueAt, external_key: externalKey,
  }).select(TASK_COLUMNS).single<TaskRow>();
  // A second request may have committed after the lookup. Never update on conflict.
  if (result.error?.code === "23505") {
    const committed = await previous();
    if (committed) return { task: committed, created: false };
  }
  checkDb(result.error);
  if (!result.data) throw new TaskApiError(503, "TASK_STORAGE_UNAVAILABLE");
  return { task: taskDto(scope, result.data), created: true };
}

export async function changeTask(scope: Scope, input: ReturnType<typeof updateTaskInput>) {
  const found = await scopedTasks(scope).eq("id", input.id).is("archived_at", null).maybeSingle<TaskRow>();
  checkDb(found.error);
  if (!found.data) throw new TaskApiError(404, "TASK_NOT_FOUND");
  const task = taskDto(scope, found.data);
  if (!task.canEdit || !task.serviceId) throw new TaskApiError(403, "SERVICE_NOT_EDITABLE");
  if (task.revision !== input.revision) throw new TaskApiError(409, "TASK_CONFLICT");
  if (task.status === input.status) return task;
  const result = await scope.db.from("tasks")
    .update({ status: input.status, completed_at: input.status === "completada" ? new Date().toISOString() : null })
    .eq("organization_id", scope.organizationId).eq("client_id", scope.client.id).eq("service_id", task.serviceId)
    .eq("id", input.id).eq("revision", input.revision).is("archived_at", null).is("chain_id", null)
    .select(TASK_COLUMNS).maybeSingle<TaskRow>();
  checkDb(result.error);
  if (!result.data) throw new TaskApiError(409, "TASK_CONFLICT");
  return taskDto(scope, result.data);
}
