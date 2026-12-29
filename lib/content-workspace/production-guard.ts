import { isDeepStrictEqual as same } from "node:util";
import { z } from "zod";
import type { ModuleRecord } from "../../app/v2/os/modules/types";
import {
  approvedMonth,
  allowed,
  checkDates,
  changeMonth,
  productionStep,
  realDate,
} from "../../app/v2/os/modules/production";
import {
  contentState,
  contentTransitions,
  PREPRODUCTION_FIELDS,
} from "../../app/v2/os/modules/content-workflow";
import { pieceChannels, pieceFormats, channelProblems } from "../../app/v2/os/modules/content-channels";

const monthAction = z.enum(["create", "save", "present", "adjust", "approve", "due"]);
export function checkMonths(
  previous: ModuleRecord[],
  next: ModuleRecord[],
  slug: string,
  role: string,
  actor: string,
) {
  const prior = new Map(previous.map((r) => [r.id, r]));
  let edits = 0;
  for (const row of next) {
    const old = prior.get(row.id);
    prior.delete(row.id);
    if (same(old, row)) continue;
    const v = row.values;
    const expected = changeMonth(
      old,
      {
        action: monthAction.parse(v.accion),
        month: v.mes,
        due: v.vence,
        topics: v.temas,
        feedback: v.devolucion,
      },
      slug,
      role,
      actor,
      row.updatedAt,
    );
    if (++edits > 1 || !same(expected, row) || !Number.isFinite(Date.parse(row.updatedAt)))
      throw Error("CALENDAR");
  }
  if (prior.size) throw Error("DELETION");
}
const newFields =
  "titulo eje idea copy canal canales formato formatos copysPorCanal wireframe wireframesPorCanal fecha hora referencia tareaId origen ideaId sourceBenchmarkBrandId sourceBenchmarkItemId capturaReferencia borradorIA brief controlPM ideaPlanSource responsable revisor disenador clienteResponsable stageOwners calendario estado usarLineamientos copyOrigen plan".split(
    " ",
  );
const writing =
  "titulo eje idea copy canal canales formato formatos copysPorCanal wireframe wireframesPorCanal fecha hora referencia borradorIA brief controlPM copyOrigen usarLineamientos materialesVinculados".split(
    " ",
  );
const auditFields = ["auditRuns", "auditExceptions", "auditResolutions", "aiRuns", "guidelineChecks"];
export function checkProductionEdit(
  old: ModuleRecord | undefined,
  row: ModuleRecord,
  months: ModuleRecord[],
  role: string,
  actor: string,
) {
  const v = row.values;
  if (old && old.values.calendario !== v.calendario) throw Error("MONTH_CHANGE");
  if (old && (!v.calendario || same(old, row))) return;
  if (!v.calendario || approvedMonth(months, v.fecha)?.id !== v.calendario) throw Error("MONTH_REQUIRED");
  if (!v.titulo?.trim() || v.titulo.length > 500 || channelProblems(pieceChannels(v), pieceFormats(v)).length)
    throw Error("DETAILS");
  if (row.user !== actor || !Number.isFinite(Date.parse(row.updatedAt))) throw Error("ACTOR");
  if (!old) {
    if (
      !allowed(role, "content") ||
      v.estado !== "Borrador" ||
      Object.keys(v).some((k) => !newFields.includes(k))
    )
      throw Error("FORBIDDEN");
    if (row.history.length !== 1 || row.history[0].user !== actor || row.createdAt !== row.updatedAt)
      throw Error("HISTORY");
    return;
  }
  if (
    row.createdAt !== old.createdAt ||
    row.source !== old.source ||
    !same(row.history.slice(-old.history.length), old.history) ||
    row.history.length <= old.history.length ||
    row.history.length > old.history.length + 4 ||
    row.history.slice(0, -old.history.length).some((h) => h.user !== actor)
  )
    throw Error("HISTORY");
  const before = old.values;
  if (v.inicioMaximo || v.finalMaximo) checkDates(v.inicioMaximo, v.finalMaximo, v.fecha);
  const state = contentState(old);
  if (state !== contentState(row)) return; // Se reconstruye la transición por separado.
  const writable = new Set<string>();
  if (allowed(role, "pm") && productionStep(state, before.returnState) < 7) {
    writable.add("inicioMaximo");
    writable.add("finalMaximo");
    if (before.inicioMaximo && !v.inicioMaximo) throw Error("DATES");
  }
  if (
    allowed(role, "content") &&
    productionStep(state, before.returnState) === 0 &&
    state !== "Información del cliente"
  ) {
    for (const f of writing) writable.add(f);
    writable.add("contentChanges");
  }
  if (allowed(role, "content") && state === "Preproducción") {
    for (const f of PREPRODUCTION_FIELDS)
      if (!["preCopyFinal", "fechaEntregaDiseno"].includes(f.key)) writable.add(f.key);
    writable.add("materialesVinculados");
    writable.add("contentChanges");
  }
  if (["admin", "content", "pm"].includes(role)) for (const f of auditFields) writable.add(f);
  if (Object.keys({ ...before, ...v }).some((k) => before[k] !== v[k] && !writable.has(k)))
    throw Error("FROZEN");
  if (!writable.size) throw Error("FORBIDDEN");
}

export function matchProductionStep(expected: ModuleRecord, row: ModuleRecord, actor: string) {
  const v = row.values;
  const event = contentTransitions(row).at(-1)!;
  if (!Number.isFinite(Date.parse(event.at)) || event.at !== row.updatedAt || event.comment.length > 1500)
    throw Error("EVENT");
  const extra =
    event.action === "submit" || event.action === "approve-internal" || event.action === "resubmit"
      ? ["auditRuns", "guidelineChecks"]
      : [];
  const values = { ...expected.values };
  for (const field of extra) if (v[field] !== undefined) values[field] = v[field];
  const auditLine =
    row.history.length === expected.history.length + 1 &&
    v.auditRuns !== undefined &&
    extra.includes("auditRuns");
  const history = row.history.slice();
  if (auditLine) {
    const entry = history.splice(event.comment ? 2 : 1, 1)[0];
    if (!entry?.text.startsWith("Control de lineamientos (") || entry.user !== actor) throw Error("AUDIT");
  }
  if (!same(values, v) || !same(expected.history, history) || row.user !== actor) throw Error("INVALID_STEP");
  if (!realDate(v.fecha)) throw Error("DATE");
}

// La tarea refleja el estado de la pieza. El tablero no puede cerrar o derivar
// una etapa por su cuenta ni quitar la tarea activa o su historial.
type LinkedTask = {
  id: string;
  clientSlug: string;
  status: string;
  owner: string;
  completedAt?: string;
  archivedAt?: string;
  workItem?: { collection: string; id: string };
  workflow?: { kind: string; stage: string };
};
function linkedTasks(raw: unknown, ids: Set<string>) {
  const tasks = (raw as { tasks?: LinkedTask[] } | undefined)?.tasks ?? [];
  return new Map(
    tasks.filter((t) => t.workItem?.collection === "piezas" && ids.has(t.workItem.id)).map((t) => [t.id, t]),
  );
}
export function checkProductionTasks(pieces: ModuleRecord[], previous: unknown, workflow: unknown) {
  const managed = pieces.filter((r) => r.values.calendario);
  if (!managed.length) return;
  const ids = new Set(managed.map((r) => r.id));
  const next = linkedTasks(workflow, ids);
  for (const [id, task] of linkedTasks(previous, ids)) {
    const retained = next.get(id);
    if (
      !retained ||
      task.workItem!.id !== retained.workItem!.id ||
      task.workflow?.stage !== retained.workflow?.stage ||
      task.owner !== retained.owner ||
      (task.completedAt && task.completedAt !== retained.completedAt)
    )
      throw Error("TASK_HISTORY");
  }
  const current = new Set<string>();
  for (const row of managed) {
    const v = row.values,
      task = next.get(v.tareaId),
      finished = v.estado === "Programado";
    const event = contentTransitions(row).at(-1);
    if (
      !task ||
      task.workItem!.id !== row.id ||
      task.clientSlug !== row.client ||
      task.workflow?.kind !== "content" ||
      task.workflow.stage !== v.estado ||
      task.archivedAt ||
      !!task.completedAt !== finished ||
      (task.status === "Hecho") !== finished ||
      (event && (event.taskId !== task.id || event.responsible !== task.owner))
    )
      throw Error("CURRENT_TASK");
    current.add(task.id);
  }
  for (const [id, t] of next)
    if (!current.has(id) && (!t.completedAt || t.status !== "Hecho")) throw Error("STALE_TASK");
}
