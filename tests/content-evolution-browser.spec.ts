import { openCurrentStage } from "./content-validation-helpers";
import { test, expect, type Page } from "@playwright/test";

/* QA de la evolución de Contenidos (diciembre 2026): alta simplificada, multicanal, formatos por
 * canal, edición y persistencia, wireframe, IA sin simulación, revisión inteligente con bloqueo
 * crítico y excepción, memoria controlada, flujo por roles, comentarios e historial, tareas por
 * responsable, aislamiento entre clientes y 390 px.
 * Los roles de la vista previa son simulados en el navegador: estas pruebas verifican la
 * interfaz y las reglas del dominio, no una autorización de servidor. */
test.use({ actionTimeout: 15000 });
const PREFIX = "avans-os:preview:v1:";
const CAL = (slug: string) => `/v2/clientes/${slug}/contenido?vista=mes&fecha=2026-12-01`;

async function local(page: Page, key: string) {
  return page.evaluate((full) => JSON.parse(localStorage.getItem(full) || "null")?.value, `${PREFIX}${key}`);
}
async function noOverflow(page: Page) {
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
}
async function setRole(page: Page, label: string) {
  await page.getByRole("button", { name: /^Perfil:/ }).click();
  await page.getByRole("group", { name: "Rol simulado" }).getByRole("button", { name: label, exact: true }).click();
  await page.getByRole("button", { name: /^Perfil:/ }).click();
}
const pieceById = async (page: Page, slug: string, id: string) => ((await local(page, `client:${slug}:module:contenidos:piezas`)) || []).find((item: { id: string }) => item.id === id);
const pieceId = (page: Page) => new URL(page.url()).searchParams.get("pieza") || "";

/** Alta desde el día del calendario. Devuelve el código de la pieza creada (queda abierta). */
async function createPiece(page: Page, slug: string, input: { title: string; day?: string; axis?: boolean; idea?: string; formats: Record<string, string> }) {
  await page.goto(CAL(slug));
  await page.getByRole("button", { name: `Crear contenido el ${input.day || "2026-12-09"}` }).click();
  const form = page.getByRole("dialog", { name: "Nuevo contenido", exact: true });
  await form.getByLabel("Título *").fill(input.title);
  if (input.axis) await form.getByLabel("Eje temático").selectOption({ index: 1 });
  if (input.idea) await form.getByLabel("Idea o concepto").fill(input.idea);
  for (const [channel, format] of Object.entries(input.formats)) {
    await form.getByRole("checkbox", { name: channel }).check();
    if ((await form.locator(`#piece-format-${channel}`).inputValue()) !== format) await form.locator(`#piece-format-${channel}`).selectOption(format);
  }
  await form.getByRole("button", { name: "Crear contenido", exact: true }).click();
  await expect(form).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 2, name: input.title })).toBeVisible();
  await expect(page).toHaveURL(/pieza=PZA-/);
  return pieceId(page);
}
async function saveCopy(page: Page, text: string) {
  await page.getByLabel("Copy del contenido").fill(text);
  await page.getByRole("button", { name: "Guardar cambios", exact: true }).click();
  await expect(page.getByRole("button", { name: "Guardar cambios", exact: true })).toBeDisabled();
}
const timeline = (page: Page) => page.getByRole("complementary", { name: "Validación" });
const currentStage = (page: Page) => timeline(page).locator('li[aria-current="step"]');

test("alta simplificada, varios canales, formatos compatibles por canal, edición y persistencia", async ({ page }) => {
  const errors: string[] = []; page.on("pageerror", (error) => errors.push(error.message));
  // Lineamientos > Operación: responsables y validadores por etapa (el cliente puede ser uno de ellos).
  await page.goto("/v2/clientes/aca/contenido?area=lineamientos&tab=operacion");
  await page.getByRole("link",{name:"Editar en el plan de marketing",exact:true}).click();
  await expect(page).toHaveURL(/view=plan.*#plan-contenidos/);
  const stages = page.getByRole("form", { name: "Responsables y validadores por etapa" });
  await stages.getByRole("listitem").filter({ hasText: "Redacción" }).getByLabel("Responsable").selectOption("Lucía Benítez");
  const clientRow = stages.getByRole("listitem").filter({ hasText: "Aprobación del cliente" });
  await clientRow.getByLabel("Responsable").selectOption("Cliente · Contacto de marketing");
  await clientRow.getByLabel(/^Validadores/).fill("Gerencia de ACA");
  await stages.getByRole("button", { name: "Guardar responsables" }).click();
  await expect(stages.getByRole("button", { name: "Guardar responsables" })).toBeDisabled();
  await page.goto(CAL("aca"));
  // La pantalla principal es el calendario: sin tablero, sin franja de métricas ni aviso de Metricool.
  await expect(page.getByRole("grid", { name: /Calendario editorial/ })).toBeVisible();
  await expect(page.getByRole("group", { name: "Vista del calendario" }).getByRole("button")).toHaveText(["Mes", "Semana", "Día", "Lista"]);
  await expect(page.getByText("Metricool no conectado")).toHaveCount(0);

  await page.getByRole("button", { name: "Crear contenido el 2026-12-09" }).click();
  const form = page.getByRole("dialog", { name: "Nuevo contenido", exact: true });
  await expect(form).toContainText("Fecha prevista");
  // Solo los campos acordados: nada de CTA, responsables por pieza ni pedidos al cliente.
  for (const removed of ["CTA", "Copy preliminar", "Responsable", "Bajada explicativa", "Material necesario"]) await expect(form.getByLabel(removed, { exact: true })).toHaveCount(0);
  await expect(form.getByRole("button", { name: "Agregar pedido al cliente" })).toHaveCount(0);

  // Formatos dinámicos por canal; nunca aparece uno incompatible.
  const options = async (channel: string) => (await form.locator(`#piece-format-${channel} option`).allTextContents()).slice(1);
  await form.getByRole("checkbox", { name: "Instagram" }).check();
  expect(await options("Instagram")).toEqual(["Post", "Carrusel", "Reel", "Historia"]);
  await form.getByRole("checkbox", { name: "Facebook" }).check();
  expect(await options("Facebook")).toEqual(["Publicación", "Carrusel", "Reel"]);
  await form.getByRole("checkbox", { name: "LinkedIn" }).check();
  expect(await options("LinkedIn")).toEqual(["Publicación", "Carrusel", "Video"]);
  await form.getByRole("checkbox", { name: "TikTok" }).check();
  expect(await options("TikTok")).toEqual(["Video"]);
  await expect(form.locator("#piece-format-TikTok")).toHaveValue("Video");
  await form.getByRole("checkbox", { name: "TikTok" }).uncheck();
  await expect(form.locator("#piece-format-TikTok")).toHaveCount(0);

  // Validaciones: título obligatorio, formato por canal y URL segura.
  await form.getByRole("button", { name: "Crear contenido", exact: true }).click();
  await expect(form.getByRole("alert")).toHaveText("Completá el título.");
  await form.getByLabel("Título *").fill("QA Evolución multicanal");
  await form.getByRole("button", { name: "Crear contenido", exact: true }).click();
  await expect(form.getByRole("alert")).toContainText(/formato/i);
  await form.locator("#piece-format-Instagram").selectOption("Carrusel");
  await form.locator("#piece-format-Facebook").selectOption("Reel");
  await form.locator("#piece-format-LinkedIn").selectOption("Video");
  await form.getByLabel("Eje temático").selectOption({ index: 1 });
  await form.getByLabel("Idea o concepto").fill("Tres consejos para viajar en verano");
  await form.getByLabel("URL de referencia").fill("javascript:alert(1)");
  await form.getByRole("button", { name: "Crear contenido", exact: true }).click();
  await expect(form.getByRole("alert")).toContainText("http");
  await form.getByLabel("URL de referencia").fill("https://example.com/referencia");
  await form.getByRole("button", { name: "Crear contenido", exact: true }).click();
  await expect(form).toHaveCount(0);

  // Ficha en dos columnas con vista previa por canal.
  await expect(page).toHaveURL(/pieza=PZA-/);
  const id = pieceId(page);
  await expect(page.getByRole("heading", { level: 2, name: "QA Evolución multicanal" })).toBeVisible();
  await expect(page.getByRole("group", { name: "Canales de publicación" }).getByRole("button", { pressed: true })).toHaveCount(3);
  await page.getByRole("group", { name: "Canales de publicación" }).getByRole("button", { name: /LinkedIn/ }).click();
  await expect(page.getByRole("article", { name: "Vista previa en LinkedIn" })).toContainText("Video");
  let stored = await pieceById(page, "aca", id);
  expect(stored).toMatchObject({ source: "manual", values: { estado: "Borrador", fecha: "2026-12-09", referencia: "https://example.com/referencia" } });
  expect(JSON.parse(stored.values.canales)).toEqual(["Instagram", "Facebook", "LinkedIn"]);
  expect(JSON.parse(stored.values.formatos)).toEqual({ Instagram: "Carrusel", Facebook: "Reel", LinkedIn: "Video" });
  // Los responsables salen de Lineamientos > Operación, no del formulario.
  expect(JSON.parse(stored.values.stageOwners)).toMatchObject({ redaccion: "Lucía Benítez", cliente: "Cliente · Contacto de marketing" });
  await timeline(page).getByRole("button", { name: /^Aprobación del cliente/ }).click();
  await expect(timeline(page).getByText(/valida: Gerencia de ACA/)).toBeVisible();

  // Edición y persistencia tras recargar.
  await page.getByLabel("Copy del contenido").fill("Versión específica para LinkedIn.");
  await page.getByRole("group", { name: "Canales de publicación" }).getByRole("button", { name: /Instagram/ }).click();
  await page.getByLabel("Hora de la publicación").fill("16:30");
  await saveCopy(page, "Viajá tranquilo: revisá el auto, cargá la app y llevá la credencial.");
  await page.getByRole("button", { name: "Editar datos" }).click();
  const edit = page.getByRole("dialog", { name: "Editar contenido" });
  await edit.getByLabel("Título *").fill("QA Evolución multicanal editado");
  await edit.getByRole("checkbox", { name: "Facebook" }).uncheck();
  await edit.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(edit).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { level: 2, name: "QA Evolución multicanal editado" })).toBeVisible();
  await expect(page.getByLabel("Copy del contenido")).toHaveValue("Viajá tranquilo: revisá el auto, cargá la app y llevá la credencial.");
  await expect(page.getByRole("group", { name: "Canales de publicación" }).getByRole("button", { pressed: true })).toHaveCount(2);
  stored = await pieceById(page, "aca", id);
  expect(JSON.parse(stored.values.formatos)).toEqual({ Instagram: "Carrusel", LinkedIn: "Video" });
  expect(JSON.parse(stored.values.copysPorCanal)).toEqual({ Instagram: stored.values.copy, LinkedIn: "Versión específica para LinkedIn." });
  expect(stored.values.hora).toBe("16:30");
  await page.getByRole("group", { name: "Canales de publicación" }).getByRole("button", { name: /LinkedIn/ }).click();
  await expect(page.getByLabel("Copy del contenido")).toHaveValue("Versión específica para LinkedIn.");
  // Cambiar este contenido no toca a los demás.
  const others = (await local(page, "client:aca:module:contenidos:piezas")).filter((item: { id: string; values: { titulo: string } }) => item.id !== id && item.values.titulo.startsWith("QA Evolución"));
  expect(others).toHaveLength(0);
  expect(errors).toEqual([]);
});

test("wireframe por formato: se genera, se edita, se guarda, se regenera y la IA no se simula", async ({ page }) => {
  const errors: string[] = []; page.on("pageerror", (error) => errors.push(error.message));
  const id = await createPiece(page, "aca", { title: "QA Wireframe carrusel", axis: true, idea: "Checklist en láminas", formats: { Instagram: "Carrusel", TikTok: "Video" } });
  const gallery = page.getByRole("article", { name: "Vista previa en Instagram" });
  const card = page.getByRole("region", { name: "Boceto preliminar" });
  // El texto de la lámina es editable directamente, sin abrir otro panel.
  await gallery.getByLabel("Título", {exact:true}).click();
  await expect(gallery.getByRole("button", {name:"Generar boceto con IA"})).toBeDisabled();
  await page.locator('details[data-tool="ai"] > summary').click();
  await expect(page.getByLabel("Mejorar con IA")).toContainText("No disponible:");
  expect(await card.getByRole("button", { name: /Ver lámina/ }).count()).toBeGreaterThan(2);
  for(const field of ["Título","Texto","Indicación visual"])await expect(gallery.getByLabel(field,{exact:true})).toBeEditable();
  const headline = gallery.getByLabel("Título",{exact:true});
  const initial = await headline.inputValue();
  await headline.fill("Cambio temporal");
  await gallery.getByRole("button",{name:"Descartar cambios"}).click();
  await expect(headline).toHaveValue(initial);
  await headline.fill("Portada QA: tu checklist de viaje");
  await card.getByRole("combobox").selectOption("mosaic");
  await card.getByRole("button", { name: "Guardar boceto" }).click();
  await page.reload();
  await expect(headline).toHaveValue("Portada QA: tu checklist de viaje");
  await expect(card.locator("[data-layout]:not([data-small])")).toHaveAttribute("data-layout","mosaic");
  await page.getByRole("group",{name:"Canales de publicación"}).getByRole("button",{name:/TikTok/}).click();
  await card.getByRole("button", { name: "Editar boceto" }).click();
  await expect(card.locator('[data-sketch="true"]')).toHaveAttribute("data-aspect", "9:16");
  await card.getByLabel("Duración").fill("0–5 s");
  await card.getByRole("button", { name: "Guardar boceto" }).click();
  const stored = await pieceById(page, "aca", id);
  const wire = JSON.parse(stored.values.wireframe);
  expect(wire).toMatchObject({ channel: "TikTok", format: "Video", aspect: "9:16" });
  expect(wire.frames[0].duration).toBe("0–5 s");
  // El historial registra cada guardado.
  expect(stored.history.map((entry: { text: string }) => entry.text).join(" ")).toMatch(/boceto/i);
  expect(errors).toEqual([]);
});

test("revisión inteligente: crítico bloquea, excepción solo de PM/admin con registro, resolución y memoria controlada", async ({ page }) => {
  const errors: string[] = []; page.on("pageerror", (error) => errors.push(error.message));
  // Lineamientos: una palabra prohibida para ACA.
  await page.goto("/v2/clientes/aca/contenido?area=lineamientos&tab=verbal");
  await page.getByRole("link",{name:"Editar en el plan de marketing",exact:true}).click();
  await expect(page).toHaveURL(/view=plan.*#plan-contenidos/);
  await page.locator("#guide-forbiddenWords").fill("gratis");
  await page.getByRole("button", { name: "Guardar identidad verbal" }).click();
  await expect(page.getByRole("button", { name: "Guardar identidad verbal" })).toBeDisabled();

  const id = await createPiece(page, "aca", { title: "QA Revisión con palabra prohibida", axis: true, idea: "Promoción de verano", formats: { Instagram: "Post" } });
  await saveCopy(page, "Este verano el auxilio es gratis para todos los socios.");
  await openCurrentStage(timeline(page));
  await timeline(page).getByRole("button", { name: "Enviar a revisión interna" }).click();
  const review = page.getByRole("region", { name: "Antes de enviar" });
  await expect(review.getByRole("status")).not.toHaveText("Sin incumplimientos críticos.");
  const critical = review.locator('li[data-severity="critical"]').filter({ hasText: "gratis" });
  await expect(critical).toHaveCount(1);
  await expect(critical).toContainText(/Lineamientos|prohib/i);
  await expect(currentStage(page)).toContainText("Borrador");
  let stored = await pieceById(page, "aca", id);
  expect(stored.values.estado).toBe("Borrador");
  expect(JSON.parse(stored.values.auditRuns)).toHaveLength(1);

  // Content Manager no puede habilitar por excepción.
  await setRole(page, "Content Manager");
  await expect(review.getByLabel(/Excepción autorizada/)).toHaveCount(0);
  // Resolución clasificada como aprendizaje recurrente: queda pendiente de aprobación humana.
  await critical.getByRole("button", { name: "Registrar resolución" }).click();
  await critical.getByLabel("Clasificación").selectOption({ label: "Aprendizaje recurrente" });
  await critical.getByLabel(/^Nota/).fill("No prometer gratuidad: decir «sin costo adicional para socios».");
  await critical.getByRole("button", { name: "Registrar resolución" }).click();
  stored = await pieceById(page, "aca", id);
  expect(JSON.parse(stored.values.auditResolutions)[0]).toMatchObject({ how: "manual", learning: "recurrente" });
  const learnings = await local(page, "client:aca:content-guidelines:learnings");
  expect(learnings[0]).toMatchObject({ kind: "recurrente", status: "pendiente", contentId: id });
  // Los lineamientos no cambiaron solos.
  expect((await local(page, "client:aca:content-guidelines:v2")).values.forbiddenWords).toBe("gratis");

  // Administración registra la excepción con justificación; queda en el historial y habilita el envío.
  await setRole(page, "Administrador");
  await review.getByLabel(/Excepción autorizada/).fill("Corto");
  await expect(review.getByRole("button", { name: "Registrar excepción" })).toBeDisabled();
  await review.getByLabel(/Excepción autorizada/).fill("Lo pidió el cliente por escrito para la campaña de verano.");
  await review.getByRole("button", { name: "Registrar excepción" }).click();
  await expect(review.getByRole("status")).toContainText("Habilitado por excepción");
  await openCurrentStage(timeline(page));
  await timeline(page).getByRole("button", { name: "Enviar a revisión interna" }).click();
  await expect(currentStage(page)).toContainText("Revisión interna de producción");
  stored = await pieceById(page, "aca", id);
  expect(JSON.parse(stored.values.auditExceptions)[0]).toMatchObject({ role: "admin", justification: expect.stringContaining("campaña de verano") });
  expect(stored.history.map((entry: { text: string }) => entry.text).join(" ")).toContain("Registró una excepción");

  // El control es parte de la entrega y el registro persiste sin acciones opcionales.
  await expect(page.getByRole("button", { name: /Volver a revisar|Revisar contenido/ })).toHaveCount(0);
  await expect(review).toHaveCount(0);
  expect(JSON.parse(stored.values.auditRuns)).toHaveLength(1);

  // Memoria controlada: el PM decide en Lineamientos > Aprendizajes.
  await page.goto("/v2/clientes/aca/contenido?area=lineamientos&tab=aprendizajes");
  await page.getByRole("link",{name:"Editar en el plan de marketing",exact:true}).click();
  await expect(page).toHaveURL(/view=plan.*#plan-contenidos/);
  await expect(page.getByText("No prometer gratuidad")).toBeVisible();
  await page.getByRole("button", { name: "Aprobar", exact: true }).first().click();
  await expect.poll(async () => (await local(page, "client:aca:content-guidelines:learnings"))[0].status).toBe("aprobado");
  expect(errors).toEqual([]);
});

test("flujo por roles: Content Manager → PM → Cliente → Content Manager → Diseño, sin saltar etapas, con comentarios, historial y tareas", async ({ page }) => {
  test.setTimeout(180000);
  const errors: string[] = []; page.on("pageerror", (error) => errors.push(error.message));
  const title = "QA Flujo por roles EPSA";
  await page.goto("/v2/clientes/epsa/contenido");
  await setRole(page, "Content Manager");
  const id = await createPiece(page, "epsa", { title, axis: true, idea: "Caso de mantenimiento preventivo", formats: { LinkedIn: "Carrusel" } });
  // Etapas pendientes en gris y solo la vigente con acciones.
  await expect(timeline(page).locator('li[data-status="pending"]')).toHaveCount(7);
  await saveCopy(page, "Mantenimiento preventivo: tres señales para anticipar una parada de planta.");
  await openCurrentStage(timeline(page));
  await timeline(page).getByRole("button", { name: "Enviar a revisión interna" }).click();
  await expect(currentStage(page)).toContainText("Revisión interna de producción");
  // Quien redacta no aprueba su propia propuesta: la etapa es de Project Manager.
  await openCurrentStage(timeline(page));
  await expect(timeline(page).getByRole("button", { name: "Enviar al cliente" })).toHaveCount(0);
  await expect(currentStage(page)).toContainText("Esta etapa la ejecuta project manager");
  await expect(page.getByLabel("Copy del contenido")).toHaveCount(0); // no se edita fuera de Redacción/Ajustes

  await setRole(page, "Project Manager · Valentina Ríos");
  await openCurrentStage(timeline(page));
  await currentStage(page).getByLabel("Nota o comentario").fill("Sumar un dato concreto de horas ahorradas");
  await currentStage(page).getByRole("button", { name: "Comentar" }).click();
  await expect(currentStage(page)).toContainText("Sumar un dato concreto de horas ahorradas");
  await currentStage(page).getByLabel("Nota o comentario").fill("Falta el dato de horas");
  await currentStage(page).getByRole("button", { name: "Solicitar ajustes" }).click();
  await expect(currentStage(page)).toContainText("Ajustes");

  await setRole(page, "Content Manager");
  await saveCopy(page, "Mantenimiento preventivo: tres señales para anticipar una parada y ahorrar 40 horas.");
  await openCurrentStage(timeline(page));
  await timeline(page).getByRole("button", { name: "Reenviar a revisión" }).click();
  await expect(currentStage(page)).toContainText("Revisión interna de producción");
  await setRole(page, "Project Manager · Valentina Ríos");
  await openCurrentStage(timeline(page));
  await timeline(page).getByRole("button", { name: "Enviar al cliente" }).click();
  await expect(currentStage(page)).toContainText("Revisión preliminar del cliente");
  // El equipo no aprueba por el cliente.
  await openCurrentStage(timeline(page));
  await expect(timeline(page).getByRole("button", { name: "Aprobar propuesta" })).toHaveCount(0);

  // Cliente: aprueba en su portal.
  await page.goto(`/v2/portal/epsa?contenido=${id}`);
  const portal = page.getByRole("dialog", { name: `Revisar ${title}` });
  await expect(portal).toContainText("ahorrar 40 horas");
  await portal.getByRole("button", { name: "Aprobar propuesta" }).click();
  await expect(portal).toContainText("Aprobación registrada");

  // Content Manager coordina la producción y envía a Diseño.
  await page.goto(`${CAL("epsa")}&pieza=${id}`);
  await setRole(page, "Content Manager");
  await expect(currentStage(page)).toContainText("Preproducción");
  await page.getByLabel("Indicaciones de diseño *").fill("Tres láminas con iconos técnicos");
  await page.getByRole("button", { name: "Guardar preproducción" }).click();
  await openCurrentStage(timeline(page));
  await timeline(page).getByRole("button", { name: "Enviar a diseño" }).click();
  await expect(currentStage(page)).toContainText("Producción de diseño");
  await openCurrentStage(timeline(page));
  await expect(timeline(page).getByRole("button", { name: "Marcar listo para revisión" })).toHaveCount(0);

  await setRole(page, "Diseñador");
  await openCurrentStage(timeline(page));
  await currentStage(page).getByLabel("Enlace a la pieza").fill("https://example.com/qa-roles-v1.png");
  await timeline(page).getByRole("button", { name: "Marcar listo para revisión" }).click();
  await expect(currentStage(page)).toContainText("Revisión interna del diseño");
  await setRole(page, "Content Manager");
  await openCurrentStage(timeline(page));
  await timeline(page).getByRole("button", { name: "Solicitar aprobación final" }).click();
  await expect(currentStage(page)).toContainText("Aprobación final del cliente");

  await page.goto(`/v2/portal/epsa?contenido=${id}`);
  await page.getByRole("dialog", { name: `Revisar ${title}` }).getByRole("button", { name: "Aprobar pieza final" }).click();
  await expect(page.getByRole("dialog", { name: `Revisar ${title}` })).toContainText("Aprobado para programar");

  await page.goto(`${CAL("epsa")}&pieza=${id}`);
  await openCurrentStage(timeline(page));
  await currentStage(page).getByLabel("Fecha").fill("2026-12-15");
  await currentStage(page).getByLabel("Hora").fill("10:30");
  await timeline(page).getByRole("button", { name: "Marcar programado" }).click();
  await expect(timeline(page).locator('li[data-status="done"]')).toHaveCount(8);

  // Historial conservado: transiciones completas, comentarios por etapa y quién hizo cada paso.
  const stored = await pieceById(page, "epsa", id);
  expect(JSON.parse(stored.values.contentTransitions).map((entry: { to: string }) => entry.to)).toEqual(["Revisión interna de producción", "Ajustes", "Revisión interna de producción", "Revisión preliminar del cliente", "Preproducción", "Producción de diseño", "Revisión interna del diseño", "Aprobación final del cliente", "Aprobado", "Programado"]);
  expect(JSON.parse(stored.values.contentComments).some((entry: { text: string }) => entry.text === "Sumar un dato concreto de horas ahorradas")).toBe(true);
  await expect(timeline(page)).toContainText("Valentina Ríos");
  await expect(timeline(page)).toContainText("Tomás Aguirre");

  // Tareas: una por etapa, sin duplicados, y la vista directa por responsable.
  const workspace = await local(page, "workspace");
  const chain = workspace.tasks.filter((task: { workItem?: { id: string } }) => task.workItem?.id === id);
  expect(new Set(chain.map((task: { id: string }) => task.id)).size).toBe(chain.length);
  expect(chain.filter((task: { status: string }) => task.status !== "Hecho")).toHaveLength(0);
  await page.goto("/v2/clientes/epsa/contenido?seccion=tareas");
  const formats = page.getByRole("group", { name: "Ver tareas" });
  await expect(formats.getByRole("button")).toHaveText(["Por rol / persona","Por módulo","Lista"]);
  await expect(formats.getByRole("button", { name: "Por rol / persona" })).toHaveAttribute("aria-pressed", "true");
  await formats.getByRole("button", { name: "Lista" }).click();
  await expect(page.getByRole("columnheader")).toHaveText(["ID","Tarea","Módulo","Proyecto / objeto","Responsable","Prioridad","Vence","Estado"]);
  await expect(page.getByText("Validaciones", { exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("aislamiento entre clientes, IA sin credenciales en el navegador y 390 px sin desborde", async ({ page, request }) => {
  const errors: string[] = []; page.on("pageerror", (error) => errors.push(error.message));
  const id = await createPiece(page, "aca", { title: "QA Aislamiento ACA", formats: { Instagram: "Reel" } });
  await saveCopy(page, "Copy exclusivo de ACA para la prueba de aislamiento.");
  // EPSA no ve la pieza ni por enlace directo.
  await page.goto(`${CAL("epsa")}&pieza=${id}`);
  await expect(page.getByRole("heading", { level: 2, name: "QA Aislamiento ACA" })).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText("Copy exclusivo de ACA");
  expect((await local(page, "client:epsa:module:contenidos:piezas") || []).some((item: { id: string }) => item.id === id)).toBe(false);
  // Los lineamientos son por cliente.
  await page.goto("/v2/clientes/aca/contenido?area=lineamientos&tab=verbal");
  await page.getByRole("link",{name:"Editar en el plan de marketing",exact:true}).click();
  await expect(page).toHaveURL(/view=plan.*#plan-contenidos/);
  await page.locator("#guide-tone").fill("QA tono exclusivo de ACA");
  await page.getByRole("button", { name: "Guardar identidad verbal" }).click();
  await page.goto("/v2/clientes/epsa/contenido?area=lineamientos&tab=verbal");
  await expect(page.getByRole("region",{name:"Identidad verbal",exact:true})).not.toContainText("QA tono exclusivo de ACA");

  // IA: el estado no expone claves y, sin proveedor, el servidor no inventa respuestas.
  const status = await request.get("/api/content-ai/status");
  const body = await status.text();
  expect(body).not.toMatch(/sk-|api[_-]?key"\s*:\s*"[^"]/i);
  const copy = await request.post("/api/content-ai/copy", { data: { client: "aca", content: { titulo: "x" } } });
  expect([400, 401, 403, 503]).toContain(copy.status());

  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of [CAL("aca"), `${CAL("aca")}&pieza=${id}`, "/v2/clientes/aca/contenido?vista=lista", "/v2/clientes/aca/contenido?area=lineamientos&tab=operacion", "/v2/clientes/aca/contenido?seccion=tareas", "/v2/clientes/aca/contenido?seccion=ideas"]) {
    await page.goto(path);
    await expect(page.locator("main").first()).toBeVisible();
    await noOverflow(page);
  }
  expect(errors).toEqual([]);
});
