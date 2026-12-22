/* Boceto preliminar de un contenido (puro). No es el diseño final: ordena qué va en cada
 * imagen, lámina o escena para que Diseño produzca la pieza. Se arma por formato:
 *   post / publicación → imagen + título + texto;  carrusel → secuencia de láminas;
 *   historia → pantallas verticales;  reel / video → escenas con texto en pantalla y duración.
 * La «estructura base» se arma sin IA a partir del título, la idea y el copy; la IA (si está
 * configurada) puede proponer otra. Ambas se editan y se regeneran; se guardan en `wireframe`. */
import { formatAspect, formatShape, type FormatShape } from "./content-channels";

import { composition, type Composition } from "./sketch-layout";

export type WireframeFrame = Composition & { id: string; kind: "imagen" | "lamina" | "pantalla" | "escena"; title: string; text: string; visual: string; duration?: string };
export type Wireframe = { channel: string; format: string; shape: FormatShape; aspect: "4:5" | "9:16"; frames: WireframeFrame[]; source: "base" | "ia" | "manual"; generatedAt: string; by: string; notes?: string; provider?: string; model?: string };

function sentences(text: string) {
  return text.replace(/\s+/g, " ").split(/(?<=[.!?])\s+(?=[\p{Lu}¡¿0-9])/u).map((item) => item.trim()).filter(Boolean);
}
function paragraphs(text: string) {
  const parts = text.split(/\n{1,}/).map((item) => item.replace(/#[\p{L}\p{N}_]+/gu, "").trim()).filter((item) => item.length > 2);
  return parts.length > 1 ? parts : sentences(text);
}
const clip = (text: string, size: number) => text.length > size ? `${text.slice(0, size - 1).trimEnd()}…` : text;

/** Estructura base sin IA. `visual` toma el estilo fotográfico y los criterios de los Lineamientos. */
export function baseWireframe(input: { values: Record<string, string>; channel: string; format: string; visual: { photoStyle?: string; designCriteria?: string }; at: string; by: string }): Wireframe {
  const { values, channel, format } = input;
  const shape = formatShape(format);
  const title = values.titulo?.trim() || "Título del contenido";
  const idea = values.idea?.trim() || "";
  const copy = values.copy?.trim() || "";
  const style = [input.visual.photoStyle, input.visual.designCriteria].map((item) => item?.trim()).filter(Boolean).join(" · ") || "Seguir la identidad visual del cliente";
  const body = paragraphs(copy || idea);
  let frames: WireframeFrame[];
  if (shape === "carousel") {
    const middle = body.slice(0, 7);
    frames = [
      { id: "f1", kind: "lamina", title: clip(title, 70), text: clip(idea || body[0] || "", 120), visual: `Portada. ${style}` },
      ...middle.map((text, index) => ({ id: `f${index + 2}`, kind: "lamina" as const, title: "Desarrollo", text: clip(text, 160), visual: "Un dato o paso por lámina, jerarquía clara." })),
      { id: `f${middle.length + 2}`, kind: "lamina", title: "Cierre", text: clip(body.at(-1) || "Llamado a la acción", 120), visual: "Logo y cierre de marca." },
    ];
  } else if (shape === "story") {
    frames = [
      { id: "f1", kind: "pantalla", title: clip(title, 60), text: clip(idea || body[0] || "", 100), visual: `Vertical 9:16, zona segura arriba y abajo. ${style}` },
      ...(body.length > 1 ? [{ id: "f2", kind: "pantalla" as const, title: "Desarrollo", text: clip(body[1], 120), visual: "Texto grande y legible en 3 segundos." }] : []),
      { id: `f${body.length > 1 ? 3 : 2}`, kind: "pantalla", title: "Acción", text: clip(body.at(-1) || "Respuesta, enlace o encuesta", 100), visual: "Sticker o enlace según el objetivo." },
    ];
  } else if (shape === "video") {
    const scenes = body.slice(0, 5);
    frames = [
      { id: "f1", kind: "escena", title: "Gancho", text: clip(title, 80), visual: `Primeros segundos: lo más llamativo. ${style}`, duration: "0–3 s" },
      ...scenes.map((text, index) => ({ id: `f${index + 2}`, kind: "escena" as const, title: "Desarrollo", text: clip(text, 140), visual: "Texto en pantalla breve; subtítulos.", duration: `${3 + index * 4}–${7 + index * 4} s` })),
      { id: `f${scenes.length + 2}`, kind: "escena", title: "Cierre", text: "Marca y llamado a la acción", visual: "Logo y cierre.", duration: `${3 + scenes.length * 4}–${6 + scenes.length * 4} s` },
    ];
  } else {
    frames = [{ id: "f1", kind: "imagen", title: clip(title, 80), text: clip(body[0] || idea || "Texto de apoyo", 180), visual: style }];
  }
  return { channel, format, shape, aspect: formatAspect(format), frames, source: "base", generatedAt: input.at, by: input.by };
}

export function readWireframe(raw?: string): Wireframe | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Wireframe;
    if (!value || !Array.isArray(value.frames)) return null;
    return { ...value, shape: value.shape || formatShape(value.format), aspect: value.aspect || formatAspect(value.format), frames: value.frames.filter((frame) => frame && typeof frame.title === "string").slice(0, 20) };
  } catch { return null; }
}
/** Normaliza un boceto editado o recibido (límites de tamaño y cantidad de cuadros). */
export function cleanWireframe(input: Wireframe): Wireframe {
  const frames = input.frames.slice(0, 20).map((frame, index) => ({
    ...composition(frame, index, input.frames.length),
    id: frame.id || `f${index + 1}`,
    kind: (["imagen", "lamina", "pantalla", "escena"] as const).includes(frame.kind) ? frame.kind : "lamina",
    title: String(frame.title || "").slice(0, 120), text: String(frame.text || "").slice(0, 400), visual: String(frame.visual || "").slice(0, 300),
    ...(frame.duration ? { duration: String(frame.duration).slice(0, 20) } : {}),
  }));
  if (!frames.length) throw new Error("El boceto necesita al menos un cuadro.");
  return { ...input, shape: formatShape(input.format), aspect: formatAspect(input.format), frames, notes: input.notes?.slice(0, 600) };
}

/** Conserva la última estructura por red y formato además del campo histórico de Diseño. */
export function wireframeFor(values: Record<string, string | undefined>, channel: string, format: string) {
  const last = readWireframe(values.wireframe);
  if (last?.channel === channel && last.format === format) return last;
  try {
    const map = JSON.parse(values.wireframesPorCanal || "{}");
    const wire = readWireframe(map?.[JSON.stringify([channel, format])]);
    return wire?.channel === channel && wire.format === format ? wire : null;
  } catch { return null; }
}
export function withWireframe(values: Record<string, string>, wire: Wireframe) {
  const map = new Map<string, string>();
  try {
    for (const [key, value] of Object.entries(JSON.parse(values.wireframesPorCanal || "{}"))) {
      if (typeof value === "string") map.set(key, value);
    }
  } catch { /* Los registros anteriores tienen solo wireframe. */ }
  const last = readWireframe(values.wireframe);
  if (last) map.set(JSON.stringify([last.channel, last.format]), values.wireframe);
  const wireframe = JSON.stringify(wire);
  map.set(JSON.stringify([wire.channel, wire.format]), wireframe);
  return { ...values, wireframe, wireframesPorCanal: JSON.stringify(Object.fromEntries(map)) };
}
