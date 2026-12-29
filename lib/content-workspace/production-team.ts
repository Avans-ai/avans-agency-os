import { z } from "zod";
import type { TeamRole } from "../../app/v2/os/modules/production";

export const teamKey = "production-team:v1";
export const jobRole = z.enum(["pm", "content", "designer"]);
export const roleChange = z
  .object({ revision: z.number().int().nonnegative(), user: z.uuid(), role: jobRole.nullable() })
  .strict();
const mapping = z.record(
  z.uuid(),
  z.object({ role: jobRole, base: jobRole, at: z.string(), by: z.uuid() }).strict(),
);
export function readTeam(value: unknown) {
  return mapping.parse(value ?? {});
}
// Jamás concede acceso a la cuenta. Si se revoca la asignación o cambia la
// membresía, la función local deja de aplicarse.
export function operationalRole<T extends string>(role: T, user: string, raw: unknown): T | TeamRole {
  if (!jobRole.safeParse(role).success) return role;
  const assigned = readTeam(raw)[user];
  return assigned?.base === role ? assigned.role : role;
}
export function updateTeam(
  previous: unknown,
  member: { id: string; base: TeamRole },
  role: TeamRole | null,
  actor: string,
) {
  const team = readTeam(previous);
  if (!role || role === member.base) delete team[member.id];
  else team[member.id] = { base: member.base, role, by: actor, at: new Date().toISOString() };
  return readTeam(team);
}
