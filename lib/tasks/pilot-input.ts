import { PILOT_TASK_STATUSES, type PilotTaskStatus } from "./pilot-types";

export class TaskApiError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code);
  }
}

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function isCalendarDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00.000Z");
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value && !value.startsWith("0000");
}

function onlyFields(value: unknown, fields: string[]): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).every((key) => fields.includes(key));
}

export function createTaskInput(value: unknown) {
  if (!onlyFields(value, ["requestId", "title", "serviceId", "assigneeId", "dueAt"])
    || !isUuid(value.requestId) || typeof value.title !== "string" || !value.title.trim() || value.title.trim().length > 200
    || typeof value.serviceId !== "string" || !value.serviceId.trim() || value.serviceId.length > 120
    || (value.assigneeId != null && !isUuid(value.assigneeId))
    || (value.dueAt != null && !isCalendarDate(value.dueAt))) {
    throw new TaskApiError(400, "INVALID_TASK");
  }
  return {
    requestId: value.requestId.toLowerCase(), title: value.title.trim(), serviceId: value.serviceId,
    assigneeId: value.assigneeId?.toLowerCase() ?? null, dueAt: value.dueAt ?? null,
  };
}

export function updateTaskInput(value: unknown) {
  if (!onlyFields(value, ["id", "revision", "status"]) || !isUuid(value.id)
    || typeof value.revision !== "number" || !Number.isSafeInteger(value.revision) || value.revision < 0
    || !PILOT_TASK_STATUSES.some((status) => status === value.status)) {
    throw new TaskApiError(400, "INVALID_TASK_UPDATE");
  }
  return { id: value.id, revision: value.revision, status: value.status as PilotTaskStatus };
}
