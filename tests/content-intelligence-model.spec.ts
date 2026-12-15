import { test, expect } from "@playwright/test";
import { CHANNEL_FORMATS, channelProblems, channelValues, compatibleFormats, normalizeFormat, pieceChannels, pieceFormats } from "../app/v2/os/modules/content-channels";
import { actionNeedsAudit, auditGate, buildAuditRun, contentHash, runRuleAudit, withAuditException, withAuditRun, type AuditGuidelines } from "../app/v2/os/modules/content-audit";
import { decideLearning, EMPTY_GUIDELINES, effectiveGuidelines, stageAssignments, stageOwnerValues, updateGuidelines, type ContentLearning } from "../app/v2/os/modules/content-guidelines-model";
import { baseWireframe, cleanWireframe } from "../app/v2/os/modules/content-wireframe";
import { contentTaskOwner, stageIdForState, stageOwnersOf } from "../app/v2/os/modules/content-workflow";
import { validateContentAiRequest } from "../lib/content-ai/request";
import { buildContentPrompt } from "../lib/content-ai/prompts";
import { projectPortalContent } from "../app/v2/os/portal/portal-model";
import type { ModuleRecord } from "../app/v2/os/modules/types";

const GUIDE: AuditGuidelines = { forbiddenWords: ["gratis"], avoidExpressions: ["lo mejor del mercado"], allowedWords: ["socios"], writingRules: [], fichaAvoid: [], fichaUse: [], donts: [] };
const piece = (extra: Record<string, string> = {}) => ({ titulo: "Tres pasos", eje: "EJE-1", idea: "Mostrar el proceso", copy: "Conocé cómo trabajamos con nuestros socios.", ...channelValues(["Instagram"], { Instagram: "Carrusel" }), ...extra });

test("canales: formatos dinámicos, multicanal, incompatibles y nombres anteriores", () => {
  expect(compatibleFormats("Instagram")).toEqual(["Post", "Carrusel", "Reel", "Historia"]);
  expect(compatibleFormats("Facebook")).toEqual(["Publicación", "Carrusel", "Reel"]);
  expect(compatibleFormats("LinkedIn")).toEqual(["Publicación", "Carrusel", "Video"]);
  expect(compatibleFormats("TikTok")).toEqual(["Video"]);
  expect(compatibleFormats("YouTube")).toEqual(["Video", "Video corto"]);
  expect(channelProblems([], {})[0].kind).toBe("none");
  expect(channelProblems(["TikTok"], { TikTok: "Carrusel" })[0].kind).toBe("incompatible");
  expect(channelProblems(["Instagram", "LinkedIn"], { Instagram: "Reel" })).toEqual([expect.objectContaining({ channel: "LinkedIn", kind: "missing" })]);
  const values = channelValues(["Instagram", "LinkedIn"], { Instagram: "Reel", LinkedIn: "Video", TikTok: "Video" });
  expect(values.canal).toBe("Instagram");
  expect(pieceChannels(values)).toEqual(["Instagram", "LinkedIn"]);
  expect(pieceFormats(values)).toEqual({ Instagram: "Reel", LinkedIn: "Video" });
  // Registro anterior de un solo canal con un nombre de formato que ya no existe.
  expect(pieceFormats({ canal: "LinkedIn", formato: "Post estático" })).toEqual({ LinkedIn: "Publicación" });
  expect(normalizeFormat("TikTok", "Reel")).toBe("Video");
  for (const [channel, formats] of Object.entries(CHANNEL_FORMATS)) for (const format of formats) expect(channelProblems([channel], { [channel]: format })).toEqual([]);
});

test("revisión: crítico bloquea, excepción solo PM/admin con contenido vigente, cambios invalidan la revisión", () => {
  const values = piece({ copy: "Es gratis y lo mejor del mercado!!!" });
  const rules = runRuleAudit({ values, guidelines: GUIDE, peers: [] });
  const critical = rules.findings.filter((item) => item.severity === "critical");
  expect(critical.some((item) => /gratis/i.test(item.element))).toBe(true);
  expect(rules.findings.some((item) => item.severity === "warning" && /mejor del mercado/i.test(item.element))).toBe(true);
  for (const finding of rules.findings) for (const key of ["element", "rule", "reason", "recommendation"] as const) expect(finding[key].length).toBeGreaterThan(0);
  expect(auditGate(values).status).toBe("missing");
  const run = buildAuditRun({ id: "AUD-1", at: "2026-12-11T10:00:00Z", actor: "Content", contentVersion: "Propuesta v1", values, guidelinesRevision: 1, rules, ai: { status: "no-configurada" } });
  expect(run.engines).toEqual(["reglas"]);
  const audited = withAuditRun(values, run);
  expect(auditGate(audited).status).toBe("blocked");
  expect(() => withAuditException(audited, { auditId: "AUD-1", actor: "Content", role: "content", justification: "El cliente lo pidió por escrito", at: "x" })).toThrow(/PM o un administrador/);
  expect(() => withAuditException(audited, { auditId: "AUD-1", actor: "PM", role: "pm", justification: "corto", at: "x" })).toThrow(/15 caracteres/);
  const excepted = withAuditException(audited, { auditId: "AUD-1", actor: "PM", role: "pm", justification: "El cliente lo pidió por escrito para esta promo", at: "2026-12-11T10:05:00Z" });
  expect(auditGate(excepted.values)).toMatchObject({ status: "ok", exception: { actor: "PM" } });
  // Cambiar el copy invalida la revisión y la excepción.
  expect(auditGate({ ...excepted.values, copy: "Otro texto" }).status).toBe("stale");
  expect(contentHash(values)).not.toBe(contentHash({ ...values, copy: "Otro" }));
  const clean = piece();
  const ok = withAuditRun(clean, buildAuditRun({ id: "AUD-2", at: "t", actor: "c", contentVersion: "v1", values: clean, guidelinesRevision: 1, rules: runRuleAudit({ values: clean, guidelines: GUIDE, peers: [] }), ai: { status: "no-configurada" } }));
  expect(auditGate(ok).status).toBe("ok");
  expect(actionNeedsAudit("submit", false)).toBe(true);
  expect(actionNeedsAudit("approve-preliminary", false)).toBe(false);
  expect(actionNeedsAudit("resubmit", true)).toBe(false);
});

test("copy por red: revisa variantes activas, deduplica observaciones y conserva revisiones anteriores", () => {
  const values = piece({ ...channelValues(["Facebook", "Instagram", "LinkedIn"], { Facebook: "Publicación", Instagram: "Carrusel", LinkedIn: "Video" }), copy: "socios ".repeat(340) });
  const same = { ...values, copysPorCanal: JSON.stringify({ Instagram: values.copy, TikTok: "gratis" }) };
  expect(contentHash(same)).toBe(contentHash(values));
  const variant = { ...values, copysPorCanal: JSON.stringify({ Instagram: "Todo gratis", LinkedIn: "Todo gratis" }) };
  expect(contentHash(variant)).not.toBe(contentHash(values));
  const result = runRuleAudit({ values: variant, guidelines: GUIDE, peers: [] });
  const critical = result.findings.filter((item) => item.severity === "critical");
  // Solo Instagram y LinkedIn usan el término. Facebook admite el texto largo.
  expect(critical).toHaveLength(1);
  expect(critical[0].element).toMatch(/gratis.*Instagram.*LinkedIn/);
  expect(result.compliances).not.toContain("No usa palabras prohibidas.");
  const missing = runRuleAudit({ values: { ...variant, idea: "", copysPorCanal: JSON.stringify({ Instagram: "", LinkedIn: "socios" }) }, guidelines: GUIDE, peers: [] });
  expect(missing.findings.filter((item) => item.field === "idea")).toHaveLength(1);
  expect(missing.findings.some((item) => item.field === "copy" && item.severity === "critical" && item.element.includes("Instagram"))).toBe(true);
  expect(new Set(missing.findings.map((item) => item.id)).size).toBe(missing.findings.length);
});

test("portal: el cliente solo ve textos y formatos por red de la propuesta compartida", () => {
  const shared = piece({ ...channelValues(["Instagram", "Facebook"], { Instagram: "Carrusel", Facebook: "Reel" }), copysPorCanal: JSON.stringify({ Facebook: "Texto compartido", TikTok: "Oculto" }) });
  const record: ModuleRecord = {
    id: "P", client: "aca", module: "contenidos", collection: "piezas", source: "manual", user: "x", createdAt: "t", updatedAt: "t", history: [],
    values: { ...shared, estado: "Ajustes", clientSnapshot: JSON.stringify(shared), copysPorCanal: JSON.stringify({ Facebook: "Borrador interno" }) },
  };
  const portal = projectPortalContent(record, "aca");
  expect(portal?.variants).toEqual([
    { channel: "Instagram", format: "Carrusel", copy: shared.copy },
    { channel: "Facebook", format: "Reel", copy: "Texto compartido" },
  ]);
  expect(JSON.stringify(portal)).not.toMatch(/Borrador interno|Oculto/);
  expect(projectPortalContent(record, "epsa")).toBeNull();
});

test("revisión: detecta repetición con otro contenido y canal o formato incompatible", () => {
  const values = piece();
  const repeated = runRuleAudit({ values, guidelines: GUIDE, peers: [{ id: "P2", title: "Otro", copy: values.copy }] });
  expect(repeated.findings.some((item) => item.category === "repeticion")).toBe(true);
  const wrong = runRuleAudit({ values: { ...values, ...channelValues(["TikTok"], { TikTok: "Carrusel" }) }, guidelines: GUIDE, peers: [] });
  expect(wrong.findings.some((item) => item.category === "canal-formato" && item.severity === "critical")).toBe(true);
});

test("lineamientos: revisión con historial, origen de valores, responsables por etapa y aprendizajes con aprobación", () => {
  const doc = updateGuidelines(EMPTY_GUIDELINES, { values: { tone: "Cercano", forbiddenWords: "gratis" }, stages: { cliente: { owner: "Cliente · Ana", validators: "Marketing, Legales" } } }, "PM", "2026-12-11T10:00:00Z");
  expect(doc.revision).toBe(1);
  expect(doc.history[0].fields).toEqual(expect.arrayContaining(["Tono", "Palabras prohibidas", "Etapa «Aprobación del cliente»"]));
  expect(updateGuidelines(doc, { values: { tone: "Cercano" } }, "PM", "t")).toBe(doc);
  expect(() => updateGuidelines(doc, { values: { inventado: "x" } }, "PM", "t")).toThrow();
  const effective = effectiveGuidelines(doc, { tone: { value: "Formal", origin: "notas" }, audience: { value: "Socios", origin: "plan" } });
  expect(effective.tone).toEqual({ value: "Cercano", origin: "lineamientos" });
  expect(effective.audience).toEqual({ value: "Socios", origin: "plan" });
  const assignments = stageAssignments(doc, { content: "Lucía", pm: "Valentina", designer: "Tomás", client: "Cliente · EPSA" });
  expect(assignments.cliente).toMatchObject({ owner: "Cliente · Ana", validators: ["Marketing", "Legales"], configured: true });
  expect(assignments.redaccion).toMatchObject({ owner: "Lucía", configured: false });
  const owners = stageOwnerValues(assignments);
  expect(JSON.parse(owners.stageOwners)).toEqual({ cliente: "Cliente · Ana" });
  expect(owners.clienteResponsable).toBe("Ana");
  const record: ModuleRecord = { id: "P", client: "epsa", module: "contenidos", collection: "piezas", source: "manual", user: "x", createdAt: "t", updatedAt: "t", history: [], values: { estado: "Revisión preliminar del cliente", ...owners } };
  expect(stageOwnersOf(record.values).cliente).toBe("Cliente · Ana");
  expect(contentTaskOwner(record, "Revisión preliminar del cliente")).toBe("Cliente · Ana");
  expect(stageIdForState("Ajustes", "Aprobación final del cliente")).toBe("diseno");
  expect(stageIdForState("Ajustes", "Revisión interna de producción")).toBe("redaccion");
  const learning: ContentLearning = { id: "L1", at: "t", actor: "Content", kind: "lineamiento", text: "Evitar «barato»", status: "pendiente" };
  expect(() => decideLearning([learning], "L1", "aprobado", "Content", "content", "t")).toThrow(/PM o un administrador/);
  const approved = decideLearning([learning], "L1", "aprobado", "PM", "pm", "t");
  expect(approved[0].status).toBe("aprobado");
  expect(() => decideLearning(approved, "L1", "descartado", "PM", "pm", "t")).toThrow(/ya tiene una decisión/);
});

test("wireframe: estructura por formato y límites", () => {
  const values = { titulo: "Tres pasos", idea: "Mostrar el proceso", copy: "Paso uno.\nPaso dos.\nPaso tres." };
  const at = "2026-12-11T10:00:00Z";
  expect(baseWireframe({ values, channel: "Instagram", format: "Post", visual: {}, at, by: "c" })).toMatchObject({ shape: "single", aspect: "4:5", frames: [expect.objectContaining({ kind: "imagen" })] });
  const carousel = baseWireframe({ values, channel: "Instagram", format: "Carrusel", visual: { photoStyle: "Luz natural" }, at, by: "c" });
  expect(carousel.shape).toBe("carousel");
  expect(carousel.frames.length).toBeGreaterThanOrEqual(3);
  expect(carousel.frames[0].visual).toContain("Luz natural");
  expect(baseWireframe({ values, channel: "Instagram", format: "Historia", visual: {}, at, by: "c" })).toMatchObject({ shape: "story", aspect: "9:16" });
  const reel = baseWireframe({ values, channel: "TikTok", format: "Video", visual: {}, at, by: "c" });
  expect(reel.shape).toBe("video");
  expect(reel.frames.every((frame) => frame.kind === "escena" && frame.duration)).toBe(true);
  expect(() => cleanWireframe({ ...reel, frames: [] })).toThrow();
  expect(cleanWireframe({ ...reel, frames: reel.frames.map((frame) => ({ ...frame, text: "x".repeat(900) })) }).frames[0].text).toHaveLength(400);
});

test("IA: el pedido se valida y no admite contexto de otro cliente", () => {
  const body = {
    clientSlug: "epsa", clientName: "EPSA",
    piece: { id: "P1", clientSlug: "epsa", title: "Tres pasos", axis: "", idea: "Idea", copy: "Copy", channels: ["Instagram"], formats: { Instagram: "Post" }, state: "Borrador", version: "v1" },
    guidelines: { clientSlug: "epsa", revision: 1, values: { tone: "Cercano" } },
    peers: [{ clientSlug: "epsa", id: "P1", title: "Mismo", copy: "Copy" }, { clientSlug: "epsa", id: "P2", title: "Otro", copy: "Otro copy" }],
  };
  const ok = validateContentAiRequest("improve", body);
  const variants = { ...body.piece, channels: Object.keys(CHANNEL_FORMATS), copies: { Facebook: "Versión para Facebook" } };
  const audit = validateContentAiRequest("audit", { ...body, piece: variants });
  expect(buildContentPrompt("audit", audit.input).user).toContain("Versión para Facebook");
  expect(() => validateContentAiRequest("audit", { ...body, piece: { ...body.piece, copies: variants.copies } })).toThrow();
  expect(ok.input.peers.map((item) => item.id)).toEqual(["P2"]);
  expect(() => validateContentAiRequest("improve", { ...body, peers: [{ clientSlug: "aca", id: "X", title: "Ajeno", copy: "Ajeno" }] })).toThrow(/otro cliente|cliente/i);
  expect(() => validateContentAiRequest("improve", { ...body, guidelines: { ...body.guidelines, clientSlug: "aca" } })).toThrow();
  expect(() => validateContentAiRequest("borrar", body)).toThrow();
  expect(() => validateContentAiRequest("wireframe", body)).toThrow();
  expect(() => validateContentAiRequest("improve", { ...body, piece: { ...body.piece, copy: "", idea: "" } })).toThrow();
});
