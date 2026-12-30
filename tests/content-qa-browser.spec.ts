import { openCurrentStage } from "./content-validation-helpers";
import { expectChain, openOf, type ChainTask } from "./task-chain-helpers";
import { test, expect, type Page } from "@playwright/test";

/* QA de Contenidos con los DATOS DE DEMOSTRACIÓN de ACA: plan, eje, contenido, revisiones,
 * portal, preproducción, pedido de diseño único, biblioteca, calendario, roles, aislamiento,
 * reinicio de la demo y 390 px. */
test.use({ actionTimeout: 15000 });
const PREFIX = "avans-os:preview:v1:";
const TITLE = "QA Contenido de enero";
async function local(page: Page, key: string) {
  return page.evaluate((full) => JSON.parse(localStorage.getItem(full) || "null")?.value, `${PREFIX}${key}`);
}
async function noOverflow(page: Page) {
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
}
const timeline = (page: Page) => page.getByRole("complementary", { name: "Validación" });
const current = (page: Page) => timeline(page).locator('li[aria-current="step"]');
async function act(page: Page, action: string, next: string, note?: string) {
  await openCurrentStage(timeline(page));
  if (note) await current(page).getByLabel("Nota o comentario").fill(note);
  await current(page).getByRole("button", { name: action, exact: true }).click();
  // Programado cierra todas las etapas: el estado se lee en el encabezado de la ficha.
  if (next === "Programado") await expect(page.getByRole("heading", { level: 2 }).locator("xpath=..")).toContainText(next);
  else await expect(current(page)).toContainText(next);
}
async function setRole(page: Page, label: string) {
  await page.getByRole("button", { name: /^Perfil:/ }).click();
  await page.getByRole("group", { name: "Rol simulado" }).getByRole("button", { name: label, exact: true }).click();
  await page.getByRole("button", { name: /^Perfil:/ }).click();
}
const contentFor = async (page: Page) => ((await local(page, "client:aca:module:contenidos:piezas")) || []).find((item: { values: { titulo: string } }) => item.values.titulo === TITLE);
const linkedTasks = async (page: Page, id: string) => (await local(page, "workspace")).tasks.filter((task: { workItem?: { id: string } }) => task.workItem?.id === id);
const linkedRequests = async (page: Page, id: string) => ((await local(page, "client:aca:module:diseno-marca:trabajos")) || []).filter((item: { values: { contenidoId: string } }) => item.values.contenidoId === id);

test("QA Contenidos ACA: eje, propuesta, validación del cliente, preproducción, diseño sin duplicados, aprobación, biblioteca e historial", async ({ page }) => {
  test.setTimeout(240000);
  const errors: string[] = []; page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/v2/clientes/aca/contenido");
  // Los contenidos de ejemplo están rotulados y sus tareas se agregan una sola vez.
  await expect(page.getByText("Incluye contenidos de ejemplo")).toBeVisible();
  await expect.poll(async () => (await linkedTasks(page, "PZA-ACA-D07")).length).toBe(1);

  // Eje en Lineamientos > Estrategia y contenido con el alta simplificada.
  await page.goto("/v2/clientes/aca/contenido?area=lineamientos&tab=estrategia");
  await page.getByRole("link",{name:"Editar en el plan de marketing",exact:true}).click();
  await expect(page).toHaveURL(/view=plan.*#plan-contenidos/);
  await page.getByRole("button", { name: "Nuevo eje temático", exact: true }).click();
  const axisForm = page.getByRole("dialog", { name: "Nuevo eje temático" });
  await axisForm.getByLabel(/^Eje/).fill("QA Regreso seguro");
  await axisForm.getByLabel("Objetivo del eje").fill("Acompañar la vuelta de las vacaciones");
  await axisForm.getByLabel("Perfil o audiencia").fill("Socios que vuelven de viaje");
  await axisForm.getByLabel("ICP relacionado").fill("Perfil QA (sin ICP en Discovery)");
  await axisForm.getByRole("button", { name: "Guardar en este navegador" }).click();
  await expect(axisForm).toHaveCount(0);
  await page.goto("/v2/clientes/aca/contenido?vista=mes&fecha=2027-01-01");
  await page.getByRole("button", { name: "Crear contenido el 2027-01-15" }).click();
  const editor = page.getByRole("dialog", { name: "Nuevo contenido", exact: true });
  await editor.getByLabel("Título *").fill(TITLE);
  await editor.getByLabel("Eje temático").selectOption({ label: "QA Regreso seguro" });
  await editor.getByLabel("Idea o concepto").fill("Checklist de regreso");
  await editor.getByRole("checkbox", { name: "Instagram" }).check();
  await editor.locator("#piece-format-Instagram").selectOption("Carrusel");
  await editor.getByRole("button", { name: "Crear contenido", exact: true }).click();
  await expect(editor).toHaveCount(0);
  await page.getByLabel("Copy del contenido").fill("Volver también se planifica.");
  await page.getByRole("button", { name: "Guardar cambios", exact: true }).click();
  const created = await contentFor(page);
  expect(created).toMatchObject({ source: "manual", values: { estado: "Borrador", fecha: "2027-01-15" } });

  // Revisión interna y validación inicial del cliente en el portal (una sola instancia).
  await act(page, "Enviar a revisión interna", "Revisión interna de producción");
  await act(page, "Enviar al cliente", "Revisión preliminar del cliente");
  await page.goto("/v2/portal/aca");
  await expect(page.getByRole("region", { name: "Propuestas para validar" }).getByRole("button", { name: `Revisar ${TITLE}` })).toBeVisible();
  await page.getByRole("button", { name: `Revisar ${TITLE}` }).click();
  let portal = page.getByRole("dialog", { name: `Revisar ${TITLE}` });
  await expect(portal).toContainText("Volver también se planifica.");
  await portal.getByLabel("Tu comentario o información").fill("Sumemos el beneficio de auxilio en el copy");
  await portal.getByRole("button", { name: "Solicitar ajustes" }).click();
  await expect(portal).toContainText("Recibimos tus ajustes");

  await page.goto(`/v2/clientes/aca/contenido?pieza=${created.id}`);
  await expect(timeline(page)).toContainText("Sumemos el beneficio de auxilio en el copy");
  await page.getByLabel("Copy del contenido").fill("Volver también se planifica. Y con auxilio incluido.");
  await page.getByRole("button", { name: "Guardar cambios", exact: true }).click();
  await act(page, "Reenviar a revisión", "Revisión interna de producción");
  await act(page, "Enviar al cliente", "Revisión preliminar del cliente");

  await page.goto("/v2/portal/aca");
  await page.getByRole("button", { name: `Revisar ${TITLE}` }).click();
  portal = page.getByRole("dialog", { name: `Revisar ${TITLE}` });
  await portal.getByRole("button", { name: "Aprobar propuesta" }).click();
  await expect(portal).toContainText("Aprobación registrada");
  let stored = await contentFor(page);
  expect(stored.values.estado).toBe("Preproducción");
  expect(await linkedRequests(page, created.id)).toHaveLength(0);

  // Preproducción: reunir todo antes del diseñador; un único pedido y una única tarea.
  await page.goto(`/v2/clientes/aca/contenido?pieza=${created.id}`);
  await expect(page.getByLabel("Checklist de preproducción")).toBeVisible();
  await page.getByLabel("Indicaciones de diseño *").fill("Portada con ruta y tres láminas numeradas");
  await page.getByLabel("Material fotográfico").fill("Foto enviada por el cliente");
  await page.getByRole("button", { name: "Guardar preproducción" }).click();
  await expect(page.getByText(/listo para diseño/)).toBeVisible();
  await act(page, "Enviar a diseño", "Producción de diseño");
  let requests = await linkedRequests(page, created.id);
  expect(requests).toHaveLength(1);
  expect(requests[0]).toMatchObject({ id: `DIS-${created.id}`, source: "manual", values: { servicioOrigen: "contenidos", consideraciones: expect.stringContaining("tres láminas numeradas") } });
  let tasks = await linkedTasks(page, created.id);
  const designTask = expectChain(tasks);
  expect(requests[0].values.tareaId).toBe(designTask.id);
  expect(designTask).toMatchObject({ serviceId: "diseno-marca", status: "Por hacer", workflow: { stage: "Producción de diseño" } });
  expect(tasks.filter((task: ChainTask) => task.status === "Hecho").length).toBeGreaterThan(0);

  // Entrega, devolución interna (vuelve una etapa) y segunda versión: sin pedidos ni tareas duplicadas.
  await openCurrentStage(timeline(page));
  await current(page).getByLabel("Enlace a la pieza").fill("https://example.com/qa-enero-v1.png");
  await current(page).getByLabel("Versión").fill("v1");
  await act(page, "Marcar listo para revisión", "Revisión interna del diseño");
  await act(page, "Solicitar ajustes", "Ajustes", "Subir el contraste del titular");
  expect(await linkedRequests(page, created.id)).toHaveLength(1);
  expect(expectChain(await linkedTasks(page, created.id))).toMatchObject({ status: "Por hacer", workflow: { stage: "Ajustes" } });
  await openCurrentStage(timeline(page));
  await current(page).getByLabel("Enlace a la pieza").fill("https://example.com/qa-enero-v2.png");
  await current(page).getByLabel("Versión").fill("v2");
  await act(page, "Reenviar a revisión", "Revisión interna del diseño");
  await act(page, "Solicitar aprobación final", "Aprobación final del cliente");
  await page.goto(`/v2/portal/aca?contenido=${created.id}`);
  portal = page.getByRole("dialog", { name: `Revisar ${TITLE}` });
  await expect(portal.getByRole("img", { name: `Diseño de ${TITLE}` })).toHaveCount(1);
  await portal.getByRole("button", { name: "Aprobar pieza final" }).click();
  await expect(portal).toContainText("Aprobado para programar");

  await page.goto(`/v2/clientes/aca/contenido?pieza=${created.id}`);
  await openCurrentStage(timeline(page));
  await current(page).getByLabel("Fecha").fill("2027-01-15");
  await current(page).getByLabel("Hora").fill("10:00");
  await act(page, "Marcar programado", "Programado");
  requests = await linkedRequests(page, created.id);
  tasks = await linkedTasks(page, created.id);
  expect(requests).toHaveLength(1);
  expect(requests[0].values.estado).toBe("Aprobado");
  expect(expectChain(tasks).status).toBe("Hecho");
  expect(openOf(tasks)).toHaveLength(0);
  const library = ((await local(page, "client:aca:module:diseno-marca:biblioteca")) || []).filter((item: { values: { contenidoId: string } }) => item.values.contenidoId === created.id);
  expect(library.map((item: { values: { versionContenido: string } }) => item.values.versionContenido).sort()).toEqual(["v1", "v2"]);
  expect(new Set(library.map((item: { values: { piezaId: string } }) => item.values.piezaId)).size).toBe(1);
  expect(library.find((item: { values: { versionContenido: string } }) => item.values.versionContenido === "v2").values.estado).toBe("Aprobado");

  // Historial: quién pidió cada cambio y la secuencia completa de etapas.
  await expect(timeline(page)).toContainText("Subir el contraste del titular");
  await expect(page.getByRole("region",{name:"Historial del contenido"})).toHaveCount(0);
  stored = await contentFor(page);
  expect(JSON.parse(stored.values.contentChanges)).toContainEqual(expect.objectContaining({requestedBy:"Cliente · ACA"}));
  expect(JSON.parse(stored.values.contentTransitions)).toContainEqual(expect.objectContaining({from:"Revisión interna del diseño",to:"Ajustes"}));
  expect(JSON.parse(stored.values.contentTransitions).map((entry: { to: string }) => entry.to)).toEqual(["Revisión interna de producción", "Revisión preliminar del cliente", "Ajustes", "Revisión interna de producción", "Revisión preliminar del cliente", "Preproducción", "Producción de diseño", "Revisión interna del diseño", "Ajustes", "Revisión interna del diseño", "Aprobación final del cliente", "Aprobado", "Programado"]);

  // La pieza aparece en la biblioteca de Diseño (apoyo a Contenidos para ACA).
  await page.goto("/v2/clientes/aca/diseno-marca?seccion=biblioteca");
  await expect(page.getByText(TITLE).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("QA Contenidos ACA: calendario mes/semana/día con canales, aislamiento, roles, reinicio de demo y 390 px", async ({ page }) => {
  test.setTimeout(180000);
  const errors: string[] = []; page.on("pageerror", (error) => errors.push(error.message));
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto("/v2/clientes/aca/contenido?seccion=calendario&vista=mes&fecha=2026-12-01");
  await expect(page.getByRole("grid", { name: /diciembre de 2026/i })).toBeVisible();
  await expect(page.getByRole("button", { name: /Agenda de beneficios de verano/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Agenda de beneficios de verano/ }).locator("img[alt]:not([alt=''])")).toHaveCount(0); // miniatura decorativa
  await expect(page.getByRole("grid").locator("img").first()).toBeVisible();
  const channels = page.getByRole("group", { name: "Canal", exact: true });
  for (const channel of ["Instagram", "Facebook", "LinkedIn", "TikTok", "YouTube", "Blog", "Newsletter"]) await expect(channels.getByRole("button", { name: new RegExp(channel) })).toBeVisible();
  await channels.getByRole("button", { name: /TikTok/ }).click();
  await expect(page.getByRole("button", { name: /tres mitos sobre el auxilio/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Agenda de beneficios de verano/ })).toHaveCount(0);
  await channels.getByRole("button", { name: /Todos/ }).click();
  await page.getByRole("group", { name: "Vista del calendario" }).getByRole("button", { name: "Semana" }).click();
  await expect(page.getByLabel("Agenda semanal")).toContainText("Agenda de beneficios de verano");
  await page.getByRole("group", { name: "Vista del calendario" }).getByRole("button", { name: "Día" }).click();
  await expect(page.getByLabel("Agenda diaria")).toContainText("Agenda de beneficios de verano");
  await page.getByRole("button", { name: /Agenda de beneficios de verano/ }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Agenda de beneficios de verano" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2 }).locator("xpath=..")).toContainText("Programado");
  await expect(timeline(page).locator('li[data-status="done"]')).toHaveCount(8);
  const mock = page.getByRole("article", { name: /Vista previa en/ });
  await mock.getByRole("button", { name: "Ejemplo" }).click();
  await expect(mock.getByRole("img", { name: /Pieza de/ })).toBeVisible();
  await page.getByRole("button", { name: "← Volver a planificación" }).click();

  // Aislamiento: otro cliente no ve contenidos, pedidos ni portal de ACA.
  await page.goto("/v2/clientes/epsa/contenido?vista=lista");
  await expect(page.getByText("Agenda de beneficios de verano")).toHaveCount(0);
  await page.goto("/v2/portal/epsa");
  await expect(page.locator("body")).not.toContainText("Testimonio: la primera escapada");
  await page.goto("/v2/portal/aca");
  await expect(page.getByRole("region", { name: "Piezas para aprobar" })).toBeVisible();
  await expect(page.locator("body")).not.toContainText("Sofía Ramírez");

  // Roles visuales: Content edita, líder técnico solo consulta.
  await page.goto("/v2/clientes/aca/contenido?vista=lista&mes=2026-12");
  await setRole(page, "Content Manager");
  await expect(page.getByRole("button", { name: "Nuevo contenido", exact: true })).toBeEnabled();
  await setRole(page, "Líder técnico");
  await expect(page.getByText("Solo lectura para este perfil.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Nuevo contenido", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Carrusel: viajar seguros con chicos", exact: true }).click();
  await expect(page.getByText("Vista de consulta: tu rol no modifica este contenido.")).toBeVisible();
  await expect(page.getByLabel("Copy del contenido")).toHaveCount(0);
  await page.getByRole("button", { name: "← Volver a planificación" }).click();
  await setRole(page, "Administrador");

  // Reinicio: solo registros demo; lo manual se conserva.
  await page.evaluate((prefix) => {
    const key = `${prefix}client:aca:module:contenidos:piezas`;
    const now = new Date().toISOString();
    const manual = { id: "PZA-QA-MANUAL", client: "aca", module: "contenidos", collection: "piezas", user: "QA", source: "manual", createdAt: now, updatedAt: now, history: [], values: { titulo: "QA manual que se conserva", estado: "Borrador", canal: "Instagram" } };
    const current = JSON.parse(localStorage.getItem(key) || "null")?.value;
    localStorage.setItem(key, JSON.stringify({ version: 1, savedAt: now, value: [manual, ...(current || [])] }));
  }, PREFIX);
  await page.goto("/v2/clientes/aca/contenido?vista=lista&periodo=sin-fecha");
  await expect(page.getByRole("button", { name: "QA manual que se conserva", exact: true })).toBeVisible();
  await page.evaluate((prefix) => {
    const key = `${prefix}client:aca:module:contenidos:piezas`;
    const envelope = JSON.parse(localStorage.getItem(key)!);
    envelope.value = envelope.value.filter((item: { id: string }) => item.id !== "PZA-ACA-D15").map((item: { id: string; values: Record<string, string> }) => item.id === "PZA-ACA-D10" ? { ...item, values: { ...item.values, titulo: "Demo modificada" } } : item);
    localStorage.setItem(key, JSON.stringify(envelope));
  }, PREFIX);
  await page.goto("/v2/clientes/aca/contenido");
  await page.getByRole("button", { name: "Reiniciar datos de demostración" }).click();
  await expect.poll(async () => (await local(page, "client:aca:module:contenidos:piezas")).find((item: { id: string }) => item.id === "PZA-ACA-D10")?.values.titulo).toBe("Carrusel: viajar seguros con chicos");
  const after = await local(page, "client:aca:module:contenidos:piezas");
  expect(after.some((item: { id: string }) => item.id === "PZA-QA-MANUAL")).toBe(true);
  expect(after.filter((item: { id: string }) => item.id === "PZA-ACA-D15")).toHaveLength(1);
  const workspace = await local(page, "workspace");
  for (const id of ["PZA-ACA-D10", "PZA-ACA-D15", "PZA-ACA-03"]) expect(workspace.tasks.filter((task: { workItem?: { id: string } }) => task.workItem?.id === id), id).toHaveLength(1);

  // 390 px: sin desborde horizontal y con agenda por día en el calendario.
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ["/v2/clientes/aca/contenido", "/v2/clientes/aca/contenido?seccion=ideas", "/v2/clientes/aca/contenido?seccion=calendario", "/v2/clientes/aca/contenido?pieza=PZA-ACA-D06", "/v2/clientes/aca/contenido?area=lineamientos", "/v2/clientes/aca/contenido?area=lineamientos&tab=operacion", "/v2/portal/aca"]) {
    await page.goto(path);
    await expect(page.locator("body")).toBeVisible();
    await noOverflow(page);
    await page.screenshot({ path: test.info().outputPath(`aca-390-${path.replace(/[^a-z0-9]+/gi, "_")}.png`), fullPage: true });
  }
  for (const width of [1440, 1280, 820]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ["/v2/clientes/aca/contenido", "/v2/clientes/aca/contenido?seccion=calendario", "/v2/clientes/aca/contenido?pieza=PZA-ACA-D06"]) { await page.goto(path); await noOverflow(page); }
  }
  expect(errors).toEqual([]);
});

test("Validación · el avance completo y los responsables se ven desde PM, Content y Diseño",async({page})=>{
  await page.goto("/v2/clientes/aca/contenido?pieza=PZA-ACA-D06");
  const stages=timeline(page).locator("li[data-status]");
  await expect(stages).toHaveCount(8);
  const status=await stages.evaluateAll(elements=>elements.map(item=>item.getAttribute("data-status")));
  for(const role of ["Project Manager · Valentina Ríos","Content Manager","Diseñador"]){
    await setRole(page,role);
    await expect(stages).toHaveCount(8);
    await expect(stages.first().locator("button small")).toContainText("Content Manager");
    await expect(stages.nth(1).locator("button small")).toContainText("Project Manager");
    await expect(stages.nth(4).locator("button small")).toContainText("Diseñador");
    expect(await stages.evaluateAll(elements=>elements.map(item=>item.getAttribute("data-status")))).toEqual(status);
    await page.setViewportSize({width:390,height:844});
    await expect(stages.last()).toContainText("Programación");
    await noOverflow(page);
    await page.setViewportSize({width:1440,height:900});
  }
});
