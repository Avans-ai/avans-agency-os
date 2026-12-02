/** Data shared by the authenticated tasks workspace and its API. */
export const PILOT_TASK_STATUSES = ["pendiente", "en_progreso", "bloqueada", "completada", "cancelada"] as const;
export type PilotTaskStatus = (typeof PILOT_TASK_STATUSES)[number];

export type PilotTask = {
  id: string;
  title: string;
  status: PilotTaskStatus;
  serviceId: string | null;
  assigneeId: string | null;
  dueAt: string | null;
  revision: number;
  canEdit: boolean;
};

export type PilotTaskWorkspace = {
  client: { id: string; name: string };
  services: { id: string; label: string; canEdit: boolean }[];
  assignees: { id: string; name: string; serviceIds: (string | null)[] }[];
  tasks: PilotTask[];
};
