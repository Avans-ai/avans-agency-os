import { test, expect } from "@playwright/test";
import { openCurrentStage } from "./content-validation-helpers";

test("Inicio filtra piezas reales de cada mes y estado en la lista y en el calendario", async ({
  page,
}, info) => {
  await page.clock.setFixedTime(new Date("2026-12-21T16:00:00Z"));
  await page.setViewportSize({ width: 1440, height: 980 });
  await page.goto("/v2/clientes/aca");
  const chart = page.getByRole("region", { name: "Salud de contenidos" });
  await expect(chart.getByRole("link", { name: /enero 2027/i })).toBeVisible();
  const segment = chart.locator('a[href*="etapa="]').first();
  await expect(segment).toBeVisible();
  const monthTotal = Number(await segment.locator("../..").locator("strong").innerText());
  const title = (await segment.getAttribute("aria-label"))!.split(" · ");
  const href = new URL((await segment.getAttribute("href"))!, page.url());
  await chart.screenshot({ path: info.outputPath("salud.png") });
  await segment.click();
  const table = page.getByRole("table", { name: "Contenidos planificados" });
  const rows = table.locator("tbody tr");
  await expect(rows).toHaveCount(Number(title[2]));
  await expect(rows.first()).toContainText(title[1]);
  await expect(table.getByRole("columnheader")).toHaveText([
    "Contenido",
    "Estado",
    "Canales",
    "Tipo / formato",
    "Eje temático",
    "Publicación",
    "Responsable",
  ]);
  await page.getByRole("button", { name: "Limpiar filtros" }).click();
  await expect(
    page.getByRole("combobox", { name: "Período", exact: true }),
  ).toHaveValue(href.searchParams.get("mes")!);
  await expect(rows).toHaveCount(monthTotal);
  const names = await rows
    .locator("button[data-piece]")
    .evaluateAll((els) => els.map((e) => e.getAttribute("data-piece")));
  expect(new Set(names).size).toBe(names.length);
  expect(names.length).toBeGreaterThan(2);
  await table.scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("tabla.png") });
  await page
    .getByRole("group", { name: "Vista del calendario" })
    .getByRole("button", { name: "Mes", exact: true })
    .click();
  await expect(page.getByRole("grid")).toBeVisible();
  expect(new URL(page.url()).searchParams.get("mes")).toBe(
    href.searchParams.get("mes"),
  );
  await page
    .getByRole("group", { name: "Vista del calendario" })
    .getByRole("button", { name: "Lista" })
    .click();
  await expect(rows).toHaveCount(names.length);
  await page.setViewportSize({ width: 390, height: 844 });
  await rows.first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("lista-movil.png") });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await rows.first().getByRole("button").click();
  await page.getByRole("button", { name: "← Volver a planificación" }).click();
  await expect(rows).toHaveCount(names.length);
});
test("un boceto con un término prohibido o un error de red no entrega la pieza al gestor", async ({
  page,
}, info) => {
  const root = "/v2/clientes/aca/contenido";
  await page.goto(root + "?area=lineamientos&tab=verbal");
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await page
    .getByRole("link", { name: "Editar en el plan de marketing" })
    .click();
  await page.locator("#guide-forbiddenWords").fill("sorteo");
  await page.getByRole("button", { name: "Guardar identidad verbal" }).click();
  await expect(
    page.getByRole("button", { name: "Guardar identidad verbal" }),
  ).toBeDisabled();
  await page
    .getByRole("link", { name: "Ver en Contenidos", exact: true })
    .click();
  await expect(page.getByText("sorteo", { exact: true })).toBeVisible();
  await page.goto(root + "?mes=2026-12");
  await page
    .getByRole("button", { name: "Crear contenido el 2026-12-09" })
    .click();
  const modal = page.getByRole("dialog", {
    name: "Nuevo contenido",
    exact: true,
  });
  await modal.getByLabel("Título *").fill("Prueba del circuito editorial");
  await modal.getByLabel("Eje temático").selectOption({ index: 1 });
  await modal
    .getByLabel("Idea o concepto")
    .fill("Consejos para manejar con lluvia");
  await modal.getByRole("checkbox", { name: "Instagram" }).check();
  await modal.locator("#piece-format-Instagram").selectOption("Carrusel");
  await modal
    .getByRole("button", { name: "Crear contenido", exact: true })
    .click();
  await page.getByRole("button", { name: "Editar boceto" }).click();
  const card = page.getByRole("region", { name: "Boceto preliminar" });
  const slide = card.getByRole("button", {name:"Ver lámina 2"});
  await slide.click();
  const text = card.getByLabel("Texto", { exact: true });
  await text.fill("Participá del sorteo");
  await card.getByRole("button", { name: "Guardar boceto" }).click();
  await expect(text).toHaveValue("Participá del sorteo");
  await card.screenshot({ path: info.outputPath("boceto.png") });
  await page
    .getByLabel("Copy del contenido")
    .fill("Cuando llueve, aumentá la distancia de frenado.");
  const timeline = page.getByRole("complementary", { name: "Validación" });
  await openCurrentStage(timeline);
  const send = timeline.getByRole("button", {
    name: "Enviar a revisión interna",
  });
  await send.click();
  const panel = page.getByRole("region", { name: "Antes de enviar" });
  await expect(panel.locator('li[data-severity="critical"]')).toContainText(
    "Boceto · Instagram · cuadro 2",
  );
  await expect(timeline.locator('li[aria-current="step"]')).toContainText(
    "Borrador",
  );
  await page.reload();
  await expect(page.getByLabel("Copy del contenido")).toHaveValue(
    "Cuando llueve, aumentá la distancia de frenado.",
  );
  await page.getByRole("button", { name: "Editar boceto" }).click();
  await slide.click();
  await text.fill("Circulá con las luces bajas.");
  await card.getByRole("button", { name: "Guardar boceto" }).click();
  await page.route("**/api/content-ai/audit", (route) =>
    route.fulfill({ status: 503, json: { message: "Prueba sin conexión" } }),
  );
  await openCurrentStage(timeline);
  await send.click();
  await expect(panel).toContainText("La revisión quedó incompleta");
  await expect(timeline.locator('li[aria-current="step"]')).toContainText(
    "Borrador",
  );
  await page.unroute("**/api/content-ai/audit");
  await send.click();
  await expect(timeline.locator('li[aria-current="step"]')).toContainText(
    "Revisión interna de producción",
  );
});

test("El resumen publicado y el plan usan la misma guía y la edición conserva su sección", async ({page},info)=>{
  const root = "/v2/clientes/epsa";
  await page.goto(root+"?view=plan&tab=estrategia#plan-contenidos");
  const section = page.locator("#plan-contenidos");
  const nav = page.getByRole("navigation",{name:"Secciones de lineamientos"});
  await section.getByLabel("Público objetivo",{exact:true}).fill("Comercios que venden a otras provincias");
  await section.getByLabel("Objetivos de comunicación",{exact:true}).fill("Explicar cómo preparar un envío");
  await section.getByRole("button",{name:"Guardar estrategia",exact:true}).click();
  await expect(section.getByRole("button",{name:"Guardar estrategia",exact:true})).toBeDisabled();
  await nav.getByRole("button",{name:"Identidad verbal",exact:true}).click();
  await section.getByLabel("Tono",{exact:true}).fill("Directo y cercano");
  await section.getByLabel("Palabras prohibidas",{exact:true}).fill("indestructible");
  await section.getByRole("button",{name:"Guardar identidad verbal",exact:true}).click();
  await expect(section.getByRole("button",{name:"Guardar identidad verbal",exact:true})).toBeDisabled();
  await nav.getByRole("button",{name:"Resumen",exact:true}).click();
  const summary = page.getByRole("region",{name:"Resumen editorial"});
  const expected=["Comercios que venden a otras provincias","Explicar cómo preparar un envío","Directo y cercano","indestructible"];
  for(const text of expected)await expect(summary).toContainText(text);
  await page.getByRole("link",{name:"Ver en Contenidos",exact:true}).click();
  await expect(page).toHaveURL(/epsa\/contenido.*area=lineamientos/);
  await page.reload();
  for(const text of expected)await expect(summary).toContainText(text);
  await expect(page.locator("#editorial-overview").locator("form,textarea,input,select")).toHaveCount(0);
  for(const width of [1440,390]){
    await page.setViewportSize({width,height:900});
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const cards = summary.getByRole("article");
    await expect(cards).toHaveCount(3);
    expect(await cards.evaluateAll(nodes=>new Set(nodes.map(el=>el.getBoundingClientRect().left)).size)).toBe(width===1440?3:1);
    await page.locator("#editorial-overview").screenshot({path:info.outputPath("resumen-"+width+".png")});
  }
  await summary.getByRole("button",{name:"Ver todas las reglas"}).click();
  await expect(page.getByRole("region",{name:"Identidad verbal",exact:true})).toContainText("indestructible");
  await page.getByRole("link",{name:"Editar en el plan de marketing"}).click();
  await expect(page).toHaveURL(/epsa.*view=plan.*tab=verbal#plan-contenidos/);
  await expect(section.getByLabel("Tono",{exact:true})).toHaveValue("Directo y cercano");
  await expect(section.getByRole("heading",{name:"Do's & don'ts"})).toHaveCount(1);
  await page.goto("/v2/clientes/aca/contenido?area=lineamientos");
  await expect(page.getByRole("link",{name:"Editar en el plan de marketing"})).toBeVisible();
  await expect(page.locator("#editorial-overview")).not.toContainText("Comercios que venden a otras provincias");
});
