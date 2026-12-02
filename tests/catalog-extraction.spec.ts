import { test, expect } from "@playwright/test";
import { extractCatalogContent } from "../lib/catalog/extract";

test("extracts product and service rows from CSV with semicolon separators", () => {
  const result = extractCatalogContent(
    "Nombre;Descripción;Tipo;Categoría;URL\nPlan Inicial;Acceso básico;Producto;Planes;https://example.com/plan-inicial\nAsesoría;Acompañamiento;Servicio;Consultoría;",
    "text/csv; charset=utf-8",
    "https://example.com/catalogo.csv",
  );
  expect(result.items).toHaveLength(2);
  expect(result.items[0]).toMatchObject({
    name: "Plan Inicial",
    description: "Acceso básico",
    type: "Producto",
    category: "Planes",
    catalog: "https://example.com/plan-inicial",
  });
  expect(result.items[1]).toMatchObject({ name: "Asesoría", type: "Servicio" });
});

test("extracts public product arrays from JSON feeds and deduplicates repeated URLs", () => {
  const result = extractCatalogContent(
    JSON.stringify({
      products: [
        { id: 1, name: "Producto A", description: "Descripción A", sku: "A-1", permalink: "/productos/a" },
        { id: 2, title: "Producto B", product_type: "Accesorios", url: "https://example.com/b" },
        { id: 3, name: "Producto A duplicado", sku: "A-1", permalink: "/productos/a" },
      ],
    }),
    "application/json",
    "https://example.com/wp-json/catalog",
  );
  expect(result.items).toHaveLength(2);
  expect(result.items[0].catalog).toBe("https://example.com/productos/a");
  expect(result.items[1]).toMatchObject({ name: "Producto B", category: "Accesorios" });
});

test("extracts Schema.org Product and Service data from HTML JSON-LD", () => {
  const html = `<!doctype html><html><head>
    <script type="application/ld+json">
      {"@context":"https://schema.org","@type":"Product","name":"Equipo industrial","description":"Equipo de alta presión","sku":"EQ-01","url":"https://example.com/equipo"}
    </script>
    <script type="application/ld+json">
      {"@context":"https://schema.org","@type":"Service","name":"Mantenimiento preventivo","description":"Servicio anual"}
    </script>
  </head></html>`;
  const result = extractCatalogContent(html, "text/html; charset=utf-8", "https://example.com/catalogo");
  expect(result.items).toHaveLength(2);
  expect(result.items[0]).toMatchObject({ name: "Equipo industrial", type: "Producto" });
  expect(result.items[1]).toMatchObject({ name: "Mantenimiento preventivo", type: "Servicio" });
});

test("does not invent records when a page has no structured catalog", () => {
  expect(() => extractCatalogContent("<html><body><h1>Empresa</h1></body></html>", "text/html", "https://example.com"))
    .toThrow(/No se detectaron productos o servicios/);
});
