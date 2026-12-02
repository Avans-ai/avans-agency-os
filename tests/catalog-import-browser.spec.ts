import { test, expect, type Page } from "@playwright/test";

async function knowledge(page: Page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem("avans-os:preview:v1:client:epsa:knowledge:v1") || "null")?.value);
}

test("imports CSV products and reads a public catalog URL without creating duplicate offerings", async ({ page }) => {
  await page.goto("/v2/clientes/epsa?view=ficha&ficha=productos");
  await page.getByRole("button", { name: "Importar CSV / Excel", exact: true }).click();
  let panel = page.getByRole("dialog");
  await panel.getByLabel("Archivo CSV o Excel").setInputFiles({
    name: "catalogo-qa.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("Nombre;Descripción;Tipo;Categoría;URL\nPlan Inicial;Acceso básico;Producto;Planes;https://example.com/plan-inicial"),
  });
  await expect(panel.getByText(/1 filas detectadas/)).toBeVisible();
  await panel.getByRole("button", { name: "Importar 1 filas", exact: true }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole("article", { name: "Plan Inicial", exact: true })).toBeVisible();

  await page.route("**/api/catalog-extract", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        sourceUrl: "https://example.com/catalogo",
        warnings: [],
        items: [
          { name: "Plan Inicial", description: "Duplicado", type: "Producto", category: "Planes", catalog: "https://example.com/plan-inicial" },
          { name: "Servicio Premium", description: "Acompañamiento integral", type: "Servicio", category: "Consultoría", catalog: "https://example.com/servicio-premium" },
        ],
      }),
    });
  });
  await page.getByRole("button", { name: "Importar desde URL", exact: true }).click();
  panel = page.getByRole("dialog");
  await panel.getByLabel("URL pública del catálogo").fill("https://example.com/catalogo");
  await panel.getByRole("button", { name: "Leer URL", exact: true }).click();
  await expect(panel.getByText(/2 registros detectados/)).toBeVisible();
  await expect(panel.getByRole("button", { name: "Importar 1 registros", exact: true })).toBeEnabled();
  await panel.getByRole("button", { name: "Importar 1 registros", exact: true }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole("article", { name: "Servicio Premium", exact: true })).toBeVisible();
  await expect(page.getByRole("article", { name: "Plan Inicial", exact: true })).toHaveCount(1);

  const saved = await knowledge(page);
  expect(saved.discovery.offerings.filter((item: { name: string }) => item.name === "Plan Inicial")).toHaveLength(1);
  expect(saved.discovery.offerings.find((item: { name: string }) => item.name === "Servicio Premium")).toMatchObject({ type: "Servicio", status: "Borrador" });
  expect(saved.sources.some((source: { externalUrl: string }) => source.externalUrl === "https://example.com/catalogo")).toBe(true);
});
