import { checkProductionTasks } from "../lib/content-workspace/production-guard";
import { test, expect } from "@playwright/test";
import { operationalRole, teamKey, updateTeam } from "../lib/content-workspace/production-team";
import {
  changeMonth,
  dayAfter,
  indexProduction,
  monthKey,
  productionAlerts,
  checkDates,
  approvedMonth,
} from "../app/v2/os/modules/production";
import {
  getContentActions,
  applyContentAction,
  clientDraft,
  canUploadOriginal,
  type ContentRole,
} from "../app/v2/os/modules/content-workflow";
import { changeDocument, records, piecesKey, guideKey } from "../lib/content-workspace/model";
import { productionPrompt, parseProductionResult } from "../lib/content-workspace/production-ai";
import { projectPortalContent } from "../app/v2/os/portal/portal-model";
import type { ModuleRecord } from "../app/v2/os/modules/types";
import { productionAssistantAllowed } from "../lib/client-profile/strategy";

const at = "2026-12-18T20:00:00.000Z",
  month = "2027-01",
  slug = "taller";
const first = changeMonth(undefined, { action: "create", month, due: "2026-12-20" }, slug, "pm", "Paz", at);
const ready = changeMonth(
  first,
  { action: "present", month, topics: "Fibras · Cómo elegir" },
  slug,
  "content",
  "Ana",
  at,
);
const signed = changeMonth(ready, { action: "approve", month }, slug, "content", "Ana", at);
const doc = { [monthKey]: [signed] };
const v = {
  titulo: "Fibras",
  estado: "Borrador",
  copy: "Copy del taller",
  idea: "Cómo elegir",
  eje: "eje",
  canal: "Instagram",
  formato: "Carrusel",
  calendario: signed.id,
  fecha: "2027-01-15",
};
const piece: ModuleRecord = {
  id: "p1",
  client: slug,
  source: "manual",
  module: "contenidos",
  collection: "piezas",
  createdAt: at,
  updatedAt: at,
  user: "Ana",
  values: v,
  history: [{ at, user: "Ana", text: "Creó la pieza" }],
};
const add = (item: ModuleRecord, role: ContentRole = "content", cal = signed) =>
  changeDocument({ [monthKey]: [cal] }, { revision: 1, changes: { [piecesKey]: [item] } }, slug, role, "Ana");
const pass = (prev: ModuleRecord, next: ModuleRecord, role: ContentRole) =>
  changeDocument(
    { ...doc, [piecesKey]: [prev] },
    { revision: 2, changes: { [piecesKey]: [next] } },
    slug,
    role,
    "Ana",
  );
const state = (estado: string, fields: Record<string, string> = {}): ModuleRecord => ({
  ...piece,
  values: { ...v, estado, ...fields },
});
test("Mes único, solo el PM abre, solo el CM presenta y registra la decisión del cliente", () => {
  expect(() =>
    changeMonth(undefined, { action: "create", month, due: "2026-12-20" }, slug, "content", "Ana", at),
  ).toThrow();
  expect(() => changeMonth(first, { action: "approve", month }, slug, "content", "Ana", at)).toThrow();
  expect(() => changeMonth(ready, { action: "approve", month }, slug, "pm", "Ana", at)).toThrow();
  expect(() =>
    changeMonth(signed, { action: "save", month, topics: "otra" }, slug, "content", "Ana", at),
  ).toThrow();
  expect(() =>
    changeMonth(ready, { action: "adjust", month, feedback: " " }, slug, "content", "Ana", at),
  ).toThrow();
  expect(approvedMonth([signed], "2027-01-30")).toEqual(signed);
  expect(approvedMonth([signed], "2027-02-30")).toBeUndefined();
  const send = (calendars: ModuleRecord[]) =>
    changeDocument(
      { [monthKey]: [first] },
      { revision: 1, changes: { [monthKey]: calendars } },
      slug,
      "content",
      "Ana",
    );
  expect(() => send([])).toThrow();
  expect(() => send([signed])).toThrow();
  expect(() => send([ready, ready])).toThrow();
  expect(() => send([{ ...ready, values: { ...ready.values, vence: "2028-01-01" } }])).toThrow();
  expect(records(send([ready]).document, monthKey)).toEqual([ready]);
});
test("Servidor rechaza publicaciones fuera del mes, alta por otro rol, ediciones de calendario, fechas o entregas falsas", () => {
  expect(() => add(piece, "content", ready)).toThrow();
  expect(() => add(piece, "pm")).toThrow();
  expect(() => add(state("Borrador", { calendario: "" }))).toThrow();
  expect(() => add(state("Borrador", { fecha: "2027-02-15" }))).toThrow();
  expect(() => add(state("Borrador", { finalApprovedAt: at }))).toThrow();
  expect(() => add(state("Borrador", { clientSnapshot: "texto" }))).toThrow();
  expect(() => add(state("Borrador", { inicioMaximo: "2027-01-01" }))).toThrow();
  expect(add(piece).document[piecesKey]).toHaveLength(1);
  const edit = (patch: Record<string, string>) => ({
    ...piece,
    history: [{ at, user: "Ana", text: "editó" }, ...piece.history],
    values: { ...v, ...patch },
  });
  expect(() => pass(piece, edit({ calendario: "" }), "content")).toThrow();
  expect(() => pass(piece, edit({ copy: "otro" }), "pm")).toThrow();
  expect(() => pass(piece, edit({ archivoDiseno: "https://example.org" }), "designer")).toThrow();
  const dates = edit({ inicioMaximo: "2027-01-01", finalMaximo: "2027-01-12" });
  expect(() => pass(piece, dates, "content")).toThrow();
  expect(pass(piece, dates, "pm").document[piecesKey]).toEqual([dates]);
  expect(() => checkDates("2027-01-12", "2027-01-11", v.fecha)).toThrow();
  expect(() => checkDates("2027-01-12", "2027-01-18", v.fecha)).toThrow();
});
test("Información y aprobaciones externas las registra el CM sin filtrar las notas privadas", () => {
  const waiting = applyContentAction(piece, "request-information", {
    actor: "Ana",
    role: "content",
    at,
    comment: "Nota privada",
  });
  expect(waiting.values.infoHasta).toBe("2026-12-23");
  expect(dayAfter("2027-01-30", 3, true)).toBe("2027-02-03");
  expect(waiting.values.clientSnapshot).not.toContain("privada");
  expect(projectPortalContent(waiting, slug)).toBeNull();
  expect(clientDraft({ ...v, preGuion: "secreto", preIndicaciones: "privada" })).not.toMatch(/secreto|privada/);
  expect(getContentActions(waiting, "client")).toEqual([]);
  expect(pass(piece, waiting, "content").document[piecesKey]).toEqual([waiting]);
  const back = applyContentAction(waiting, "provide-information", {
    actor: "Ana",
    role: "content",
    at,
    comment: "Teníamos el dato",
  });
  expect(back.values.estado).toBe("Borrador");
  expect(() => pass(waiting, back, "pm")).toThrow();
  const forged = { ...back, values: { ...back.values, clientSnapshot: "alterado" } };
  expect(() => pass(waiting, forged, "content")).toThrow();
});
test("El CM valida producción, aunque el PM fue notificado. Diseño corrige y entrega otra versión", () => {
  const design = state("Producción de diseño", { preIndicaciones: "nota privada" });
  expect(canUploadOriginal(design, "designer")).toBeTruthy();
  expect(canUploadOriginal(design, "pm")).toBeFalsy();
  expect(() => applyContentAction(design, "deliver-design", { actor: "Ana", role: "content", at })).toThrow();
  const review = applyContentAction(design, "deliver-design", {
    actor: "Ana",
    role: "designer",
    at,
    patch: { archivoDiseno: "https://example.org/a", version: "v1" },
  });
  expect(pass(design, review, "designer").document[piecesKey]).toEqual([review]);
  expect(getContentActions(review, "pm")).toEqual([]);
  const final = applyContentAction(review, "approve-design", { actor: "Ana", role: "content", at });
  expect(() => pass(review, final, "pm")).toThrow();
  expect(() => pass(review, final, "designer")).toThrow();
  expect(pass(review, final, "content").document[piecesKey]).toEqual([final]);
  expect(final.values.clientSnapshot).not.toContain("privada");
  const adjustments = applyContentAction(final, "request-changes", {
    actor: "Ana",
    role: "content",
    comment: "Contraste",
    at,
  });
  expect(getContentActions(adjustments, "designer").map((a) => a.id)).toEqual(["resubmit"]);
  const again = applyContentAction(adjustments, "resubmit", {
    actor: "Ana",
    role: "designer",
    at,
    patch: { archivoDiseno: "https://example.org/b" },
  });
  expect(again.values.estado).toBe("Revisión interna del diseño");
  expect(again.values.version).toBe("v2");
  expect(again.values.primeraEntrega).toBe(at);
});
test("Campana por rol y por plazo, sin duplicar notificaciones de tareas y sin alertar un borrador al crearlo", () => {
  const alerts = (status: string, day: string, more: Record<string, string> = {}) =>
    productionAlerts(
      indexProduction(
        [],
        [state(status, { inicioMaximo: "2027-01-06", finalMaximo: "2027-01-09", ...more })],
      )[0],
      day,
    ).map((a) => [a.code, a.roles]);
  expect(alerts("Borrador", "2027-01-05")).toEqual([]);
  expect(alerts("Información del cliente", "2027-01-06")).toEqual([["start", ["pm", "content"]]]);
  expect(alerts("Borrador", "2027-01-09")).toHaveLength(2);
  expect(alerts("Producción de diseño", "2027-01-09")).toEqual([
    ["produce", ["designer"]],
    ["end", ["pm", "content", "designer"]],
  ]);
  expect(alerts("Revisión interna del diseño", "2027-01-13")).toEqual([["review", ["pm", "content"]]]);
  expect(
    alerts("Ajustes", "2027-01-13", { primeraEntrega: at, returnState: "Revisión interna del diseño" }),
  ).toEqual([["produce", ["designer"]]]);
  expect(alerts("Aprobación final del cliente", "2027-01-13")).toEqual([]);
  expect(alerts("Aprobado", "2027-01-14")).toEqual([["publish", ["pm"]]]);
  expect(alerts("Programado", "2027-02-01")).toEqual([]);
  for (const c of [first, ready, signed]) {
    const list = productionAlerts(indexProduction([c], [])[0]);
    expect(list.map((a) => a.roles)).toEqual(c === first ? [["content"]] : c === ready ? [["pm"]] : []);
  }
});
test("Asistencia acotada a etapa y cuenta. La propuesta nunca controla la aprobación", () => {
  const data = {
    ...doc,
    [piecesKey]: [
      state("Producción de diseño", {
        preIndicaciones: "encuadre",
        extra: "secreto",
        archivoDiseno: "https://externo.test",
      }),
    ],
    [guideKey]: { revision: 1, values: { tone: "amable", secreto: "privado" }, stages: {} },
  };
  const input = { task: "note" as const, id: "p1", notes: "dudas", revision: 1, guidelines: true };
  const args = productionPrompt(input, data, slug, "designer");
  expect(args.user).toContain("encuadre");
  expect(args.user).toContain("amable");
  expect(args.user).not.toMatch(/privado|secreto|externo/);
  expect(productionPrompt({ ...input, guidelines: false }, data, slug, "designer").user).not.toContain(
    "amable",
  );
  expect(() => productionPrompt(input, data, "otra", "designer")).toThrow();
  expect(() => productionPrompt(input, data, slug, "pm")).toThrow();
  expect(() => productionPrompt({ ...input, task: "dates" }, data, slug, "designer")).toThrow();
  expect(productionPrompt({ ...input, task: "dates" }, data, slug, "pm").system).toContain("inicio");
  expect(() => parseProductionResult("note", { texto: "todo bien", estado: "Aprobado" })).toThrow();
  expect(() =>
    parseProductionResult("dates", { texto: "bien", inicio: "2027-01-15", fin: "2027-01-16" }, v.fecha),
  ).toThrow();
  expect(parseProductionResult("brief", { texto: "Arte", guion: "escenas" })).toEqual({
    texto: "Arte",
    guion: "escenas",
  });
  expect(() =>
    productionPrompt(
      { ...input, id: first.id, task: "topics", guidelines: false, notes: "" },
      { [monthKey]: [first] },
      slug,
      "content",
    ),
  ).toThrow("EMPTY");
  expect(
    productionPrompt({ ...input, id: first.id, task: "topics" }, { [monthKey]: [first] }, slug, "content")
      .system,
  ).toContain("temas");
  expect(
    productionAssistantAllowed(null, {
      org: "u",
      id: "a",
      slug: "aca",
      name: "ACA",
      edit: true,
      manage: false,
      contentActive: true,
      acaPilot: null,
    }),
  ).toBeFalsy();
});

test("Los roles de una cuenta no cambian el acceso general ni sobreviven a un cambio de membresía", () => {
  const editor = "b6564f25-21c4-4ccb-94ba-8f3d7039e211",
    admin = "87058414-3ce2-4282-bdc1-7aa654648bb1";
  const member = { id: editor, base: "content" as const };
  const assignments = updateTeam(undefined, member, "pm", admin);
  expect(operationalRole("content", editor, assignments)).toBe("pm");
  expect(operationalRole("content", editor, undefined)).toBe("content");
  expect(operationalRole("content", admin, assignments)).toBe("content");
  for (const role of ["admin", "client", "designer", "viewer"])
    expect(operationalRole(role, editor, assignments)).toBe(role);
  expect(updateTeam(assignments, member, null, admin)).toEqual({});
  expect(() =>
    changeDocument({}, { revision: 0, changes: { [teamKey]: assignments } }, slug, "content", "Ana"),
  ).toThrow();
  expect(() =>
    changeDocument({}, { revision: 0, changes: { [teamKey]: assignments } }, slug, "admin", "Ana"),
  ).toThrow();
});

test("Cada pieza mantiene la tarea de su etapa hasta el cierre registrado por el CM", () => {
  const draft = state("Borrador", { tareaId: "t1" });
  const task = {
    id: "t1",
    clientSlug: slug,
    owner: "CM",
    status: "Por hacer",
    workItem: { id: piece.id, collection: "piezas" },
    workflow: { kind: "content", stage: "Borrador" },
  };
  const previous = { tasks: [task] };
  const withTask = (delta: Record<string, unknown>) =>
    checkProductionTasks([draft], previous, { tasks: [{ ...task, ...delta }] });
  expect(() => withTask({})).not.toThrow();
  expect(() => withTask({ owner: "Otra persona" })).toThrow();
  expect(() => withTask({ status: "Hecho", completedAt: at })).toThrow();
  expect(() => withTask({ archivedAt: at })).toThrow();
  expect(() => withTask({ clientSlug: "otro" })).toThrow();
  expect(() => withTask({ workflow: { kind: "content", stage: "Programado" } })).toThrow();
  expect(() => checkProductionTasks([draft], previous, { tasks: [] })).toThrow();
  expect(() => checkProductionTasks([draft], previous, { tasks: [task, { ...task, id: "t2" }] })).toThrow();
  const scheduled = state("Programado", { tareaId: "t2" });
  const closed = { ...task, status: "Hecho", completedAt: at };
  expect(() =>
    checkProductionTasks([scheduled], previous, {
      tasks: [closed, { ...closed, id: "t2", workflow: { kind: "content", stage: "Programado" } }],
    }),
  ).not.toThrow();
});
test("Al corregir un borrador el CM no puede saltar datos obligatorios ni adjuntar un diseño como entrega", () => {
  const from = state("Ajustes", { returnState: "Revisión interna de producción" });
  const ctx = {
    actor: "Ana",
    role: "content" as const,
    at,
    patch: { archivoDiseno: "https://example.org/a", version: "v2" },
  };
  expect(() => applyContentAction({ ...from, values: { ...from.values, eje: "" } }, "resubmit", ctx)).toThrow();
  const resubmitted = applyContentAction(from, "resubmit", ctx);
  expect(resubmitted.values.archivoDiseno).toBeUndefined();
  expect(resubmitted.values.estado).toBe("Revisión interna de producción");
});
