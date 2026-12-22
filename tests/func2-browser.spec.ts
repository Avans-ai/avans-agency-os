import { openCurrentStage } from "./content-validation-helpers";
import { readFileSync } from "node:fs";
import { test, expect, type Page } from "@playwright/test";
import { osClients } from "../app/v2/os/os-data";
import type { ModuleRecord } from "../app/v2/os/modules/types";
import { buildContentTask } from "../app/v2/os/workflow-tasks";
import { dueSortKey } from "../app/v2/os/procedures-periodic";

test.use({ actionTimeout: 15000 });
const KEY = "avans-os:preview:v1:";

function errorsOf(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}
async function setRole(page: Page, label: string) {
  await page.getByRole("button", { name: /^Perfil:/ }).click();
  await page.getByRole("group", { name: "Rol simulado" }).getByRole("button", { name: label, exact: true }).click();
  await page.getByRole("button", { name: /^Perfil:/ }).click();
}
async function workspace(page: Page) {
  return page.evaluate((prefix) => JSON.parse(localStorage.getItem(`${prefix}workspace`) || "null")?.value, KEY);
}
async function noOverflow(page: Page) {
  for (const width of [1440, 1280, 820, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `overflow at ${width}`).toBe(true);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
}

test("tasks: grouped by person by default, by module, list sorted by priority or due date; choice remembered per viewer", async ({ page }) => {
  const errors = errorsOf(page);
  await page.goto("/v2/clientes/epsa/tareas");
  const views = page.getByRole("group", { name: "Ver tareas" });
  await expect(views.getByRole("button", { name: "Por rol / persona" })).toHaveAttribute("aria-pressed", "true");
  const byPerson = page.getByRole("list", { name: "Tareas de EPSA / Line Up por rol y persona" });
  const lucia = byPerson.getByRole("listitem", { name: /^Lucía Benítez · \d+ abiertas/ });
  await expect(lucia).toContainText("Contenidos");
  await expect(lucia.locator('[data-task-id="T-144"]')).toHaveCount(1);
  await expect(byPerson.getByRole("listitem", { name: /^Martín Ledesma/ }).locator('[data-task-id="T-143"]')).toHaveCount(1);

  await views.getByRole("button", { name: "Por módulo" }).click();
  const byModule = page.getByRole("list", { name: "Tareas de EPSA / Line Up por módulo" });
  await expect(byModule.getByRole("listitem", { name: /^Contenidos · / }).locator('[data-task-id="T-144"]')).toHaveCount(1);
  await expect(byModule.getByRole("listitem", { name: /^Publicidad digital · / }).locator('[data-task-id="T-143"]')).toHaveCount(1);
  await expect(byModule.getByRole("link", { name: "Abrir tareas de Contenidos" })).toHaveAttribute("href", /\/v2\/clientes\/epsa\/tareas\?modulo=contenidos/);
  await page.reload();
  await expect(page.getByRole("group", { name: "Ver tareas" }).getByRole("button", { name: "Por módulo" })).toHaveAttribute("aria-pressed", "true");

  await page.getByRole("group", { name: "Ver tareas" }).getByRole("button", { name: "Lista", exact: true }).click();
  const table = page.getByRole("table", { name: "Tareas de EPSA / Line Up" });
  const store = await workspace(page);
  const byId = new Map<string, { prio: string; due: string; status: string }>(store.tasks.map((task: { id: string; prio: string; due: string; status: string }) => [task.id, task]));
  const order = async () => (await table.locator("tbody tr").evaluateAll((rows) => rows.map((row) => row.getAttribute("data-task-id")!))).map((id) => byId.get(id)!);
  const rank = { Alta: 0, Media: 1, Baja: 2 } as Record<string, number>;
  const byPrio = (await order()).filter((task) => task.status !== "Hecho").map((task) => rank[task.prio]);
  expect(byPrio).toEqual([...byPrio].sort((a, b) => a - b));
  await page.getByLabel("Ordenar por").selectOption("fecha");
  await expect.poll(async () => { const due = (await order()).filter((task) => task.status !== "Hecho").map((task) => dueSortKey(task.due)); return due.join() === [...due].sort().join(); }).toBe(true);
  await page.reload();
  await expect(page.getByLabel("Ordenar por")).toHaveValue("fecha");

  // Otro perfil (vista simulada) tiene su propia elección: arranca agrupado por persona.
  await setRole(page, "Content Manager");
  await expect(page.getByRole("group", { name: "Ver tareas" }).getByRole("button", { name: "Por rol / persona" })).toHaveAttribute("aria-pressed", "true");
  await noOverflow(page);
  expect(errors).toEqual([]);
});

test("client tasks keep the task list and blockers without the periodic generator", async ({ page }) => {
  for (const slug of ["aca", "epsa"]) {
    await page.goto(`/v2/clientes/${slug}/tareas`);
    await expect(page.getByRole("region", { name: "Tareas de la cuenta" })).toBeVisible();
    await expect(page.getByRole("region", { name: /^Bloqueos ·/ })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Procedimientos periódicos" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Generar tareas periódicas" })).toHaveCount(0);
  }
});

test("Lineamientos open the editor in the Plan de Marketing and previous notes are preserved and proposable", async ({ page }) => {
  const errors = errorsOf(page);
  await page.goto("/v2");
  await expect.poll(async () => Boolean(await workspace(page))).toBe(true);
  const notes = { values: { tono: "Cercano QA y sin tecnicismos", donts: "Prometer descuentos QA", procedures: "Procedimiento QA conservado" }, history: [{ at: "2026-11-01T12:00:00.000Z", actor: "Lucía Benítez", text: "Actualizó los lineamientos editoriales" }] };
  await page.evaluate(({ prefix, notes }) => localStorage.setItem(`${prefix}client:epsa:service-guidelines:contenidos`, JSON.stringify({ version: 1, value: notes, savedAt: "2026-11-01T12:00:00.000Z" })), { prefix: KEY, notes });
  await page.goto("/v2/clientes/epsa/contenido?area=lineamientos");
  // Estrategia, identidad verbal, identidad visual, operación y aprendizajes.
  for (const tab of ["Estrategia", "Identidad verbal", "Identidad visual", "Operación", "Aprendizajes"]) await expect(page.getByRole("navigation", { name: "Secciones de lineamientos" }).getByRole("button", { name: new RegExp(`^${tab}`) })).toBeVisible();
  await expect(page.getByRole("button",{name:"Nuevo eje temático"})).toHaveCount(0);
  await page.getByRole("link",{name:"Editar en el plan de marketing",exact:true}).click();
  await expect(page).toHaveURL(/view=plan.*#plan-contenidos/);
  await page.getByText("Notas anteriores de Contenidos",{exact:true}).click();
  await expect(page.locator("#plan-contenidos").getByRole("heading",{name:"Lineamientos de Contenidos"})).toBeVisible();
  await expect(page.locator("#plan-contenidos").getByRole("button",{name:"Nuevo eje temático"})).toBeVisible();
  const previous = page.getByRole("region", { name: "Notas operativas anteriores" });
  await expect(previous).toContainText("Cercano QA y sin tecnicismos");
  await expect(previous).toContainText("Prometer descuentos QA");
  await expect(previous.getByRole("textbox")).toHaveCount(0);

  await previous.getByRole("button", { name: "Proponer al Plan de Marketing" }).click();
  await expect(previous.getByRole("link", { name: "Ver en Documentos" })).toBeVisible();
  const saved = await page.evaluate((prefix) => ({
    notes: JSON.parse(localStorage.getItem(`${prefix}client:epsa:service-guidelines:contenidos`)!).value,
    knowledge: JSON.parse(localStorage.getItem(`${prefix}client:epsa:knowledge:v1`)!).value,
  }), KEY);
  expect(saved.notes).toEqual(notes);
  expect(saved.knowledge.sources.filter((source: { title: string }) => source.title === "Notas operativas anteriores · Contenidos")).toHaveLength(1);
  await page.goto("/v2/clientes/epsa?view=documentos");
  await page.getByText("Fuentes, reuniones y cambios para aprobar", { exact: true }).click();
  await expect(page.getByRole("region", { name: "Historial de documentos cargados" })).toContainText("Notas operativas anteriores · Contenidos");

  // ACA no ve las notas de EPSA: muestra su referencia de demostración rotulada.
  await page.goto("/v2/clientes/aca/contenido?area=lineamientos");
  await expect(page.getByText("Cercano QA y sin tecnicismos")).toHaveCount(0);
  await expect(page.getByRole("button",{name:"Nuevo eje temático"})).toHaveCount(0);
  await page.getByRole("link",{name:"Editar en el plan de marketing",exact:true}).click();
  await expect(page).toHaveURL(/view=plan.*#plan-contenidos/);
  await page.getByText("Notas anteriores de Contenidos",{exact:true}).click();
  await expect(page.getByRole("region", { name: "Lineamientos de demostración anteriores" })).toBeVisible();
  await noOverflow(page);
  expect(errors).toEqual([]);
});

test("Ficha glossary feeds the smart review: an avoided word is a critical finding that blocks sending until fixed or excepted, citing its source", async ({ page }) => {
  const errors = errorsOf(page);
  await page.goto("/v2/clientes/epsa?view=ficha&ficha=glosario");
  await page.getByRole("button", { name: "Editar glosario", exact: true }).click();
  const glossary = page.getByRole("dialog", { name: "Editar glosario de marca" });
  await glossary.getByLabel("Palabras que usamos").fill("confianza");
  await glossary.getByLabel("Palabras que evitamos").fill("barato");
  await glossary.getByRole("button", { name: "Guardar glosario" }).click();
  await expect(glossary).toHaveCount(0);

  const at = "2026-11-20T12:00:00.000Z";
  const epsa = osClients.find((client) => client.slug === "epsa")!;
  const record: ModuleRecord = { id: "QA-GUIDE-SUBMIT", client: "epsa", module: "contenidos", collection: "piezas", source: "manual", user: "QA", createdAt: at, updatedAt: at, history: [], values: { titulo: "QA Envío con glosario", estado: "Borrador", eje: "EJE-EPSA-01", idea: "Explicar el servicio", copy: "La opción más barata del mercado", canal: "LinkedIn", formato: "Carrusel", fecha: "2099-12-03", responsable: "Lucía Benítez", revisor: "Valentina Ríos" } };
  const second: ModuleRecord = { ...record, id: "QA-GUIDE-SUBMIT-2", values: { ...record.values, titulo: "QA Envío barato", copy: "Precio barato garantizado" } };
  const tasks = [record, second].map((item) => buildContentTask(epsa, item, [], "QA", at));
  await page.evaluate(({ prefix, records, tasks }) => {
    const pieces = JSON.parse(localStorage.getItem(`${prefix}client:epsa:module:contenidos:piezas`) || "null") || { version: 1, value: [], savedAt: new Date().toISOString() };
    pieces.value = [...records, ...pieces.value];
    localStorage.setItem(`${prefix}client:epsa:module:contenidos:piezas`, JSON.stringify(pieces));
    const store = JSON.parse(localStorage.getItem(`${prefix}workspace`)!);
    store.value.tasks = [...store.value.tasks, ...tasks];
    localStorage.setItem(`${prefix}workspace`, JSON.stringify(store));
  }, { prefix: KEY, records: [record, second], tasks });
  const stored = (id: string) => page.evaluate(({ prefix, id }) => JSON.parse(localStorage.getItem(`${prefix}client:epsa:module:contenidos:piezas`)!).value.find((item: { id: string }) => item.id === id), { prefix: KEY, id });
  const timeline = page.getByRole("complementary", { name: "Validación" });
  const review = page.getByRole("region", { name: "Revisión inteligente" });

  // «barata» no es «barato»: la comparación es por término exacto, así que se envía.
  await page.goto("/v2/clientes/epsa/contenido?pieza=QA-GUIDE-SUBMIT");
  await openCurrentStage(timeline);
  await timeline.getByRole("button", { name: "Enviar a revisión interna", exact: true }).click();
  await expect(review).toContainText("«confianza»");
  expect((await stored("QA-GUIDE-SUBMIT")).values.estado).toBe("Borrador");
  await timeline.getByRole("button",{name:"Confirmar envío al gestor"}).click();
  await expect.poll(async () => (await stored("QA-GUIDE-SUBMIT")).values.estado).toBe("Revisión interna de producción");
  expect(JSON.parse((await stored("QA-GUIDE-SUBMIT")).values.auditRuns)).toHaveLength(1);

  // «barato» en título y copy: crítico, con su fuente; el envío queda bloqueado.
  await page.goto("/v2/clientes/epsa/contenido?pieza=QA-GUIDE-SUBMIT-2");
  await openCurrentStage(timeline);
  await timeline.getByRole("button", { name: "Enviar a revisión interna", exact: true }).click();
  const critical = review.locator('li[data-severity="critical"]');
  await expect(critical).toHaveCount(2);
  await expect(critical.first()).toContainText("Glosario de la Ficha");
  await expect(review.getByRole("button", { name: "Resolver con IA" }).first()).toBeDisabled();
  expect((await stored("QA-GUIDE-SUBMIT-2")).values.estado).toBe("Borrador");

  // Corrección manual del copy y del título: la nueva revisión ya no bloquea por el copy.
  await page.getByLabel("Copy del contenido").fill("Precio conveniente con la confianza de siempre");
  await page.getByRole("button", { name: "Guardar cambios", exact: true }).click();
  await page.getByRole("button", { name: "Editar datos" }).click();
  const edit = page.getByRole("dialog", { name: "Editar contenido" });
  await edit.getByLabel("Título *").fill("QA Envío conveniente");
  await edit.getByRole("button", { name: "Guardar cambios" }).click();
  await openCurrentStage(timeline);
  await timeline.getByRole("button", { name: "Enviar a revisión interna", exact: true }).click();
  await expect.poll(async () => (await stored("QA-GUIDE-SUBMIT-2")).values.estado).toBe("Revisión interna de producción");
  const sent = await stored("QA-GUIDE-SUBMIT-2");
  const runs = JSON.parse(sent.values.auditRuns);
  expect(runs).toHaveLength(2);
  expect(runs[0].counts.critical).toBe(2);
  expect(runs[1].counts.critical).toBe(0);

  // Un glosario sin palabras se omite. Comprobar el origen y las dos vistas del destino.
  const verbal = "/contenido?area=lineamientos&tab=verbal";
  await page.goto("/v2/clientes/epsa"+verbal);
  await expect(page.getByRole("region", { name: "Glosario de la Ficha del cliente" })).toContainText("barato");
  await page.goto("/v2/clientes/aca"+verbal);
  await expect(page.getByRole("region", { name: "Identidad verbal", exact: true })).toBeVisible();
  await expect(page.locator("#editorial-overview")).not.toContainText("barato");
  await page.getByRole("link",{name:"Editar en el plan de marketing",exact:true}).click();
  await expect(page.getByRole("link",{name:"Ver en Contenidos",exact:true})).toBeVisible();
  await expect(page.locator("#plan-contenidos")).not.toContainText("barato");
  expect(errors).toEqual([]);
});

test("report review per part by responsible → generate only when all reviewed → PDF → email draft without sending", async ({ page }) => {
  const errors = errorsOf(page);
  await page.goto("/v2/clientes/epsa?view=reportes");
  await page.getByRole("button", { name: "Crear reporte" }).click();
  await page.getByRole("navigation", { name: "Pasos del reporte" }).getByRole("button", { name: /^Paso 7/ }).click();
  const review = page.getByRole("region", { name: "Circuito de revisión · Reporte mensual de resultados" });
  await expect(review).toContainText("0/3");
  await expect(review).toContainText("Borradores con IA: pendientes de conexión");

  await setRole(page, "Content Manager");
  await expect(review.getByRole("button", { name: /^Marcar revisada/ })).toHaveCount(1);
  await review.getByLabel("Comentario sobre Contenidos").fill("Alcance y piezas revisados");
  await review.getByRole("button", { name: "Marcar revisada: Contenidos" }).click();
  await expect(review.getByRole("article", { name: "Parte Contenidos" })).toContainText("Revisada");
  await expect(review.getByRole("article", { name: "Parte Contenidos" })).toContainText("«Alcance y piezas revisados»");

  await setRole(page, "Líder técnico");
  await review.getByRole("button", { name: "Pedir ajustes: Publicidad digital" }).click();
  await expect(review.getByRole("article", { name: "Parte Publicidad digital" })).toContainText("Pendiente");
  await review.getByLabel("Comentario sobre Publicidad digital").fill("Falta el CPL de la semana");
  await review.getByRole("button", { name: "Pedir ajustes: Publicidad digital" }).click();
  await expect(review.getByRole("article", { name: "Parte Publicidad digital" })).toContainText("Requiere ajustes");
  await review.getByRole("button", { name: "Marcar revisada: Publicidad digital" }).click();
  await expect(review).toContainText("2/3");

  await setRole(page, "Project Manager · Valentina Ríos");
  await review.getByRole("button", { name: "Marcar revisada: Resumen y Estrategia" }).click();
  await expect(review).toContainText("3/3");
  await expect(review).toContainText("Listo para generar");
  await page.getByRole("navigation", { name: "Pasos del reporte" }).getByRole("button", { name: /^Paso 9/ }).click();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /^Generar PDF de la versión 1/ }).click()]);
  expect(download.suggestedFilename()).toMatch(/^reporte-mensual-epsa-.*-v1\.pdf$/);
  expect(readFileSync((await download.path())!).subarray(0, 5).toString()).toBe("%PDF-");

  await page.getByRole("button", { name: "Preparar borrador de mail" }).click();
  const email = page.getByRole("region", { name: "Borrador del mail al cliente" });
  await expect(email).toContainText("Gmail / SMTP no conectado");
  await expect(email).toContainText("Carolina Méndez");
  await expect(email).toContainText("Reporte mensual de resultados · EPSA / Line Up");
  await expect(email.getByLabel("Cuerpo del mail")).toHaveValue(/Hola Carolina:/);

  const stored = await page.evaluate((prefix) => JSON.parse(localStorage.getItem(`${prefix}client:epsa:report-reviews`)!).value, KEY);
  const record = Object.values(stored.reports)[0] as { parts: Record<string, { status: string; by: string }>; history: unknown[] };
  expect(Object.values(record.parts).map((part) => part.status)).toEqual(["Revisada", "Revisada", "Revisada"]);
  expect(record.parts.publicidad.by).toBe("Martín Ledesma");
  const reports = await page.evaluate((prefix) => JSON.parse(localStorage.getItem(`${prefix}client:epsa:reports:v1`)!).value, KEY);
  expect(reports.reports[0].versions[0]).toMatchObject({ version: 1, generatedBy: "Valentina Ríos" });
  expect(reports.reports[0].versions[0].snapshot.review.map((line: { status: string }) => line.status)).toEqual(["Revisada", "Revisada", "Revisada"]);
  await noOverflow(page);
  // Aislamiento: ACA tiene sus propios reportes.
  await page.goto("/v2/clientes/aca?view=reportes");
  await expect(page.getByText("Todavía no se generó ningún reporte para ACA.")).toBeVisible();
  expect(errors).toEqual([]);
});

test("documents: only the PM uploads; other roles see read-only history with an explanation", async ({ page }) => {
  const errors = errorsOf(page);
  await page.goto("/v2/clientes/epsa?view=documentos");
  await page.getByText("Fuentes, reuniones y cambios para aprobar", { exact: true }).click();
  await expect(page.getByRole("button", { name: "Agregar fuente" })).toBeEnabled();
  await expect(page.getByRole("note", { name: "Permisos de carga" })).toHaveCount(0);
  const history = page.getByRole("region", { name: "Historial de documentos cargados" });
  await expect(history).toBeVisible();
  await expect(history.getByRole("listitem").first()).toBeVisible();

  for (const role of ["Content Manager", "Líder técnico", "Diseñador"]) {
    await setRole(page, role);
    await expect(page.getByRole("button", { name: "Agregar fuente" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Importar nota manual" })).toBeDisabled();
    await expect(page.getByRole("note", { name: "Permisos de carga" })).toContainText("Solo el PM de la cuenta puede cargar documentos.");
    await expect(history).toBeVisible();
  }
  await setRole(page, "Project Manager · Valentina Ríos");
  await expect(page.getByRole("button", { name: "Agregar fuente" })).toBeEnabled();
  await expect(page.getByRole("note", { name: "Permisos de carga" })).toHaveCount(0);
  // El PM de EPSA no es PM de ACA: solo consulta.
  await page.goto("/v2/clientes/aca?view=documentos");
  await page.getByText("Fuentes, reuniones y cambios para aprobar", { exact: true }).click();
  await expect(page.getByRole("button", { name: "Agregar fuente" })).toBeDisabled();
  await noOverflow(page);
  expect(errors).toEqual([]);
});
