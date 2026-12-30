import type { ModuleRecord } from "../modules/types";
import { channelCopy, pieceChannels, pieceFormats } from "../modules/content-channels";
import { clientRequests, CLIENT_REQUEST_TYPES } from "../modules/content-workflow";

export type PortalComment = {
  id: string;
  at: string;
  text: string;
  author: "Vos" | "Avans";
  attachmentUrl?: string;
  attachmentName?: string;
  attachmentId?: string;
  version?: string;
};
/** Pedido al cliente: solo tipo, detalle y estado (sin responsables internos). */
export type PortalRequest = { id: string; type: typeof CLIENT_REQUEST_TYPES[number]; detail: string; status: "Pendiente" | "Recibido"; attachmentName?: string };

/** Explicit public projection; never return the internal record or its history. */
export type PortalContent = {
  id: string;
  title: string;
  axis: string;
  idea: string;
  description: string;
  objective: string;
  requestedMaterial: string;
  requests: PortalRequest[];
  copy: string;
  variants?: { channel: string; format: string; copy: string }[];
  cta: string;
  demo: boolean;
  channel: string;
  format: string;
  date: string;
  time: string;
  reference?: string;
  artwork?: string;
  version: string;
  status: string;
  pending: boolean;
  review: "preliminary" | "final" | "information" | null;
  /** Aclaración de la fecha: prevista, registrada por Avans o publicación sin verificar (Metricool no conectado). */
  scheduleNote: string;
  comments: PortalComment[];
};

function array(value: string | undefined): Record<string, unknown>[] {
  try {
    const parsed: unknown = JSON.parse(value || "[]");
    return Array.isArray(parsed) ? parsed.filter((item) => item && typeof item === "object") : [];
  } catch { return []; }
}

export function portalSafeUrl(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : undefined;
  } catch { return undefined; }
}

const visibleStates = new Set([
  "Revisión preliminar del cliente", "Información del cliente", "Aprobación final del cliente",
  "Aprobado", "Programado", "Programada", "Publicada", "En aprobación",
]);

export function portalSharedValues(record: ModuleRecord): Record<string, string> {
  try {
    const snapshot: unknown = JSON.parse(record.values.clientSnapshot || "null");
    if (snapshot && typeof snapshot === "object" && !Array.isArray(snapshot)) return Object.fromEntries(Object.entries(snapshot).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
  } catch { /* An unreadable snapshot must not expose work in progress. */ }
  return record.values.clientSnapshot ? {} : record.values;
}

export function portalNoticeKey(record: ModuleRecord) {
  const transition = array(record.values.contentTransitions).at(-1);
  return `${record.id}:${record.values.estado}:${typeof transition?.id === "string" ? transition.id : "legacy"}`;
}

export function projectPortalContent(record: ModuleRecord, clientSlug: string, axis = ""): PortalContent | null {
  if (record.client !== clientSlug || record.module !== "contenidos" || record.collection !== "piezas") return null;
  const v = record.values;
  if(v.calendario)return null; // La presentación la hace el CM, fuera del portal interno.
  const transitions = array(v.contentTransitions);
  const sharedBefore = transitions.some((entry) => (typeof entry.to === "string" && visibleStates.has(entry.to)) || (typeof entry.from === "string" && visibleStates.has(entry.from)));
  if (!visibleStates.has(v.estado) && !sharedBefore && !v.clientSnapshot) return null;
  const final = ["Aprobación final del cliente", "Aprobado", "Programado", "Programada", "Publicada", "En aprobación"].includes(v.estado);
  const publicValues = portalSharedValues(record);
  // Solo las redes de la versión compartida, nunca textos de trabajo de otras redes.
  const channels = pieceChannels(publicValues);
  const formats = pieceFormats(publicValues);
  const review = v.estado === "Revisión preliminar del cliente" ? "preliminary"
    : ["Aprobación final del cliente", "En aprobación"].includes(v.estado) ? "final"
    : v.estado === "Información del cliente" ? "information" : null;
  const status = review === "preliminary" ? "Revisá la propuesta" : review === "final" ? "Revisá la pieza final"
    : review === "information" ? "Necesitamos tu información" : v.estado === "Aprobado" ? "Aprobado para programar"
    : ["Programado", "Programada"].includes(v.estado) ? "Programado" : v.estado === "Publicada" ? "Publicación registrada"
    : v.estado === "Ajustes" ? "Estamos aplicando tus cambios"
    : ["Preproducción", "Producción de diseño", "Revisión interna del diseño"].includes(v.estado) ? "Aprobada · en producción" : "En preparación";
  // Pedidos compartidos (del snapshot) con su estado actual: la respuesta del cliente se ve enseguida.
  const live = clientRequests(v);
  const requests: PortalRequest[] = clientRequests(publicValues).map((item) => { const current = live.find((entry) => entry.id === item.id); return { id: item.id, type: item.type, detail: item.detail, status: current?.status || item.status, attachmentName: current?.attachmentName }; });
  const scheduleNote = ["Programado", "Programada"].includes(v.estado) ? "Fecha registrada por Avans. La plataforma de publicación no está conectada: no hay confirmación automática."
    : v.estado === "Publicada" ? "Registrada a mano por Avans, sin verificación automática de la publicación."
    : "Fecha prevista, sujeta a aprobación.";
  return {
    id: record.id, scheduleNote, title: publicValues.titulo || "Contenido sin título", axis,
    idea: publicValues.idea || "", description: publicValues.bajada || "", objective: publicValues.objetivo || "",
    requestedMaterial: publicValues.necesitaCliente || "", requests, copy: channelCopy(publicValues, channels[0] || ""), cta: publicValues.cta || "", demo: record.source === "demo", channel: publicValues.canal || "",
    ...(channels.length > 1 ? { variants: channels.map((channel) => ({ channel, format: formats[channel] || "", copy: channelCopy(publicValues, channel) })) } : {}),
    format: publicValues.formato || "", date: final ? v.fecha || publicValues.fecha || "" : publicValues.fecha || "", time: final ? v.hora || publicValues.hora || "" : publicValues.hora || "",
    reference: portalSafeUrl(publicValues.referencia), artwork: final || v.clientSnapshot ? portalSafeUrl(publicValues.archivoDiseno) : undefined,
    version: final || v.clientSnapshot ? publicValues.version || "" : "", status, pending: review !== null, review,
    comments: array(v.contentComments).filter((entry) => entry.visibility === "client" && typeof entry.text === "string").map((entry, index) => ({
      id: typeof entry.id === "string" ? entry.id : `comment-${index}`,
      at: typeof entry.at === "string" ? entry.at : "",
      text: String(entry.text),
      author: typeof entry.actor === "string" && entry.actor.startsWith("Cliente") ? "Vos" : "Avans",
      attachmentUrl: portalSafeUrl(entry.attachmentUrl),
      attachmentName: typeof entry.attachmentName === "string" ? entry.attachmentName : undefined,
      attachmentId: typeof entry.attachmentId === "string" ? entry.attachmentId
        : typeof entry.attachmentUrl === "string" && entry.attachmentUrl.startsWith("local-file:") ? entry.attachmentUrl.slice(11) : undefined,
      version: typeof entry.version === "string" ? entry.version : undefined,
    })),
  };
}

export function portalDate(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return "Fecha a confirmar";
  const parsed = new Date(`${date}T12:00:00`);
  return Number.isNaN(parsed.getTime()) ? "Fecha a confirmar" : parsed.toLocaleDateString("es-AR", { day: "numeric", month: "long" });
}

export function portalCalendarDays(anchor: string, mode: "month" | "week" | "day") {
  const date = new Date(`${anchor}T12:00:00`);
  if (Number.isNaN(date.getTime())) return [];
  if (mode === "month") date.setDate(1);
  if (mode !== "day") date.setDate(date.getDate() - (date.getDay() + 6) % 7);
  const count = mode === "month" ? 42 : mode === "week" ? 7 : 1;
  return Array.from({ length: count }, (_, index) => {
    const day = new Date(date);
    day.setDate(day.getDate() + index);
    return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
  });
}
