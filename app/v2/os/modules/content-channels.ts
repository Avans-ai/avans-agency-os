/* Canales y formatos de Contenidos (puro: sin React ni almacenamiento).
 * Un contenido puede publicarse en varios canales; cada canal tiene su propio formato y
 * solo se ofrecen los formatos compatibles con ese canal. Se guarda así:
 *   canales  = JSON ["Instagram","LinkedIn"]
 *   formatos = JSON {"Instagram":"Carrusel","LinkedIn":"Carrusel"}
 * y, por compatibilidad con las vistas y datos anteriores, `canal` y `formato` repiten el
 * primer canal y su formato. Los registros viejos (un solo canal) se leen sin reescribirse. */

export const CONTENT_CHANNELS = ["Instagram", "Facebook", "LinkedIn", "TikTok", "YouTube", "X", "Pinterest", "Blog", "Newsletter"] as const;
export type ContentChannel = typeof CONTENT_CHANNELS[number];

export const CHANNEL_FORMATS: Record<ContentChannel, readonly string[]> = {
  Instagram: ["Post", "Carrusel", "Reel", "Historia"],
  Facebook: ["Publicación", "Carrusel", "Reel"],
  LinkedIn: ["Publicación", "Carrusel", "Video"],
  TikTok: ["Video"],
  YouTube: ["Video", "Video corto"],
  X: ["Publicación", "Video"],
  Pinterest: ["Pin", "Video"],
  Blog: ["Artículo"],
  Newsletter: ["Newsletter"],
};

/** Límite de caracteres del texto de la publicación por canal (documentación pública de cada red). */
export const CHANNEL_COPY_LIMIT: Partial<Record<string, number>> = { Instagram: 2200, LinkedIn: 3000, TikTok: 2200, Facebook: 63206 };
/** Instagram rechaza publicaciones con más de 30 hashtags. */
export const INSTAGRAM_MAX_HASHTAGS = 30;

export type FormatShape = "single" | "carousel" | "story" | "video";
/** Cómo se arma la pieza: imagen única, secuencia de láminas, pantalla vertical o escenas. */
export function formatShape(format?: string): FormatShape {
  const value = (format || "").toLocaleLowerCase("es");
  if (/carrusel|documento/.test(value)) return "carousel";
  if (/historia/.test(value)) return "story";
  if (/reel|video/.test(value)) return "video";
  return "single";
}
export const SHAPE_LABEL: Record<FormatShape, string> = { single: "Imagen, título y texto", carousel: "Secuencia de láminas", story: "Pantalla vertical", video: "Escenas y textos en pantalla" };

export function formatDimensions(channel: string, format?: string) {
  const shape = formatShape(format);
  if (channel === "Blog" || channel === "Newsletter") return "Según plantilla";
  if (channel === "YouTube" && format === "Video") return "1920 × 1080 px · 16:9";
  if (shape === "story" || shape === "video") return channel === "LinkedIn" && shape === "video" ? "1080 × 1920 px · 9:16 (o 1920 × 1080 px)" : "1080 × 1920 px · 9:16";
  if (shape === "carousel") return channel === "LinkedIn" ? "PDF 1080 × 1350 px · hasta 20 láminas" : "1080 × 1350 px · hasta 10 láminas";
  if (channel === "LinkedIn") return "1200 × 1200 px";
  return "1080 × 1350 px · 4:5";
}
export function formatAspect(format?: string): "4:5" | "9:16" {
  const shape = formatShape(format);
  return shape === "story" || shape === "video" ? "9:16" : "4:5";
}

export function isContentChannel(value: unknown): value is ContentChannel {
  return typeof value === "string" && (CONTENT_CHANNELS as readonly string[]).includes(value);
}
export function compatibleFormats(channel: string): readonly string[] {
  return isContentChannel(channel) ? CHANNEL_FORMATS[channel] : [];
}
export function isCompatible(channel: string, format?: string) {
  return Boolean(format) && compatibleFormats(channel).includes(format!);
}

function parse(raw: string | undefined): unknown {
  if (!raw) return undefined;
  try { return JSON.parse(raw); } catch { return undefined; }
}
/** Canales de la pieza: lista guardada o, en registros anteriores, el canal único. */
export function pieceChannels(values: Record<string, string | undefined>): string[] {
  const list = parse(values.canales);
  if (Array.isArray(list)) {
    const clean = Array.from(new Set(list.filter((item): item is string => typeof item === "string" && Boolean(item.trim()))));
    if (clean.length) return clean;
  }
  return values.canal ? [values.canal] : [];
}
/* Nombres de formato anteriores (catálogo único de antes) y su equivalente por canal. Se traducen
 * al leer: los registros guardados no se reescriben hasta que alguien los edita. */
const LEGACY_FORMATS: Record<string, Partial<Record<ContentChannel, string>>> = {
  "Post estático": { Instagram: "Post", Facebook: "Publicación", LinkedIn: "Publicación" },
  "Video corto": { Instagram: "Reel", Facebook: "Reel", LinkedIn: "Video", TikTok: "Video" },
  "Documento LinkedIn": { LinkedIn: "Carrusel" },
  Reel: { TikTok: "Video", LinkedIn: "Video" },
  Publicación: { Instagram: "Post" },
  Post: { Facebook: "Publicación", LinkedIn: "Publicación" },
};
/** Formato vigente para el canal (traduce los nombres anteriores cuando hay un equivalente claro). */
export function normalizeFormat(channel: string, format: string) {
  if (!isContentChannel(channel) || CHANNEL_FORMATS[channel].includes(format)) return format;
  return LEGACY_FORMATS[format]?.[channel] || format;
}
/** Formato por canal; en registros anteriores, el formato único del canal único. */
export function pieceFormats(values: Record<string, string | undefined>): Record<string, string> {
  const map = parse(values.formatos);
  const result: Record<string, string> = {};
  if (map && typeof map === "object" && !Array.isArray(map)) {
    for (const [key, value] of Object.entries(map as Record<string, unknown>)) if (typeof value === "string" && value) result[key] = normalizeFormat(key, value);
  }
  if (!Object.keys(result).length && values.canal && values.formato) result[values.canal] = normalizeFormat(values.canal, values.formato);
  return result;
}
/** Valores a guardar: lista, mapa y los campos anteriores `canal` y `formato` (primer canal). */
export function channelValues(channels: string[], formats: Record<string, string>) {
  const list = Array.from(new Set(channels.filter(Boolean)));
  const map = Object.fromEntries(list.filter((channel) => formats[channel]).map((channel) => [channel, formats[channel]]));
  return { canales: JSON.stringify(list), formatos: JSON.stringify(map), canal: list[0] || "", formato: list[0] ? map[list[0]] || "" : "" };
}
export type ChannelProblem = { channel?: string; kind: "none" | "unknown" | "missing" | "incompatible"; message: string };
/** Problemas de canal y formato: sin canal, canal no admitido, formato faltante o incompatible. */
export function channelProblems(channels: string[], formats: Record<string, string>): ChannelProblem[] {
  if (!channels.length) return [{ kind: "none", message: "Elegí al menos un canal." }];
  const problems: ChannelProblem[] = [];
  for (const channel of channels) {
    if (!isContentChannel(channel)) { problems.push({ channel, kind: "unknown", message: `${channel} no es un canal de publicación de Contenidos.` }); continue; }
    const format = formats[channel];
    if (!format) problems.push({ channel, kind: "missing", message: `Elegí el formato para ${channel}.` });
    else if (!isCompatible(channel, format)) problems.push({ channel, kind: "incompatible", message: `${format} no es un formato de ${channel}. Opciones: ${CHANNEL_FORMATS[channel].join(", ")}.` });
  }
  return problems;
}
/** Texto corto «Instagram · Carrusel + LinkedIn · Carrusel». */
export function channelSummary(values: Record<string, string | undefined>) {
  const formats = pieceFormats(values);
  return pieceChannels(values).map((channel) => `${channel}${formats[channel] ? ` · ${formats[channel]}` : ""}`).join(" + ");
}

/** Las versiones anteriores comparten copy. El primer canal conserva el campo histórico. */
export function channelCopy(values: Record<string, string | undefined>, channel: string): string {
  const variants = parse(values.copysPorCanal);
  if (variants && typeof variants === "object" && !Array.isArray(variants) && Object.hasOwn(variants, channel)) {
    const variant = (variants as Record<string, unknown>)[channel];
    if (typeof variant === "string") return variant;
  }
  return values.copy || "";
}

export type PublicationDraft = {
  channels: string[];
  formats: Record<string, string>;
  copies: Record<string, string>;
  date: string;
  time: string;
};
export function publicationDraft(values: Record<string, string | undefined>): PublicationDraft {
  const channels = pieceChannels(values);
  return {
    channels, formats: pieceFormats(values),
    copies: Object.fromEntries(channels.map((name) => [name, channelCopy(values, name)])),
    date: values.fecha || "", time: values.hora || "",
  };
}

/** Un solo evento en el calendario por pieza. Solo se conservan los textos de los canales elegidos. */
export function publicationFields({ channels, formats, copies, date, time }: PublicationDraft) {
  const texts = Object.fromEntries(channels.map((name) => [name, (copies[name] || "").trim()]));
  const copy = texts[channels[0]] || "";
  return {
    ...channelValues(channels, formats), fecha: date, hora: time, copy,
    copysPorCanal: channels.some((name) => texts[name] !== copy) ? JSON.stringify(texts) : "",
  };
}
