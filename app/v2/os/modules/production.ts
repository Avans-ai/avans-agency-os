import type { ModuleRecord } from "./types";
import type { ContentAction, ContentRole, ContentState } from "./content-workflow";
import { todayIso } from "../metrics/period";

export const monthKey = "module:contenidos:calendarios";
export const teamRoles = {
  pm: {
    name: "PM",
    label: "Project Manager",
    work: "Crea el mes, fija los plazos y revisa el borrador. Recibe la entrega de Diseño para seguimiento.",
  },
  content: {
    name: "CM",
    label: "Content Manager",
    work: "Propone temas, prepara cada pieza, presenta al cliente, valida la producción y registra el cierre.",
  },
  designer: {
    name: "Diseño / Edición",
    label: "Diseño / Edición",
    work: "Produce con el brief interno, entrega la pieza y corrige versiones. No aprueba su propia entrega.",
  },
  client: {
    name: "Cliente",
    label: "Cliente",
    work: "Aprueba el mes, el borrador y la pieza final en Metricool. El CM registra las respuestas externas.",
  },
};
export type TeamRole = Exclude<keyof typeof teamRoles, "client">;
export const allowed = (role: string, required: TeamRole) => role === "admin" || role === required;
export function realDate(s: string) {
  return (
    /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(s) &&
    !isNaN(Date.parse(s)) &&
    new Date(s).toISOString().slice(0, 10) === s
  );
}
export function dayAfter(iso: string, n: number, business = false) {
  if (!realDate(iso) || !Number.isInteger(n) || Math.abs(n) > 366) throw Error("Revisá la fecha.");
  const d = new Date(iso + "T12:00:00Z");
  while (n !== 0) {
    d.setUTCDate(d.getUTCDate() + Math.sign(n));
    if (!business || (d.getUTCDay() !== 0 && d.getUTCDay() !== 6)) n -= Math.sign(n);
  }
  return d.toISOString().slice(0, 10);
}
export type MonthAction = "create" | "save" | "present" | "adjust" | "approve" | "due";
export type MonthInput = {
  action: MonthAction;
  month: string;
  due?: string;
  topics?: string;
  feedback?: string;
};
export function changeMonth(
  old: ModuleRecord | undefined,
  input: MonthInput,
  slug: string,
  role: string,
  actor: string,
  at: string,
): ModuleRecord {
  const { action, month } = input,
    state = old?.values.estado;
  const pm = action === "create" || action === "due";
  if (!allowed(role, pm ? "pm" : "content")) throw Error("Tu rol no puede modificar esta etapa.");
  if (
    !realDate(month + "-01") ||
    !!old === (action === "create") ||
    (old && (old.client !== slug || old.values.mes !== month))
  )
    throw Error("Revisá el calendario del mes.");
  const due = pm ? input.due || "" : old!.values.vence;
  if (!realDate(due)) throw Error("Elegí una fecha de vencimiento.");
  const writing = action === "present" || action === "save";
  const deciding = action === "approve" || action === "adjust";
  if (
    old &&
    (state === "Aprobado" ||
      (writing && state === "Listo para presentar") ||
      (deciding && state !== "Listo para presentar"))
  )
    throw Error("El calendario cambió de etapa.");
  const topics = writing ? (input.topics || "").trim() : old?.values.temas || "";
  const feedback = action === "adjust" ? (input.feedback || "").trim() : old?.values.devolucion || "";
  if (action === "present" && !topics)
    throw Error("Completá los temas y una descripción breve para presentar.");
  if (action === "adjust" && !feedback) throw Error("Anotá los ajustes pedidos por el cliente.");
  if (topics.length > 8000 || feedback.length > 1500) throw Error("Reducí el texto del calendario.");
  const status =
    action === "approve"
      ? "Aprobado"
      : action === "adjust"
        ? "Ajustes"
        : action === "present"
          ? "Listo para presentar"
          : state || "Ejes temáticos";
  const text = {
    create: "Creó el calendario",
    save: "Guardó los temas",
    present: "Listo para presentar con el PM",
    adjust: "Ajustes del cliente · " + feedback,
    approve: "Registró la aprobación del cliente",
    due: "Actualizó el vencimiento",
  }[action];
  return {
    client: slug,
    collection: "calendarios",
    module: "contenidos",
    id: "MES-" + month,
    source: "manual",
    user: actor,
    createdAt: old?.createdAt || at,
    updatedAt: at,
    values: { mes: month, vence: due, temas: topics, devolucion: feedback, estado: status, accion: action },
    history: [{ at, user: actor, text }, ...(old?.history || [])],
  };
}
export const approvedMonth = (list: ModuleRecord[], date: string) =>
  realDate(date)
    ? list.find((r) => r.id === "MES-" + date.slice(0, 7) && r.values.estado === "Aprobado")
    : undefined;
export const steps = [
  ["Borrador", "content", "Prepará el copy y el boceto de cada canal."],
  [
    "Revisión borrador interna",
    "pm",
    "Revisá el borrador. Devolvelo con indicaciones o habilitá la presentación.",
  ],
  ["Revisión borrador cliente", "content", "Compartí la propuesta con el cliente y registrá su decisión."],
  ["Producción", "designer", "Producí la pieza con el brief interno y entregá la versión para validar."],
  ["Revisión producción interna", "content", "Controlá la entrega. El PM recibe el aviso y el CM decide."],
  [
    "Revisión producción cliente",
    "content",
    "Avisale al cliente que revise la pieza en Metricool y registrá la respuesta.",
  ],
  ["Aprobado", "content", "Programá la publicación en Metricool y registrá la fecha y hora."],
  ["Programado", "content", "Ciclo cerrado. La programación fue registrada por el CM."],
] as const;
const sequence: Record<ContentState, number> = {
  Borrador: 0,
  "Información del cliente": 0,
  "Revisión interna de producción": 1,
  "Revisión preliminar del cliente": 2,
  Preproducción: 2,
  "Producción de diseño": 3,
  Ajustes: 3,
  "Revisión interna del diseño": 4,
  "Aprobación final del cliente": 5,
  Aprobado: 6,
  Programado: 7,
  Publicada: 7,
};
export function productionStep(state: string, back?: string) {
  if (
    state === "Ajustes" &&
    !["Revisión interna del diseño", "Aprobación final del cliente"].includes(back || "")
  )
    return 0;
  return sequence[state as ContentState] ?? 0;
}
export function productionLabel(state: string) {
  if (state === "Información del cliente") return "Información cliente";
  if (state === "Preproducción") return "Borrador aprobado · brief interno";
  return state === "Ajustes" ? state : steps[sequence[state as ContentState]]?.[0] || state;
}
export function productionRole(v: Record<string, string>) {
  return steps[productionStep(v.estado, v.returnState)][1];
}
export function productionActions(
  v: Record<string, string>,
  role: ContentRole,
): { id: ContentAction; label: string }[] {
  if (!allowed(role, productionRole(v))) return [];
  const changes = { id: "request-changes" as const, label: "Pedir ajustes" };
  const ask = { id: "request-information" as const, label: "Falta información del cliente" };
  switch (v.estado) {
    case "Borrador":
      return [{ id: "submit", label: "Enviar a revisión interna" }, ask];
    case "Información del cliente":
      return [{ id: "provide-information", label: "Registrar información recibida" }];
    case "Revisión interna de producción":
      return [{ id: "approve-internal", label: "Aprobar y pasar al CM" }, changes];
    case "Revisión preliminar del cliente":
      return [
        { id: "approve-preliminary", label: "Cliente aprobó el borrador" },
        { ...changes, label: "Cliente pidió ajustes" },
      ];
    case "Preproducción":
      return [{ id: "send-to-design", label: "Pasar a producción" }];
    case "Producción de diseño":
      return [{ id: "deliver-design", label: "Entregar a revisión interna" }];
    case "Ajustes":
      return [
        { id: "resubmit", label: "Reenviar a revisión" },
        ...(productionStep(v.estado, v.returnState) === 0 ? [ask] : []),
      ];
    case "Revisión interna del diseño":
      return [{ id: "approve-design", label: "Validar y pasar a revisión del cliente" }, changes];
    case "Aprobación final del cliente":
      return [
        { id: "approve-final", label: "Cliente aprobó en Metricool" },
        { ...changes, label: "Cliente pidió ajustes" },
      ];
    case "Aprobado":
      return [{ id: "schedule", label: "Registrar como programado" }];
    default:
      return [];
  }
}
export function checkDates(start: string, end: string, date: string) {
  if (!realDate(start) || !realDate(end) || start > end || end > date)
    throw Error(
      "El inicio debe ser anterior o igual al final y ambos deben quedar dentro del plazo de publicación.",
    );
}
export const productionIndexKey = "production-index:v1";
export function indexProduction(months: ModuleRecord[], pieces: ModuleRecord[]) {
  return [
    ...months.map(({ values: v, id, updatedAt }) => ({
      id,
      title: "Calendario · " + v.mes,
      month: v.mes,
      state: v.estado,
      at: updatedAt,
    })),
    ...pieces
      .filter((r) => r.values.calendario)
      .map(({ values: v, id, updatedAt }) => ({
        id,
        title: v.titulo.slice(0, 180),
        state: v.estado,
        at: updatedAt,
        date: v.fecha,
        start: v.inicioMaximo,
        end: v.finalMaximo,
        returned: v.returnState,
        reviewed: !!v.primeraEntrega,
      })),
  ];
}
export type ProductionEntry = ReturnType<typeof indexProduction>[number];
type Alert = { code: string; roles: TeamRole[]; text: string };
export function productionAlerts(row: ProductionEntry, today = todayIso()): Alert[] {
  const result: Alert[] = [];
  function add(code: string, roles: TeamRole[], text: string) {
    result.push({ code, roles, text });
  }
  if ("month" in row) {
    if (row.state === "Ejes temáticos") add("themes", ["content"], "Armá los temas del calendario.");
    if (row.state === "Listo para presentar") add("present", ["pm"], "Coordiná la presentación con el CM.");
    return result;
  }
  const n = productionStep(row.state, row.returned);
  if (n === 7) return result;
  if (n === 1) add("draft", ["pm"], steps[1][2]);
  if (row.state === "Revisión preliminar del cliente") add("present-draft", ["content"], steps[2][2]);
  if (n === 3)
    add(
      "produce",
      ["designer"],
      row.state === "Ajustes" ? "Aplicá los ajustes y entregá una nueva versión." : steps[3][2],
    );
  if (n === 4) add("review", ["pm", "content"], steps[4][2]);
  if (n < 3 && row.start && today >= row.start)
    add("start", ["pm", "content"], "Venció el inicio máximo de producción.");
  if (n < 4 && !row.reviewed && row.end && today >= row.end)
    add("end", ["pm", "content", "designer"], "Falta la primera entrega de producción.");
  if (realDate(row.date) && dayAfter(row.date, -1) <= today)
    add("publish", ["pm"], "Publicación sin programar · " + row.date.split("-").reverse().join("/"));
  return result;
}
