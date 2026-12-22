/* Revisión inteligente de Contenidos (puro: lo usan el navegador y el servidor).
 * Dos motores, siempre rotulados:
 *   - «reglas»: comprobaciones automáticas sin IA (glosario, palabras prohibidas, expresiones a
 *     evitar, canal y formato, extensión, hashtags, campos obligatorios y repetición). Funcionan
 *     siempre y no simulan criterio: si no hay regla cargada, no hay observación.
 *   - «ia»: auditoría del proveedor configurado en el servidor (coherencia estratégica, tono,
 *     objetivos). Si no hay proveedor, la corrida dice que la IA no participó.
 * Cada observación indica el elemento, la regla, por qué es un problema y qué cambiar.
 * Lo crítico bloquea el envío a una etapa de aprobación hasta que se corrija (nueva revisión sobre
 * el contenido cambiado) o una persona autorizada registre una excepción. Nunca se aprueba solo. */
import { CHANNEL_COPY_LIMIT, channelCopy, channelProblems, channelValues, INSTAGRAM_MAX_HASHTAGS, pieceChannels, pieceFormats } from "./content-channels";
import { checkContentGuidelines, normalizeText, type GuidelineDont } from "./content-guideline-check";
import { wireframeFor } from "./content-wireframe";
import { readArray } from "./content-workflow";

export type AuditSeverity = "info" | "warning" | "critical";
export const SEVERITY_LABEL: Record<AuditSeverity, string> = { info: "Informativa", warning: "Advertencia", critical: "Incumplimiento crítico" };
export const AUDIT_CATEGORIES = ["estrategia", "lineamientos", "tono", "glosario", "consistencia", "repeticion", "canal-formato", "redaccion", "objetivos", "completitud"] as const;
export type AuditCategory = typeof AUDIT_CATEGORIES[number];
export const CATEGORY_LABEL: Record<AuditCategory, string> = {
  estrategia: "Coherencia estratégica", lineamientos: "Lineamientos", tono: "Tono", glosario: "Glosario", consistencia: "Consistencia",
  repeticion: "Repetición", "canal-formato": "Canal y formato", redaccion: "Redacción", objetivos: "Objetivos", completitud: "Datos obligatorios",
};
export type AuditEngine = "reglas" | "ia";
export type AuditFinding = {
  id: string; severity: AuditSeverity; category: AuditCategory; engine: AuditEngine;
  /** Qué se observó y dónde («Copy · “gratis”»). */
  element: string; field?: string;
  /** Regla involucrada y su fuente. */
  rule: string; ruleSource: string;
  reason: string; recommendation: string;
};
export type AuditAiInfo = { status: "ok" | "error" | "no-configurada" | "no-solicitada"; provider?: string; model?: string; runId?: string; message?: string; usage?: { inputTokens?: number; outputTokens?: number } };
export type AuditRun = {
  id: string; at: string; actor: string;
  contentVersion: string; contentHash: string; guidelinesRevision: number;
  engines: AuditEngine[]; ai: AuditAiInfo;
  findings: AuditFinding[]; compliances: string[];
  counts: Record<AuditSeverity, number>;
  /** Dónde quedó registrada: siempre en la pieza; en la base solo si el servidor lo confirmó. */
  loggedOnServer?: boolean;
};
export type AuditException = { id: string; auditId: string; findingIds: string[]; at: string; actor: string; role: string; justification: string };
export type AuditResolution = { id: string; auditId: string; findingId: string; at: string; actor: string; how: "ia" | "manual"; note: string; learning: "puntual" | "recurrente" | "lineamiento" };

export type AuditGuidelines = {
  forbiddenWords: string[]; avoidExpressions: string[]; allowedWords: string[]; writingRules: string[];
  /** Palabras a evitar de la Ficha (además de las prohibidas de Lineamientos). */
  fichaAvoid: string[]; fichaUse: string[];
  donts: GuidelineDont[];
};
export type AuditPeer = { id: string; title: string; copy: string; idea?: string };
export type AuditInput = { values: Record<string, string>; guidelines: AuditGuidelines; peers: AuditPeer[] };

export function sketchTexts(values:Record<string,string|undefined>){
 const formats=pieceFormats(values);
 return pieceChannels(values).flatMap(channel=>{
  const wire=wireframeFor(values,channel,formats[channel]);
  return (wire?.frames??[]).map((frame,index)=>({channel,frame:index+1,title:frame.title||"",text:frame.text||""}));
 });
}
const AUDITED_FIELDS = ["titulo", "eje", "idea", "copy", "canales", "formatos", "canal", "formato", "referencia"] as const;
/** Huella del contenido revisado: si cambia el texto o los canales, la revisión anterior deja de valer. */
export function contentHash(values: Record<string, string | undefined>) {
  let text = AUDITED_FIELDS.map((key) => `${key}=${(values[key] || "").trim()}`).join("\u001f");
  // Conservá las revisiones existentes si no hay variantes. Una red descartada no participa.
  if (values.copysPorCanal) {
    const copies = pieceChannels(values).map((channel) => channelCopy(values, channel).trim());
    if (copies.some((copy) => copy !== (values.copy || "").trim())) text += "\u001fcopysPorCanal=" + JSON.stringify(copies);
  }
  const sketch=sketchTexts(values);
  if(sketch.length)text+="\u001fboceto="+JSON.stringify(sketch);
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) { hash ^= text.charCodeAt(index); hash = Math.imul(hash, 0x01000193) >>> 0; }
  return hash.toString(16).padStart(8, "0");
}

function words(text: string) {
  return normalizeText(text).split(/[^\p{L}\p{N}#]+/u).filter((word) => word.length > 3);
}
/** Similitud de Jaccard entre dos textos (palabras de más de tres letras). */
export function similarity(a: string, b: string) {
  const left = new Set(words(a)), right = new Set(words(b));
  if (!left.size || !right.size) return 0;
  let shared = 0;
  for (const word of left) if (right.has(word)) shared++;
  return shared / (left.size + right.size - shared);
}
const finding = (input: Omit<AuditFinding, "id" | "engine">, index: number): AuditFinding => ({ ...input, engine: "reglas", id: `R${String(index + 1).padStart(2, "0")}-${input.category}-${input.field || "pieza"}` });

/** Comprobaciones automáticas sin IA. Devuelve observaciones y los cumplimientos verificados. */
export function runRuleAudit(input: AuditInput): { findings: AuditFinding[]; compliances: string[] } {
  const { values } = input;
  if (!values.copysPorCanal) return auditText(input);
  const formats = pieceFormats(values);
  const groups = new Map<string, string[]>();
  for (const channel of pieceChannels(values)) {
    const copy = channelCopy(values, channel).trim();
    groups.set(copy, [...(groups.get(copy) || []), channel]);
  }
  if (!groups.size) return auditText(input);
  // Cada texto se revisa una sola vez, únicamente con los límites de las redes que lo usarán.
  const results = Array.from(groups, ([copy, channels]) => ({
    channels,
    ...auditText({ ...input, values: { ...values, ...channelValues(channels, formats), copy } }),
  }));
  if (results.length === 1) return { findings: results[0].findings, compliances: results[0].compliances };
  const findings: AuditFinding[] = [];
  const seen = new Set<string>();
  for (const { channels, findings: items } of results) {
    for (const item of items) {
      const element = item.field === "copy" && !item.element.startsWith("Copy en ")
        ? `${item.element} · ${channels.join(", ")}` : item.element;
      const key = JSON.stringify([item.category, item.field, item.rule, element]);
      if (seen.has(key)) continue;
      seen.add(key);
      findings.push(finding({ ...item, element }, findings.length));
    }
  }
  // Las afirmaciones generales requieren que todas las versiones coincidan.
  const compliances = results[0].compliances.filter((note) => results.every((result) => result.compliances.includes(note)));
  return { findings, compliances };
}

function auditText({ values, guidelines, peers }: AuditInput) {
  const raw: Omit<AuditFinding, "id" | "engine">[] = [];
  const compliances: string[] = [];
  const channels = pieceChannels(values), formats = pieceFormats(values);
  const copy = values.copy?.trim() || "";

  // Datos obligatorios para enviar a revisión.
  const required: [string, string][] = [["titulo", "Título"], ["eje", "Eje temático"], ["idea", "Idea o concepto"], ["copy", "Copy"]];
  const missing = required.filter(([key]) => !values[key]?.trim());
  for (const [key, label] of missing) raw.push({ severity: "critical", category: "completitud", field: key, element: label, rule: "Un contenido se envía a revisión con título, eje, idea, canal, formato y copy.", ruleSource: "Proceso de Contenidos", reason: `Falta ${label.toLowerCase()}: quien valida no puede evaluar la pieza completa.`, recommendation: `Completá ${label.toLowerCase()}.` });
  if (!missing.length) compliances.push("Tiene título, eje, idea y copy.");

  // Canal y formato.
  const problems = channelProblems(channels, formats).filter((problem) => problem.kind !== "unknown" || !formats[problem.channel || ""]);
  for (const problem of problems) raw.push({ severity: "critical", category: "canal-formato", field: "formatos", element: problem.channel ? `Canal ${problem.channel}` : "Canales", rule: "Cada canal usa solo formatos compatibles.", ruleSource: "Canales de Contenidos", reason: problem.message, recommendation: problem.kind === "none" ? "Elegí al menos un canal." : `Elegí un formato compatible para ${problem.channel}.` });
  if (channels.length && !problems.length) compliances.push(`Canal y formato compatibles: ${channels.map((channel) => `${channel} · ${formats[channel] || "—"}`).join(", ")}.`);

  // Extensión por canal y hashtags.
  for (const channel of channels) {
    const limit = CHANNEL_COPY_LIMIT[channel];
    if (limit && copy.length > limit) raw.push({ severity: "critical", category: "redaccion", field: "copy", element: `Copy en ${channel}`, rule: `${channel} admite hasta ${limit} caracteres.`, ruleSource: "Límites del canal", reason: `El copy tiene ${copy.length} caracteres y no se puede publicar completo.`, recommendation: `Acortalo a menos de ${limit} caracteres o adaptá una versión para ${channel}.` });
  }
  const hashtags = copy.match(/#[\p{L}\p{N}_]+/gu) || [];
  if (channels.includes("Instagram") && hashtags.length > INSTAGRAM_MAX_HASHTAGS) raw.push({ severity: "critical", category: "redaccion", field: "copy", element: `${hashtags.length} hashtags`, rule: `Instagram admite hasta ${INSTAGRAM_MAX_HASHTAGS} hashtags.`, ruleSource: "Límites del canal", reason: "La publicación sería rechazada.", recommendation: `Dejá ${INSTAGRAM_MAX_HASHTAGS} hashtags o menos.` });
  if (copy && channels.every((channel) => !CHANNEL_COPY_LIMIT[channel] || copy.length <= CHANNEL_COPY_LIMIT[channel]!)) compliances.push("Extensión dentro del límite de cada canal.");

  // Palabras prohibidas (Lineamientos + Ficha) = crítico; expresiones a evitar y don'ts = advertencia.
  const sources = {
    avoid: Array.from(new Set([...guidelines.forbiddenWords, ...guidelines.fichaAvoid])),
    use: [...guidelines.allowedWords, ...guidelines.fichaUse],
    donts: [...guidelines.avoidExpressions.map((text) => ({ text: `«${text}»`, source: "notes" as const, examples: "" })), ...guidelines.donts],
  };
  const check=checkContentGuidelines(values,sources);
  for(const sketch of sketchTexts(values)){
    const part=checkContentGuidelines({titulo:sketch.title,copy:sketch.text},sources);
    for(const warning of part.warnings)check.warnings.push({...warning,field:"boceto",fieldLabel:"Boceto · "+sketch.channel+" · cuadro "+sketch.frame+" · "+(warning.field==="titulo"?"Título":"Texto")});
  }
  for (const warning of check.warnings) {
    const forbidden = warning.severity === "avoid";
    const fromDoc = forbidden && guidelines.forbiddenWords.some((word) => normalizeText(word) === normalizeText(warning.term));
    const expression = !forbidden && guidelines.avoidExpressions.some((text) => `«${text}»` === warning.rule);
    raw.push({
      severity: forbidden ? "critical" : "warning",
      category: forbidden ? "glosario" : "lineamientos",
      field: warning.field,
      element: `${warning.fieldLabel} · «${warning.term.replace(/^«|»$/g, "")}»`,
      rule: forbidden ? `Palabra prohibida: «${warning.term}»` : expression ? `Expresión a evitar: ${warning.rule}` : `Don't del cliente: «${warning.rule}»`,
      ruleSource: forbidden ? (fromDoc ? "Lineamientos · Identidad verbal" : "Glosario de la Ficha") : expression ? "Lineamientos · Identidad verbal" : warning.sourceLabel,
      reason: forbidden ? "El cliente pidió no usar este término. Publicarlo contradice su identidad verbal." : "Contradice una regla de comunicación del cliente.",
      recommendation: forbidden ? "Reemplazalo por un término del vocabulario de la marca." : "Reformulá la frase para respetar la regla.",
    });
  }
  if (!check.warnings.some((warning) => warning.severity === "avoid") && (guidelines.forbiddenWords.length || guidelines.fichaAvoid.length)) compliances.push("No usa palabras prohibidas.");
  const vocabulary = [...guidelines.allowedWords, ...guidelines.fichaUse].map((word) => word.trim()).filter(Boolean);
  const allText = normalizeText([values.titulo, values.idea, copy].filter(Boolean).join(" "));
  if (vocabulary.length && copy) {
    const used = vocabulary.filter((word) => allText.includes(normalizeText(word)));
    if (used.length) compliances.push(`Usa vocabulario de la marca: ${used.slice(0, 4).map((word) => `«${word}»`).join(", ")}.`);
    else raw.push({ severity: "info", category: "glosario", field: "copy", element: "Copy", rule: "Palabras que usamos", ruleSource: "Lineamientos · Identidad verbal", reason: "El texto no usa ninguna palabra del vocabulario de la marca.", recommendation: `Podés sumar ${vocabulary.slice(0, 4).map((word) => `«${word}»`).join(", ")}.` });
  }

  // Redacción básica.
  if (/([!?¡¿])\1{1,}/.test(copy)) raw.push({ severity: "info", category: "redaccion", field: "copy", element: "Signos repetidos", rule: "Redacción clara y sin énfasis exagerado.", ruleSource: "Buenas prácticas de redacción", reason: "Los signos repetidos restan claridad.", recommendation: "Usá un solo signo." });
  const shouting = (copy.match(/\b[\p{Lu}]{5,}\b/gu) || []).filter((word) => !/^[A-Z]{2,6}$/.test(word) || word.length > 6);
  if (shouting.length >= 2) raw.push({ severity: "info", category: "tono", field: "copy", element: `Mayúsculas: ${shouting.slice(0, 3).join(", ")}`, rule: "Tono de la marca", ruleSource: "Lineamientos · Identidad verbal", reason: "Varias palabras en mayúsculas se leen como gritos.", recommendation: "Usá mayúsculas solo para siglas." });

  // Repetición con otros contenidos del mismo cliente.
  const mine = [values.titulo, copy].filter(Boolean).join(" ");
  if (mine.trim()) {
    const close = peers.map((peer) => ({ peer, score: similarity(mine, `${peer.title} ${peer.copy}`) })).filter((item) => item.score >= 0.55).sort((a, b) => b.score - a.score)[0];
    if (close) raw.push({ severity: "warning", category: "repeticion", field: "copy", element: `Parecido con «${close.peer.title}»`, rule: "Cada contenido aporta un mensaje nuevo.", ruleSource: "Contenidos anteriores del cliente", reason: `Comparte el ${Math.round(close.score * 100)} % de las palabras con otro contenido de esta cuenta.`, recommendation: "Cambiá el enfoque o el ángulo para no repetir el mensaje." });
    else if (peers.length) compliances.push("No repite contenidos anteriores de la cuenta.");
  }
  return { findings: raw.map(finding), compliances };
}

export function countFindings(findings: AuditFinding[]): Record<AuditSeverity, number> {
  return { info: findings.filter((item) => item.severity === "info").length, warning: findings.filter((item) => item.severity === "warning").length, critical: findings.filter((item) => item.severity === "critical").length };
}

/* ───────── Registro en la pieza ───────── */
export const AUDITS_FIELD = "auditRuns";
export const EXCEPTIONS_FIELD = "auditExceptions";
export const RESOLUTIONS_FIELD = "auditResolutions";
/** Campos que solo cambian las operaciones de revisión (nunca el formulario). */
export const AUDIT_FIELDS_PROTECTED = ["auditRuns", "auditExceptions", "auditResolutions"];
export function auditRuns(values: Record<string, string | undefined>) { return readArray<AuditRun>(values[AUDITS_FIELD]).filter((run) => run && Array.isArray(run.findings)); }
export function auditExceptions(values: Record<string, string | undefined>) { return readArray<AuditException>(values[EXCEPTIONS_FIELD]); }
export function auditResolutions(values: Record<string, string | undefined>) { return readArray<AuditResolution>(values[RESOLUTIONS_FIELD]); }
/** Agrega una corrida al historial (las anteriores se conservan; solo se recorta a las últimas 40). */
export function withAuditRun(values: Record<string, string>, run: AuditRun) {
  return { ...values, [AUDITS_FIELD]: JSON.stringify([...auditRuns(values), run].slice(-40)) };
}
export function canRegisterException(role: string) {
  return role === "admin" || role === "pm";
}
export function withAuditException(values: Record<string, string>, input: { auditId: string; actor: string; role: string; justification: string; at: string }) {
  if (!canRegisterException(input.role)) throw new Error("Solo un PM o un administrador puede registrar una excepción.");
  const run = auditRuns(values).find((item) => item.id === input.auditId);
  if (!run) throw new Error("La revisión ya no existe.");
  if (run.contentHash !== contentHash(values)) throw new Error("El contenido cambió después de esta revisión. Volvé a revisarlo.");
  const critical = run.findings.filter((item) => item.severity === "critical").map((item) => item.id);
  if (!critical.length) throw new Error("Esta revisión no tiene incumplimientos críticos.");
  if (input.justification.trim().length < 15) throw new Error("Explicá por qué se autoriza la excepción (al menos 15 caracteres).");
  const exception: AuditException = { id: `EXC-${input.at}-${auditExceptions(values).length}`, auditId: run.id, findingIds: critical, at: input.at, actor: input.actor, role: input.role, justification: input.justification.trim() };
  return { values: { ...values, [EXCEPTIONS_FIELD]: JSON.stringify([...auditExceptions(values), exception]) }, exception };
}
export function withAuditResolution(values: Record<string, string>, resolution: AuditResolution) {
  return { ...values, [RESOLUTIONS_FIELD]: JSON.stringify([...auditResolutions(values), resolution].slice(-200)) };
}

export type AuditGate =
  | { status: "missing"; message: string }
  | { status: "stale"; run: AuditRun; message: string }
  | { status: "blocked"; run: AuditRun; critical: AuditFinding[]; message: string }
  | { status: "ok"; run: AuditRun; exception?: AuditException; warnings: AuditFinding[] };
/** ¿Se puede enviar a la próxima etapa de aprobación? Requiere una revisión del contenido vigente. */
export function auditGate(values: Record<string, string | undefined>,revision?:number): AuditGate {
  const run = auditRuns(values).at(-1);
  if (!run) return { status: "missing", message: "Falta comprobar la versión actual antes de enviar." };
  if (revision!==undefined && run.guidelinesRevision!==revision) return {status:"stale",run,message:"Cambió el plan. Al enviar se revisará la versión vigente."};
  if (run.ai?.status==="error")return {status:"stale",run,message:"La revisión quedó incompleta. Volvé a intentarlo antes de enviar."};
  if (run.contentHash !== contentHash(values)) return { status: "stale", run, message: "El contenido cambió después de la última revisión." };
  const critical = run.findings.filter((item) => item.severity === "critical");
  const warnings = run.findings.filter((item) => item.severity === "warning");
  if (!critical.length) return { status: "ok", run, warnings };
  const exception = auditExceptions(values).find((item) => item.auditId === run.id && critical.every((finding) => item.findingIds.includes(finding.id)));
  if (exception) return { status: "ok", run, exception, warnings };
  return { status: "blocked", run, critical, message: `${critical.length} ${critical.length === 1 ? "incumplimiento crítico bloquea" : "incumplimientos críticos bloquean"} el envío.` };
}
/** Acciones que envían el contenido a una etapa de aprobación y por eso pasan por la revisión. */
export const AUDITED_ACTIONS = ["submit", "resubmit", "approve-internal"] as const;
export function actionNeedsAudit(action: string, designReview: boolean) {
  return (AUDITED_ACTIONS as readonly string[]).includes(action) && !(action === "resubmit" && designReview);
}

/** Une la corrida de reglas con lo que devolvió la IA (si participó), sin duplicar observaciones. */
export function buildAuditRun(input: { id: string; at: string; actor: string; contentVersion: string; values: Record<string, string>; guidelinesRevision: number; rules: { findings: AuditFinding[]; compliances: string[] }; ai: AuditAiInfo; aiFindings?: AuditFinding[]; aiCompliances?: string[] }): AuditRun {
  const aiFindings = (input.aiFindings || []).filter((item) => !input.rules.findings.some((rule) => rule.severity===item.severity && rule.field === item.field && normalizeText(rule.element) === normalizeText(item.element)));
  const findings = [...input.rules.findings, ...aiFindings];
  return {
    id: input.id, at: input.at, actor: input.actor, contentVersion: input.contentVersion, contentHash: contentHash(input.values), guidelinesRevision: input.guidelinesRevision,
    engines: input.ai.status === "ok" ? ["reglas", "ia"] : ["reglas"], ai: input.ai, findings, compliances: [...input.rules.compliances, ...(input.aiCompliances || [])], counts: countFindings(findings),
  };
}
