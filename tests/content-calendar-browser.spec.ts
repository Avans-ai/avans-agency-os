import { openCurrentStage } from "./content-validation-helpers";
import { test, expect, type Page } from "@playwright/test";

/* Calendario de contenidos como pantalla principal y ficha a ancho completo: aprobaciones atadas
 * a la versión, «Volver» con el contexto en la URL, materiales de Archivos y documentos,
 * programación local vs. confirmada, aislamiento entre clientes, persistencia y 390 px. */
test.use({ actionTimeout: 15000 });
const PREFIX = "avans-os:preview:v1:";
async function local(page: Page, key: string) {
  return page.evaluate((full) => JSON.parse(localStorage.getItem(full) || "null")?.value, `${PREFIX}${key}`);
}
async function noOverflow(page: Page) {
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
}
const timeline = (page: Page) => page.getByRole("complementary", { name: "Validación" });
const current = (page: Page) => timeline(page).locator('li[aria-current="step"]');
/** Ejecuta una acción de la etapa vigente y espera el estado siguiente. */
async function act(page: Page, action: string, next: string, note?: string) {
  await openCurrentStage(timeline(page));
  if (note) await current(page).getByLabel("Nota o comentario").fill(note);
  await current(page).getByRole("button", { name: action, exact: true }).click();
  // Programado cierra todas las etapas: el estado se lee en el encabezado de la ficha.
  if (next === "Programado") await expect(page.getByRole("heading", { level: 2 }).locator("xpath=..")).toContainText(next);
  else await expect(current(page)).toContainText(next);
}
const head = (page: Page) => page.getByRole("heading", { level: 2 }).locator("xpath=..");

test("una pieza recorre el proceso desde el calendario: ajustes, aprobaciones por versión, tarea única y programación local", async ({ page }) => {
  test.setTimeout(180000);
  const errors: string[] = []; page.on("pageerror", (error) => errors.push(error.message));
  const title = "QA Calendario recorrido completo";
  await page.goto("/v2/clientes/epsa/contenido?seccion=calendario&mes=2026-12&vista=semana&fecha=2026-12-07");
  await expect(page.getByRole("group", { name: "Vista del calendario" }).getByRole("button", { name: "Semana" })).toHaveAttribute("aria-pressed", "true");
  const notificationsBefore = (await local(page, "workspace"))?.notifications?.length ?? 0;
  await page.getByRole("button", { name: "Crear contenido el 2026-12-09 a las 10:00" }).click();
  const editor = page.getByRole("dialog", { name: "Nuevo contenido", exact: true });
  await expect(editor).toContainText("10:00");
  await editor.getByLabel("Título *").fill(title);
  await editor.getByLabel("Eje temático").selectOption({ index: 1 });
  await editor.getByLabel("Idea o concepto").fill("Mostrar el proceso en tres pasos");
  await editor.getByRole("checkbox", { name: "Instagram" }).check();
  await editor.locator("#piece-format-Instagram").selectOption("Carrusel");
  await editor.getByRole("button", { name: "Crear contenido", exact: true }).click();
  await expect(editor).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 2, name: title })).toBeVisible();
  // La ficha se abre con la pieza en la URL y el calendario como origen.
  await expect(page).toHaveURL(/pieza=PZA-/);
  const pieces = await local(page, "client:epsa:module:contenidos:piezas");
  const created = pieces.find((item: { values: { titulo: string } }) => item.values.titulo === title);
  expect(created.values).toMatchObject({ fecha: "2026-12-09", hora: "10:00", estado: "Borrador" });
  const id = created.id;
  const progress = timeline(page).getByRole("progressbar", { name: "Etapas completadas" });
  await expect(progress).toHaveAttribute("max", "8");
  await expect(progress).toHaveAttribute("value", "0");

  await page.getByLabel("Copy del contenido").fill("Así trabajamos con vos, paso a paso.");
  await page.getByRole("button", { name: "Guardar cambios", exact: true }).click();
  await act(page, "Enviar a revisión interna", "Revisión interna de producción");
  await act(page, "Enviar al cliente", "Revisión preliminar del cliente");
  await act(page, "Solicitar ajustes", "Ajustes", "Sumá el beneficio principal");
  await page.getByLabel("Copy del contenido").fill("Así trabajamos con vos, paso a paso. Con asesoramiento incluido.");
  await page.getByRole("button", { name: "Guardar cambios", exact: true }).click();
  await act(page, "Reenviar a revisión", "Revisión interna de producción");
  await expect(head(page)).toContainText("Propuesta v2");
  await act(page, "Enviar al cliente", "Revisión preliminar del cliente");
  await act(page, "Aprobar propuesta", "Preproducción");
  await page.getByLabel("Indicaciones de diseño *").fill("Tres láminas numeradas");
  await page.getByRole("button", { name: "Guardar preproducción" }).click();
  await expect(page.getByText(/listo para diseño/)).toBeVisible();
  await act(page, "Enviar a diseño", "Producción de diseño");
  await openCurrentStage(timeline(page));
  await current(page).getByLabel("Enlace a la pieza").fill("https://example.com/qa-calendario-v1.png");
  await act(page, "Marcar listo para revisión", "Revisión interna del diseño");
  await act(page, "Solicitar aprobación final", "Aprobación final del cliente");
  await act(page, "Solicitar ajustes", "Ajustes", "Subir el contraste");
  // En ajustes de diseño la propuesta validada no se reescribe.
  await expect(page.getByLabel("Copy del contenido")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Editar datos" })).toHaveCount(0);
  // Reenvío sin cambiar el rótulo «v1»: queda como Diseño v2.
  await act(page, "Reenviar a revisión", "Revisión interna del diseño");
  await expect(head(page)).toContainText("Diseño v2");
  await act(page, "Solicitar aprobación final", "Aprobación final del cliente");
  await act(page, "Aprobar pieza final", "Aprobado");
  await openCurrentStage(timeline(page));
  await current(page).getByLabel("Fecha").fill("2026-12-09");
  await current(page).getByLabel("Hora").fill("10:00");
  await act(page, "Marcar programado", "Programado");
  await expect(progress).toHaveAttribute("value", "8");
  await expect(head(page).getByText("Programación local", { exact: true })).toBeVisible();

  const stored = (await local(page, "client:epsa:module:contenidos:piezas")).find((item: { id: string }) => item.id === id);
  expect(stored.values).toMatchObject({ estado: "Programado", version: "v2", preliminaryApprovedVersion: "Propuesta v2", finalApprovedVersion: "Diseño v2" });
  // Las decisiones quedan en la línea de validación con su versión.
  await expect(timeline(page)).toContainText("Sumá el beneficio principal");
  await expect(timeline(page)).toContainText("Subir el contraste");
  const workspace = await local(page, "workspace");
  // Cadena de tareas por etapa: sin duplicados por etapa y como mucho una tarea abierta por pieza.
  const chain = workspace.tasks.filter((task: { workItem?: { id: string } }) => task.workItem?.id === id);
  expect(new Set(chain.map((task: { id: string }) => task.id)).size).toBe(chain.length);
  expect(chain.filter((task: { status: string }) => task.status !== "Hecho").length).toBeLessThanOrEqual(1);
  expect(workspace.notifications.length).toBeGreaterThan(notificationsBefore);

  // «Volver» recupera la semana del calendario y la pieza aparece con su marca de programación local.
  await page.getByRole("button", { name: "← Volver a planificación" }).click();
  await expect(page).toHaveURL(/vista=semana/);
  await expect(page).toHaveURL(/fecha=2026-12-07/);
  await expect(page).not.toHaveURL(/pieza=/);
  await expect(page.getByLabel("Agenda semanal").getByRole("button", { name: new RegExp(title) })).toContainText("Prog. local");
  expect(errors).toEqual([]);
});

test("«Volver» desde una pieza restaura mes, vista, filtros y búsqueda; cambios sin guardar piden confirmación; foco y recarga", async ({ page }) => {
  const errors: string[] = []; page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/v2/clientes/aca/contenido?seccion=calendario&mes=2026-12&vista=semana&fecha=2026-12-07&canal=Facebook");
  await page.getByLabel("Buscar contenido").fill("comercios");
  await expect(page).toHaveURL(/q=comercios/);
  const piece = page.getByRole("button", { name: /beneficios en comercios adheridos/ });
  await expect(piece).toHaveCount(1);
  await piece.click();
  const title = page.getByRole("heading", { level: 2, name: "Carrusel: beneficios en comercios adheridos" });
  await expect(title).toBeVisible();
  await expect(page).toHaveURL(/pieza=PZA-ACA-D06/);
  const back = page.getByRole("button", { name: "← Volver a planificación" });

  // Cambios sin guardar: «Volver» pide confirmación; si se cancela, la ficha queda abierta.
  const validation = timeline(page);
  const trigger = validation.locator('button[data-current-stage="true"]');
  const another = validation.locator('li:not([aria-current]) > button[aria-controls]').first();
  const note = current(page).getByLabel("Nota o comentario");
  await expect(validation.locator('button[aria-expanded="false"]')).toHaveCount(8);
  await expect(note).toBeHidden();
  await trigger.press("Enter");
  await note.fill("Borrador sin guardar");
  await another.click();
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  await trigger.press("Space");
  await expect(note).toBeHidden();
  await expect(another).toHaveAttribute("aria-expanded", "true");
  await trigger.click();
  await expect(note).toHaveValue("Borrador sin guardar");
  page.once("dialog", (dialog) => dialog.dismiss());
  await back.click();
  await expect(title).toBeVisible();
  await expect(page).toHaveURL(/pieza=PZA-ACA-D06/);
  await current(page).getByLabel("Nota o comentario").fill("");
  await back.click();
  await expect(title).toHaveCount(0);
  for (const fragment of [/vista=semana/, /fecha=2026-12-07/, /canal=Facebook/, /q=comercios/]) await expect(page).toHaveURL(fragment);
  await expect(page).not.toHaveURL(/pieza=/);
  await expect(page.getByRole("group", { name: "Vista del calendario" }).getByRole("button", { name: "Semana" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("group", { name: "Canal", exact: true }).getByRole("button", { name: /Facebook/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Buscar contenido")).toHaveValue("comercios");
  await expect(page.locator('[data-piece="PZA-ACA-D06"]')).toBeFocused();

  // Enlace directo (recarga) reabre la misma pieza con su estado.
  await piece.click();
  await expect(page).toHaveURL(/pieza=/);
  await page.reload();
  await expect(title).toBeVisible();
  await expect(head(page)).toContainText("Ajustes");

  // Los enlaces anteriores (?seccion=piezas&registro=…, ?seccion=planes) siguen llevando al lugar correcto.
  await page.goto("/v2/clientes/aca/contenido?seccion=piezas&registro=PZA-ACA-D06");
  await expect(title).toBeVisible();
  await page.goto("/v2/clientes/aca/contenido?seccion=planes&plan=PLAN-ACA-2026-12&bloque=ideas");
  await expect(page).toHaveURL(/seccion=ideas/);
  await expect(page.getByRole("heading", { level: 2, name: "Ideas" })).toBeVisible();
  await page.goto("/v2/clientes/aca/contenido?seccion=planes");
  await expect(page.getByRole("grid", { name: /Calendario editorial/ })).toBeVisible();
  expect(errors).toEqual([]);
});

test("materiales vinculados previos: se conservan al editar, se descargan en Archivos y no cruzan clientes", async ({ page }) => {
  const errors: string[] = []; page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/v2/clientes/aca?view=documentos&archivos=biblioteca");
  await page.getByRole("button", { name: "Agregar archivo", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "Ficha de material" });
  await editor.getByLabel("Nombre del material *", { exact: true }).fill("Brief QA de comercios");
  await editor.getByLabel("Tipo de material").selectOption("Archivo");
  await editor.getByLabel("Adjuntar archivo").setInputFiles({ name: "brief-comercios.txt", mimeType: "text/plain", buffer: Buffer.from("Brief QA: comercios adheridos de diciembre") });
  await editor.getByRole("button", { name: "Guardar material" }).click();
  await expect(editor).toHaveCount(0);

  const file=page.getByRole("article",{name:"Brief QA de comercios"});
  await expect(file).toBeVisible();
  const source=(await local(page,"client:aca:knowledge:v1")).sources.find((s:{title:string})=>s.title==="Brief QA de comercios");
  const ref=[{id:source.id,at:new Date().toISOString(),by:"QA"}];
  await page.goto("/v2/clientes/aca/contenido?seccion=calendario&mes=2026-12&vista=semana&fecha=2026-12-07");
  await page.getByRole("button", { name: "Crear contenido el 2026-12-09 a las 10:00" }).click();
  const form=page.getByRole("dialog",{name:"Nuevo contenido",exact:true});
  await form.getByLabel("Título *").fill("QA con referencia histórica");
  await form.getByLabel("Eje temático").selectOption({index:1});
  await form.getByLabel("Idea o concepto").fill("Un recorrido en auto");
  await form.getByRole("checkbox",{name:"Instagram"}).check();
  await form.locator("#piece-format-Instagram").selectOption("Carrusel");
  await form.getByRole("button",{name:"Crear contenido",exact:true}).click();
  await expect(page).toHaveURL(/pieza=PZA-/);
  const key="client:aca:module:contenidos:piezas";
  const id=new URL(page.url()).searchParams.get("pieza");
  // Reproducir un registro de la versión anterior sin reintroducir el selector en la ficha.
  await page.evaluate(({key,id,ref})=>{
    const snapshot=JSON.parse(localStorage.getItem(key)!);
    snapshot.value.find((item:{id:string})=>item.id===id).values.materialesVinculados=JSON.stringify(ref);
    localStorage.setItem(key,JSON.stringify(snapshot));
  },{key:PREFIX+key,id,ref});
  await page.reload();
  await expect(page.getByRole("heading",{name:"QA con referencia histórica"})).toBeVisible();
  await expect(page.getByRole("region",{name:"Materiales vinculados"})).toHaveCount(0);
  await page.getByLabel("Título",{exact:true}).fill("Actualización del título");
  await page.getByRole("button",{name:"Guardar boceto"}).click();
  await page.reload();
  await expect(page.getByLabel("Título",{exact:true})).toHaveValue("Actualización del título");
  const stored=(await local(page,key)).find((item:{id:string})=>item.id===id);
  expect(JSON.parse(stored.values.materialesVinculados)).toEqual(ref);
  expect(JSON.stringify(stored)).not.toContain("Brief QA: comercios");
  await page.goto("/v2/clientes/aca?view=documentos&archivos=biblioteca");
  const [download]=await Promise.all([page.waitForEvent("download"),file.getByRole("button",{name:"Descargar"}).click()]);
  expect(download.suggestedFilename()).toBe("brief-comercios.txt");
  const {readFile}=await import("node:fs/promises");
  expect(await readFile(await download.path(),"utf8")).toBe("Brief QA: comercios adheridos de diciembre");
  await page.goto("/v2/clientes/epsa/contenido?seccion=calendario&pieza="+id);
  await expect(page.getByRole("complementary", { name: "Validación" })).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText("comercios adheridos");
  await page.goto("/v2/clientes/epsa?view=documentos&archivos=biblioteca");
  await expect(page.getByRole("region",{name:"Archivos de la cuenta"})).toBeVisible();
  await expect(file).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("programación local vs. confirmada, publicaciones sin verificar y 390 px sin desborde", async ({ page }) => {
  const errors: string[] = []; page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/v2/clientes/aca/contenido?seccion=calendario&mes=2026-12&pieza=PZA-ACA-D01");
  await expect(page.getByRole("heading", { level: 2, name: "Agenda de beneficios de verano" })).toBeVisible();
  await expect(head(page)).toContainText("Programado");
  await expect(head(page).getByText("Programación local", { exact: true })).toBeVisible();
  await expect(page.locator("main")).not.toContainText("confirmada por Metricool");

  await page.goto("/v2/clientes/aca/contenido?seccion=calendario&vista=lista&periodo=2026-10");
  const published = page.getByRole("row").filter({ hasText: "Reel: asistencia en ruta" });
  await expect(published).toContainText("sin verificar", { ignoreCase: true });
  await published.getByRole("button", { name: "Reel: asistencia en ruta", exact: true }).click();
  await expect(head(page).getByText("Publicación sin verificar")).toBeVisible();
  await expect(page.locator("main")).not.toContainText("verificada por Metricool");

  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ["/v2/clientes/aca/contenido?seccion=calendario&mes=2026-12", "/v2/clientes/aca/contenido?seccion=calendario&vista=lista", "/v2/clientes/aca/contenido?seccion=calendario&vista=tablero", "/v2/clientes/aca/contenido?seccion=ideas", "/v2/clientes/aca/contenido?seccion=calendario&mes=2026-12&pieza=PZA-ACA-D06"]) {
    await page.goto(path);
    await expect(page.locator("main").first()).toBeVisible();
    await noOverflow(page);
  }
  for (const width of [1440, 820]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ["/v2/clientes/aca/contenido?seccion=calendario&mes=2026-12", "/v2/clientes/aca/contenido?seccion=calendario&mes=2026-12&pieza=PZA-ACA-D06"]) { await page.goto(path); await noOverflow(page); }
  }
  expect(errors).toEqual([]);
});
