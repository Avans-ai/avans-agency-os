export type CatalogCandidate = {
  name: string;
  description: string;
  type: "Producto" | "Servicio";
  category: string;
  catalog: string;
};
export type CatalogExtraction = { items: CatalogCandidate[]; warnings: string[] };

const MAX_ITEMS = 500;
const MAX_TEXT = 1_000;

function decodeEntities(value: string) {
  return value
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_match, code: string) => {
      const point = Number(code);
      return Number.isInteger(point) && point >= 0 && point <= 0x10ffff ? String.fromCodePoint(point) : "�";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_match, code: string) => {
      const point = parseInt(code, 16);
      return Number.isInteger(point) && point >= 0 && point <= 0x10ffff ? String.fromCodePoint(point) : "�";
    });
}
function cleanText(value: unknown) {
  if (typeof value !== "string" && typeof value !== "number") return "";
  return decodeEntities(String(value).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()).slice(0, MAX_TEXT);
}
function safeHttpUrl(value: unknown, baseUrl: string) {
  if (typeof value !== "string" || !value.trim()) return "";
  try {
    const url = new URL(value, baseUrl);
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password ? url.href.slice(0, 2_048) : "";
  } catch {
    return "";
  }
}
function normalizedHeader(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}
function csvRows(input: string) {
  const text = input.replace(/^\uFEFF/, "");
  const first = text.split(/\r?\n/, 1)[0] ?? "";
  const delimiter = [",", ";", "\t"].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === '"') {
      if (quoted && text[i + 1] === '"') { cell += '"'; i += 1; }
      else quoted = !quoted;
    } else if (char === delimiter && !quoted) {
      row.push(cell.trim()); cell = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && text[i + 1] === "\n") i += 1;
      row.push(cell.trim()); cell = "";
      if (row.some(Boolean)) rows.push(row);
      row = [];
    } else cell += char;
  }
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}
function fromCsv(input: string, sourceUrl: string): CatalogCandidate[] {
  const rows = csvRows(input);
  if (rows.length < 2) return [];
  const headers = rows[0].map(normalizedHeader);
  const find = (patterns: RegExp[]) => headers.findIndex((header) => patterns.some((pattern) => pattern.test(header)));
  const nameIndex = find([/name|nombre|producto|servicio|title|item|articulo/]);
  if (nameIndex < 0) throw new Error("El CSV no tiene una columna reconocible de nombre, producto o servicio.");
  const descriptionIndex = find([/descripcion|description|detalle|detail/]);
  const typeIndex = find([/^(type|tipo)$/]);
  const categoryIndex = find([/^(category|categoria|producttype)$/]);
  const urlIndex = find([/url|link|permalink|catalogo|catalog/]);
  return rows.slice(1).map((row): CatalogCandidate => ({
    name: cleanText(row[nameIndex]),
    description: cleanText(descriptionIndex >= 0 ? row[descriptionIndex] : ""),
    type: /servicio|service/i.test(typeIndex >= 0 ? row[typeIndex] : "") ? "Servicio" : "Producto",
    category: cleanText(categoryIndex >= 0 ? row[categoryIndex] : ""),
    catalog: safeHttpUrl(urlIndex >= 0 ? row[urlIndex] : "", sourceUrl),
  })).filter((item) => item.name);
}
function productFromObject(value: Record<string, unknown>, sourceUrl: string): CatalogCandidate | null {
  const types = Array.isArray(value["@type"]) ? value["@type"].map(String) : [String(value["@type"] ?? "")];
  const name = cleanText(value.name ?? value.title ?? value.product_name ?? value.productName ?? value.service_name);
  if (!name) return null;
  const type = types.some((entry) => /service/i.test(entry)) || /^(service|servicio)$/i.test(String(value.type ?? value.product_type ?? "")) ? "Servicio" : "Producto";
  const categoryValue = value.category ?? value.product_type ?? value.productType ?? "";
  const category = Array.isArray(categoryValue) ? categoryValue.map(cleanText).filter(Boolean).join(" · ") : cleanText(categoryValue);
  const offers = value.offers && typeof value.offers === "object" ? value.offers as Record<string, unknown> : {};
  return {
    name,
    description: cleanText(value.description ?? value.body_html ?? value.bodyHtml),
    type,
    category,
    catalog: safeHttpUrl(value.url ?? value.link ?? value.permalink ?? offers.url, sourceUrl),
  };
}
function fromJson(value: unknown, sourceUrl: string): CatalogCandidate[] {
  const output: CatalogCandidate[] = [];
  const seenObjects = new Set<object>();
  function visit(node: unknown, forced = false, depth = 0) {
    if (depth > 10 || output.length >= MAX_ITEMS * 2 || !node || typeof node !== "object") return;
    if (seenObjects.has(node as object)) return;
    seenObjects.add(node as object);
    if (Array.isArray(node)) {
      for (const item of node) visit(item, forced, depth + 1);
      return;
    }
    const record = node as Record<string, unknown>;
    const types = Array.isArray(record["@type"]) ? record["@type"].map(String) : [String(record["@type"] ?? "")];
    const hasProductSignals = ["sku", "offers", "price", "product_type", "productType", "category", "url", "permalink"].some((key) => key in record);
    if (types.some((entry) => /product|service/i.test(entry)) || (forced && ("name" in record || "title" in record)) || (hasProductSignals && ("name" in record || "title" in record))) {
      const item = productFromObject(record, sourceUrl);
      if (item) output.push(item);
    }
    for (const key of ["@graph", "itemListElement", "item", "products", "items", "results", "data", "catalog", "product", "service"]) {
      if (key in record) visit(record[key], ["itemListElement", "products", "items", "results", "data", "catalog"].includes(key), depth + 1);
    }
  }
  visit(value);
  return output;
}
function fromHtml(input: string, sourceUrl: string): CatalogCandidate[] {
  const output: CatalogCandidate[] = [];
  const scripts = input.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  for (const match of scripts) {
    try { output.push(...fromJson(JSON.parse(decodeEntities(match[1].trim())), sourceUrl)); } catch { /* A broken JSON-LD block does not invalidate other structured data. */ }
  }
  return output;
}
function fromXml(input: string, sourceUrl: string): CatalogCandidate[] {
  const output: CatalogCandidate[] = [];
  for (const match of input.matchAll(/<(?:item|entry)\b[^>]*>([\s\S]*?)<\/(?:item|entry)>/gi)) {
    const block = match[1];
    const field = (name: string) => cleanText(block.match(new RegExp(`<(?:\\w+:)?${name}\\b[^>]*>([\\s\\S]*?)<\\/(?:\\w+:)?${name}>`, "i"))?.[1] ?? "");
    const name = field("title");
    if (!name) continue;
    const link = block.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*\/?\s*>/i)?.[1] || field("link");
    output.push({ name, description: field("description") || field("summary"), type: "Producto", category: field("category"), catalog: safeHttpUrl(link, sourceUrl) });
  }
  return output;
}
export function extractCatalogContent(input: string, contentType: string, sourceUrl: string): CatalogExtraction {
  if (!input.trim()) throw new Error("La URL no devolvió contenido.");
  if (input.length > 4_000_000) throw new Error("El catálogo supera el límite de lectura de 4 MB.");
  const type = contentType.toLowerCase();
  let items: CatalogCandidate[] = [];
  if (/csv|comma-separated/.test(type) || (!/html|json|xml/.test(type) && /^[^\n]+[,;\t][^\n]+/.test(input))) {
    items = fromCsv(input, sourceUrl);
  } else if (/json/.test(type) || /^[\s]*[\[{]/.test(input)) {
    try { items = fromJson(JSON.parse(input), sourceUrl); }
    catch { items = fromHtml(input, sourceUrl); }
  } else if (/xml|rss|atom/.test(type)) {
    items = fromXml(input, sourceUrl);
  } else if (/html/.test(type) || /<html|<script/i.test(input)) {
    items = fromHtml(input, sourceUrl);
  }
  const unique = new Map<string, CatalogCandidate>();
  for (const item of items) {
    const key = (item.catalog || item.name).trim().toLocaleLowerCase();
    if (item.name && !unique.has(key)) unique.set(key, item);
    if (unique.size >= MAX_ITEMS) break;
  }
  if (!unique.size) throw new Error("No se detectaron productos o servicios. La URL debe exponer un feed CSV/JSON, XML o datos estructurados Schema.org.");
  const warnings = items.length > MAX_ITEMS ? [`Se limitaron los resultados a ${MAX_ITEMS} registros.`] : [];
  return { items: [...unique.values()], warnings };
}
