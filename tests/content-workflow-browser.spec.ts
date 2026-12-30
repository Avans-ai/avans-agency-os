import { openCurrentStage } from "./content-validation-helpers";
import { test, expect, type Page } from "@playwright/test";
import { expectChain, openOf, type ChainTask } from "./task-chain-helpers";

/* Ciclo completo de un contenido: eje reutilizable cargado en Lineamientos, alta simplificada,
 * dos vueltas de ajustes (propuesta y diseño), una cadena de tareas, calendario, historial y
 * recarga. También la conversión de ideas y el alta por día. */
test.use({ actionTimeout: 15000 });
const timeline = (page: Page) => page.getByRole("complementary", { name: "Validación" });
const current = (page: Page) => timeline(page).locator('li[aria-current="step"]');
async function transition(page: Page, action: string, next: string, note?: string) {
  await openCurrentStage(timeline(page));
  if (note) await current(page).getByLabel("Nota o comentario").fill(note);
  await current(page).getByRole("button", { name: action, exact: true }).click();
  // Programado cierra todas las etapas: el estado se lee en el encabezado de la ficha.
  if (next === "Programado") await expect(page.getByRole("heading", { level: 2 }).locator("xpath=..")).toContainText(next);
  else await expect(current(page)).toContainText(next);
}
async function contentData(page: Page) { return page.evaluate(() => JSON.parse(localStorage.getItem("avans-os:preview:v1:client:epsa:module:contenidos:piezas") || "null")?.value); }

test("reusable axis from Lineamientos and full content cycle, both adjustment loops, one task chain, calendar, history and reload", async ({ page }) => {
  test.setTimeout(180000);
  const errors: string[] = []; page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/v2/clientes/epsa/contenido?area=lineamientos&tab=estrategia");
  await page.getByRole("link",{name:"Editar en el plan de marketing",exact:true}).click();
  await expect(page).toHaveURL(/view=plan.*#plan-contenidos/);
  await page.getByRole("button", { name: "Nuevo eje temático", exact: true }).click();
  const axis = page.getByRole("dialog", { name: "Nuevo eje temático", exact: true });
  await axis.getByLabel(/^Eje/).fill("QA Procesos y diferenciales");
  await axis.getByLabel("Descripción", { exact: true }).fill("Explicar el proceso propio y los beneficios para cada cliente.");
  await axis.getByLabel("Perfil o audiencia", { exact: true }).fill("Responsables de compras");
  await axis.getByLabel("Participación objetivo (%)", { exact: true }).fill("25");
  await axis.getByRole("button", { name: "Guardar en este navegador", exact: true }).click();
  await expect(axis).toHaveCount(0);
  await expect(page.getByText("QA Procesos y diferenciales").first()).toBeVisible();
  const createdAxis = await page.evaluate(() => JSON.parse(localStorage.getItem("avans-os:preview:v1:client:epsa:module:contenidos:ejes")!).value.find((item: { values: { nombre: string } }) => item.values.nombre === "QA Procesos y diferenciales"));
  expect(createdAxis).toMatchObject({ client: "epsa", collection: "ejes", source: "manual", values: { estado: "Activo", participacion: "25" } });

  await page.goto("/v2/clientes/epsa/contenido?vista=mes&fecha=2026-11-01");
  await page.getByRole("button", { name: "Crear contenido el 2026-11-26", exact: true }).click();
  const modal = page.getByRole("dialog", { name: "Nuevo contenido", exact: true });
  await modal.getByLabel("Título *").fill("QA Proceso completo");
  await modal.getByLabel("Eje temático").selectOption({ label: "QA Procesos y diferenciales" });
  await modal.getByLabel("Idea o concepto").fill("Explicar nuestro proceso con tres pasos");
  await modal.getByRole("checkbox", { name: "LinkedIn" }).check();
  await modal.locator("#piece-format-LinkedIn").selectOption("Carrusel");
  await modal.getByRole("button", { name: "Crear contenido", exact: true }).click();
  await expect(page.getByRole("heading", { level: 2, name: "QA Proceso completo" })).toBeVisible();
  await page.getByLabel("Copy del contenido").fill("Conocé cómo trabajamos para mejorar los resultados.");
  await page.getByRole("button", { name: "Guardar cambios", exact: true }).click();

  await transition(page, "Enviar a revisión interna", "Revisión interna de producción");
  await transition(page, "Enviar al cliente", "Revisión preliminar del cliente");
  await transition(page, "Solicitar ajustes", "Ajustes", "Aclarar el diferencial");
  await page.getByLabel("Copy del contenido").fill("Nuestro diferencial es acompañarte en cada paso.");
  await page.getByRole("button", { name: "Guardar cambios", exact: true }).click();
  await transition(page, "Reenviar a revisión", "Revisión interna de producción");
  await transition(page, "Enviar al cliente", "Revisión preliminar del cliente");
  await transition(page, "Aprobar propuesta", "Preproducción");
  // Sin indicaciones de diseño no se envía a Diseño.
  await openCurrentStage(timeline(page));
  await current(page).getByRole("button", { name: "Enviar a diseño", exact: true }).click();
  await expect(page.getByText(/Completá indicaciones de diseño/)).toBeVisible();
  await page.getByLabel("Indicaciones de diseño *").fill("Tres láminas con iconos y titular grande");
  await page.getByRole("button", { name: "Guardar preproducción", exact: true }).click();
  await expect(page.getByText(/listo para diseño/)).toBeVisible();
  await transition(page, "Enviar a diseño", "Producción de diseño");
  await openCurrentStage(timeline(page));
  await current(page).getByLabel("Enlace a la pieza").fill("https://example.com/qa-design-v1.pdf");
  await current(page).getByLabel("Versión").fill("v1");
  await transition(page, "Marcar listo para revisión", "Revisión interna del diseño");
  await transition(page, "Solicitar aprobación final", "Aprobación final del cliente");
  await transition(page, "Solicitar ajustes", "Ajustes", "Aumentar el título de la placa");
  await openCurrentStage(timeline(page));
  await current(page).getByLabel("Enlace a la pieza").fill("https://example.com/qa-design-v2.pdf");
  await current(page).getByLabel("Versión").fill("v2");
  await transition(page, "Reenviar a revisión", "Revisión interna del diseño");
  await transition(page, "Solicitar aprobación final", "Aprobación final del cliente");
  await transition(page, "Aprobar pieza final", "Aprobado");
  await openCurrentStage(timeline(page));
  await current(page).getByLabel("Fecha").fill("2026-11-26");
  await current(page).getByLabel("Hora").fill("10:30");
  await transition(page, "Marcar programado", "Programado");

  const records = await contentData(page);
  const record = records.find((item: { values: { titulo: string } }) => item.values.titulo === "QA Proceso completo");
  expect(record.values).toMatchObject({ estado: "Programado", version: "v2", archivoDiseno: "https://example.com/qa-design-v2.pdf", eje: createdAxis.id });
  expect(JSON.parse(record.values.contentTransitions)).toHaveLength(14);
  const tasks = await page.evaluate(() => JSON.parse(localStorage.getItem("avans-os:preview:v1:workspace")!).value.tasks);
  // Una tarea por etapa (revisiones, ajustes, diseño…) en una sola cadena: sin duplicados y todas completadas al programar.
  const chain = tasks.filter((task: ChainTask) => task.workItem?.id === record.id);
  expect(expectChain(chain).status).toBe("Hecho");
  expect(openOf(chain)).toHaveLength(0);
  expect(chain.filter((task: ChainTask) => task.workflow?.stage === "Ajustes").length).toBeGreaterThanOrEqual(2);
  // Las decisiones siguen visibles en Validación y el registro completo se guarda en la pieza.
  await expect(timeline(page)).toContainText("Aclarar el diferencial");
  await expect(page.getByText("Historial completo y uso de IA")).toHaveCount(0);
  expect(JSON.parse(record.values.contentChanges).some((entry:{requestedBy?:string})=>!!entry.requestedBy)).toBe(true);
  await page.reload();
  await expect(page.getByRole("heading", { level: 2 }).locator("xpath=..")).toContainText("Programado");
  await page.locator("summary").filter({hasText:"Datos de la propuesta"}).click();
  await expect(page.getByText("QA Procesos y diferenciales", { exact: true }).first()).toBeVisible();

  await page.goto("/v2/clientes/epsa/contenido?vista=mes&fecha=2026-11-01");
  await page.getByRole("group", { name: "Canal", exact: true }).getByRole("button", { name: /LinkedIn/ }).click();
  await expect(page.getByRole("button", { name: /QA Proceso completo/ })).toBeVisible();
  await page.getByRole("button", { name: "Semana", exact: true }).click();
  await page.getByRole("button", { name: "Hoy", exact: true }).click();
  await page.goto("/v2/clientes/epsa/contenido?vista=semana&fecha=2026-11-24");
  await expect(page.getByLabel("Agenda semanal")).toContainText("QA Proceso completo");
  await page.getByRole("button", { name: "Día", exact: true }).click();
  await expect(page.getByLabel("Agenda diaria")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.goto("/v2/clientes/aca/contenido?vista=lista");
  await expect(page.getByRole("button", { name: "QA Proceso completo", exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("idea conversion preserves source and prevents a second conversion; daily date creates a draft", async ({ page }) => {
  await page.goto("/v2/clientes/epsa/contenido?seccion=ideas");
  await page.getByRole("button", { name: "Nueva idea", exact: true }).click();
  const modal = page.getByRole("dialog", { name: "Nueva idea", exact: true });
  await modal.getByLabel("Idea", { exact: false }).first().fill("QA Idea del benchmark");
  await expect(modal.getByRole("combobox")).toHaveCount(0);
  await modal.getByRole("button", {name:"Guardar idea",exact:true}).click();
  await expect(modal).toHaveCount(0);
  await page.reload();
  const card = page.getByRole("article").filter({ has: page.getByRole("heading", { name: "QA Idea del benchmark", exact: true }) });
  await card.getByRole("button", { name: "Planificar contenido" }).click();
  const conversion = page.getByRole("dialog", { name: "Planificar idea como contenido" });
  // El alta simplificada trae el título y la referencia de la idea; faltan canal y formato.
  await expect(conversion.getByLabel("Título *")).toHaveValue("QA Idea del benchmark");
  await expect(conversion.getByLabel("URL de referencia")).toHaveValue("");
  await conversion.getByLabel("URL de referencia").fill("https://example.com/referencia");
  await conversion.getByRole("checkbox", { name: "Instagram" }).check();
  await conversion.locator("#piece-format-Instagram").selectOption("Reel");
  await conversion.getByRole("button", { name: "Crear contenido" }).click();
  await expect(conversion).toHaveCount(0);
  await expect(card.getByRole("link", { name: "Abrir contenido" })).toBeVisible();
  await expect(card.getByRole("button", { name: "Planificar contenido" })).toHaveCount(0);
  const record = (await contentData(page)).find((item: { values: { titulo: string } }) => item.values.titulo === "QA Idea del benchmark");
  expect(record.values).toMatchObject({ origen: "Equipo", referencia: "https://example.com/referencia", estado: "Borrador", canal: "Instagram", formato: "Reel" });
  expect(record.values.ideaId).toBeTruthy();
  await page.goto("/v2/clientes/epsa/contenido?vista=mes&fecha=2026-11-01");
  await page.getByRole("button", { name: "Crear contenido el 2026-11-27", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Nuevo contenido" })).toContainText("Fecha prevista");
  await expect(page.getByRole("dialog", { name: "Nuevo contenido" })).toContainText("27 de noviembre");
});

test("Ideas en proyecto · la ficha conserva el contexto y desde Inicio se elige de nuevo",async({page})=>{
  const title="Contenidos always-on Q4";
  const idea="Una nota en el proyecto abierto";
  const button=page.getByRole("button",{name:"Nueva idea",exact:true});
  const dialog=page.getByRole("dialog",{name:"Nueva idea"});
  await page.goto("/v2/proyectos/contenidos-always-on-q4");
  await button.click();
  await expect(dialog).toContainText(title);
  await expect(dialog.getByRole("combobox")).toHaveCount(0);
  await dialog.getByRole("textbox",{name:"Idea",exact:true}).fill(idea);
  await dialog.getByRole("button",{name:"Guardar idea"}).click();
  await expect(dialog).toHaveCount(0);
  await page.goto("/v2/clientes/epsa/contenido?seccion=ideas");
  await expect(page.getByRole("article").filter({hasText:idea})).toContainText(title);
  await page.goto("/v2");
  await button.click();
  const selector=dialog.getByRole("combobox",{name:"Proyecto"});
  await expect(selector).toHaveValue("");
  await expect(selector).toContainText(title);
});
