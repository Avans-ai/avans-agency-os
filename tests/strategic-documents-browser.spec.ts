import { test, expect, type Page } from "@playwright/test";
test.use({ actionTimeout: 15000 });

async function knowledge(page: Page, slug = "epsa") {
  return page.evaluate(
    (slug) =>
      JSON.parse(localStorage.getItem(`avans-os:preview:v1:client:${slug}:knowledge:v1`) || "null")?.value,
    slug,
  );
}
/** Los módulos activos se abren desde el resumen de Inicio (ya no son pestañas de la navegación principal). */
function dailyNav(page: Page, _name: string) {
  void _name;
  return page.getByRole("region", { name: "Resumen de módulos" });
}

test("service modules: add with scope and confirmation, persist after reload, feed navigation and Plan, deactivate keeping data, isolate clients", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/v2/clientes/aca");
  await page.getByRole("button", { name: "+ Agregar módulo de servicio" }).click();
  const dialog = page.getByRole("dialog");
  const web = dialog.locator("li").filter({ has: page.getByText("Desarrollo web", { exact: true }) }).first();
  await web.getByRole("checkbox").first().check();
  await expect(web.locator("p", { hasText: "Plan de Marketing:" })).toContainText("Sitemap");
  await dialog.getByRole("button", { name: /^Guardar 1 cambio/ }).click();
  await expect(dialog.getByRole("alert")).toContainText("Describí el alcance contratado");
  await web.getByLabel(/Alcance contratado/).fill("Landing de captación y mantenimiento mensual");
  await web.getByLabel("Fecha de inicio").fill("2026-11-16");
  await dialog.getByRole("button", { name: /^Guardar 1 cambio/ }).click();
  await expect(dialog.getByRole("alert")).toContainText("Confirmá que los cambios de alcance");
  await dialog.getByRole("checkbox", { name: /Confirmo que los cambios/ }).check();
  await dialog.getByRole("button", { name: /^Guardar 1 cambio/ }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(dailyNav(page, "ACA").getByRole("link", { name: /Desarrollo web/ })).toBeVisible();
  await page.reload();
  await expect(dailyNav(page, "ACA").getByRole("link", { name: /Desarrollo web/ })).toBeVisible();
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("avans-os:preview:v1:client:aca:service-modules") || "null")?.value);
  expect(stored.modules["desarrollo-web"]).toMatchObject({ active: true, kind: "contracted", startDate: "2026-11-16" });
  expect(stored.modules["desarrollo-web"].history.length).toBeGreaterThan(0);
  await page.goto("/v2/clientes/aca?view=plan");
  await expect(page.getByRole("navigation", { name: "Índice de Plan de Marketing" }).getByRole("link")).toHaveText(["Estrategia general"]);
  await page.goto("/v2/clientes/aca/desarrollo-web?area=lineamientos");
  await expect(page.getByRole("heading", { name: "Lineamientos de este módulo" })).toBeVisible();
  await page.goto("/v2/clientes/aca?view=gestion");
  await page.getByRole("button", { name: "Gestionar módulos" }).click();
  const web2 = page.getByRole("dialog").locator("li").filter({ has: page.getByText("Desarrollo web", { exact: true }) }).first();
  await web2.getByRole("checkbox").first().uncheck();
  await page.getByRole("dialog").getByRole("checkbox", { name: /Confirmo que los cambios/ }).check();
  await page.getByRole("dialog").getByRole("button", { name: /^Guardar 1 cambio/ }).click();
  await page.goto("/v2/clientes/aca/desarrollo-web?area=lineamientos");
  await expect(page.getByRole("heading", { name: /Desarrollo web no está activo/ })).toBeVisible();
  const after = await page.evaluate(() => JSON.parse(localStorage.getItem("avans-os:preview:v1:client:aca:service-modules") || "null")?.value);
  expect(after.modules["desarrollo-web"]).toMatchObject({ active: false, scope: "Landing de captación y mantenimiento mensual" });
  await page.goto("/v2/clientes/epsa");
  await expect(dailyNav(page, "EPSA / Line Up").getByRole("link", { name: /Desarrollo web/ })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("operative role cannot manage modules; assigned PM can", async ({ page }) => {
  await page.goto("/v2/clientes/epsa");
  await page.getByRole("button", { name: /^Perfil:/ }).click();
  await page.getByRole("group", { name: "Rol simulado" }).getByRole("button", { name: "Ejecutiva de cuentas", exact: true }).click();
  await page.getByRole("button", { name: /^Perfil:/ }).click();
  await expect(page.getByRole("button", { name: "+ Agregar módulo de servicio" })).toHaveCount(0);
  await page.getByRole("button", { name: /^Perfil:/ }).click();
  await page.getByRole("group", { name: "Rol simulado" }).getByRole("button", { name: "Project Manager · Valentina Ríos", exact: true }).click();
  await page.getByRole("button", { name: /^Perfil:/ }).click();
  await expect(page.getByRole("button", { name: "+ Agregar módulo de servicio" })).toBeVisible();
});

test("Cuestionario inicial se integra en la Ficha y Discovery ofrece un mapa visual del negocio", async ({ page }) => {
  await page.goto("/v2/clientes/epsa?view=ficha");
  await expect(page.getByRole("tab", { name: "Cuestionario inicial", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByLabel("¿Qué cobertura tiene?", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Enviar respuestas a revisión", exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Discovery del negocio" }).click();
  await expect(page).toHaveURL(/ficha=discovery/);
  const index = page.getByRole("navigation", { name: "Índice de Discovery del negocio" });
  await expect(index.getByRole("link")).toHaveText(["Empresa", "Datos", "Unidades", "Productos", "Proceso comercial", "Segmentación", "ICP B2B", "ICP B2C", "Fuentes"]);
  await expect(page.getByRole("navigation", { name: "Mapa del negocio" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Empresa/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Oferta/ })).toBeVisible();

  await page.goto("/v2/clientes/epsa?view=cuestionario");
  await expect(page).toHaveURL(/view=ficha&ficha=cuestionario/);
  await page.goto("/v2/clientes/epsa?view=ficha#discovery-cuestionario");
  await expect(page).toHaveURL(/view=ficha&ficha=cuestionario/);
  await page.goto("/v2/clientes/epsa/discovery");
  await expect(page.getByRole("heading", { name: "Discovery del negocio", exact: true })).toBeVisible();
});

for (const [view, label, first] of [
  ["benchmark", "Índice de Benchmark", "Marcas"],
  ["plan", "Índice de Plan de Marketing", "Estrategia general"],
] as const) {
  test(`${view} is a continuous document with sticky index and active section`, async ({ page }) => {
    await page.goto(`/v2/clientes/epsa?view=${view}`);
    const index = page.getByRole("navigation", { name: label });
    await expect(index.getByRole("link").first()).toHaveText(first);
    const links = index.getByRole("link");
    const last = links.last();
    await last.click();
    await expect(last).toHaveAttribute("aria-current", "location");
    // El scroll suave puede seguir en curso cuando cambia aria-current: esperar a que el índice quede fijo.
    await expect.poll(async () => (await index.boundingBox())!.y).toBeLessThan(200);
    const box = await index.boundingBox();
    expect(box!.y).toBeGreaterThanOrEqual(0);
    await expect(page.getByRole("tab")).toHaveCount(0);
  });
}
