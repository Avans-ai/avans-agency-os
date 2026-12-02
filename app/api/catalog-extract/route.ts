import { lookup as dnsLookup } from "node:dns";
import { isIP } from "node:net";
import { request as httpsRequest } from "node:https";
import type { LookupFunction, LookupAddress } from "node:dns";
import { NextResponse } from "next/server";
import { canManageClient, type AuthContext } from "../../../lib/auth/authorize";
import { isSameOrigin, requireApiAuth } from "../../../lib/auth/session";
import { createSupabaseServerClient } from "../../../lib/supabase/server";
import { extractCatalogContent } from "../../../lib/catalog/extract";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };
const MAX_REQUEST_BYTES = 8_000;
const MAX_RESPONSE_BYTES = 4_000_000;
const WINDOW_MS = 5 * 60_000;
const MAX_REQUESTS = 8;
const SLUG = /^[a-z0-9][a-z0-9-]{0,62}$/;
const hits = new Map<string, number[]>();

function jsonError(error: string, status: number, message?: string) {
  return NextResponse.json({ error, ...(message ? { message } : {}) }, { status, headers: NO_STORE });
}
function limited(key: string) {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((at) => now - at < WINDOW_MS);
  recent.push(now);
  hits.set(key, recent);
  return recent.length > MAX_REQUESTS;
}
function publicIp(address: string) {
  const family = isIP(address);
  if (family === 4) {
    const parts = address.split(".").map(Number);
    if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
    const value = parts.reduce((acc, part) => ((acc << 8) | part) >>> 0, 0);
    const blocked: Array<[number, number]> = [
      [0x00000000, 8], [0x0a000000, 8], [0x64400000, 10], [0x7f000000, 8],
      [0xa9fe0000, 16], [0xac100000, 12], [0xc0000000, 24], [0xc0000200, 24],
      [0xc0a80000, 16], [0xc6120000, 15], [0xc6336400, 24], [0xcb007100, 24],
      [0xe0000000, 4], [0xf0000000, 4],
    ];
    return !blocked.some(([network, bits]) => {
      const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
      return (value & mask) === (network & mask);
    });
  }
  if (family === 6) {
    const normalized = address.toLowerCase().split("%")[0];
    if (normalized === "::" || normalized === "::1" || normalized.startsWith("::ffff:")) return false;
    if (normalized.startsWith("2001:db8:") || normalized.startsWith("2002:") || normalized.startsWith("2001:0:")) return false;
    if (/^(fc|fd|fe[89ab]|ff)/.test(normalized)) return false;
    // Public IPv6 unicast addresses are in 2000::/3.
    return /^[23]/.test(normalized);
  }
  return false;
}
async function resolvePublicAddress(hostname: string): Promise<LookupAddress> {
  const addresses = await dnsLookup(hostname, { all: true, verbatim: true });
  if (!addresses.length || addresses.some((entry) => !publicIp(entry.address))) throw new Error("UNSAFE_DESTINATION");
  return addresses.find((entry) => entry.family === 4) ?? addresses[0];
}
type FetchResult = { status: number; location: string; contentType: string; contentEncoding: string; body: string };
async function fetchOnce(url: URL): Promise<FetchResult> {
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) throw new Error("UNSAFE_URL");
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  const address = await resolvePublicAddress(hostname);
  const pinnedLookup = ((_host: string, _options: unknown, callback: (error: NodeJS.ErrnoException | null, address: string, family: number) => void) => {
    callback(null, address.address, address.family);
  }) as unknown as LookupFunction;
  return new Promise((resolve, reject) => {
    let total = 0;
    let overflow = false;
    const chunks: Buffer[] = [];
    const request = httpsRequest({
      protocol: "https:",
      hostname,
      port: 443,
      servername: hostname,
      path: `${url.pathname}${url.search}`,
      method: "GET",
      lookup: pinnedLookup,
      maxHeaderSize: 16 * 1024,
      headers: {
        "User-Agent": "AvansCatalogReader/1.0",
        Accept: "text/html,application/json,text/csv,application/xml,text/xml,application/rss+xml,application/atom+xml;q=0.9",
        "Accept-Encoding": "identity",
      },
    }, (response) => {
      const status = response.statusCode ?? 0;
      const location = String(response.headers.location ?? "");
      if ([301, 302, 303, 307, 308].includes(status)) {
        response.resume();
        resolve({ status, location, contentType: "", contentEncoding: "", body: "" });
        return;
      }
      const contentLength = Number(response.headers["content-length"] ?? 0);
      if (contentLength > MAX_RESPONSE_BYTES) {
        response.destroy();
        reject(new Error("CATALOG_TOO_LARGE"));
        return;
      }
      response.on("data", (chunk: Buffer | string) => {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        total += buffer.length;
        if (total > MAX_RESPONSE_BYTES) {
          overflow = true;
          response.destroy(new Error("CATALOG_TOO_LARGE"));
          return;
        }
        chunks.push(buffer);
      });
      response.on("error", reject);
      response.on("end", () => {
        if (overflow) return reject(new Error("CATALOG_TOO_LARGE"));
        resolve({
          status,
          location: "",
          contentType: String(response.headers["content-type"] ?? ""),
          contentEncoding: String(response.headers["content-encoding"] ?? "identity"),
          body: Buffer.concat(chunks).toString("utf8"),
        });
      });
    });
    request.setTimeout(12_000, () => request.destroy(new Error("CATALOG_TIMEOUT")));
    request.on("error", reject);
    request.end();
  });
}
async function fetchPublicCatalog(input: string) {
  let current: URL;
  try { current = new URL(input); } catch { throw new Error("INVALID_URL"); }
  if (!/^https:$/.test(current.protocol) || current.username || current.password || current.port && current.port !== "443") throw new Error("UNSAFE_URL");
  for (let redirect = 0; redirect <= 3; redirect += 1) {
    const response = await fetchOnce(current);
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      if (!response.location || redirect === 3) throw new Error("TOO_MANY_REDIRECTS");
      current = new URL(response.location, current);
      continue;
    }
    if (response.status !== 200) throw new Error("SOURCE_UNAVAILABLE");
    if (response.contentEncoding && response.contentEncoding !== "identity") throw new Error("UNSUPPORTED_CONTENT_ENCODING");
    if (!/html|json|csv|xml|rss|atom|text\/plain/i.test(response.contentType)) throw new Error("UNSUPPORTED_CONTENT_TYPE");
    return { body: response.body, contentType: response.contentType, finalUrl: current.href };
  }
  throw new Error("TOO_MANY_REDIRECTS");
}
async function authorizeClient(slug: string, ctx: AuthContext) {
  if (!SLUG.test(slug)) return { error: jsonError("INVALID_CLIENT", 400) } as const;
  const organizationIds = ctx.memberships.map((membership) => membership.organizationId);
  if (!organizationIds.length) return { error: jsonError("NO_MEMBERSHIP", 403) } as const;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.from("clients")
    .select("id,organization_id,slug")
    .eq("slug", slug)
    .in("organization_id", organizationIds)
    .limit(2);
  if (error) return { error: jsonError("CLIENT_LOOKUP_FAILED", 503) } as const;
  if (!data?.length) return { error: jsonError("CLIENT_NOT_FOUND", 404) } as const;
  if (data.length !== 1) return { error: jsonError("AMBIGUOUS_CLIENT", 409) } as const;
  const client = data[0] as { id: string; organization_id: string; slug: string };
  if (!canManageClient(ctx, client.organization_id, client.id)) return { error: jsonError("FORBIDDEN_CLIENT", 403) } as const;
  return { client } as const;
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return jsonError("FORBIDDEN_ORIGIN", 403);
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  const key = auth.mode === "required" ? `user:${auth.ctx.userId}` : `ip:${ip}`;
  if (limited(key)) return jsonError("RATE_LIMITED", 429, "Demasiadas lecturas seguidas. Probá en unos minutos.");
  const text = await request.text();
  if (text.length > MAX_REQUEST_BYTES) return jsonError("PAYLOAD_TOO_LARGE", 413);
  let body: unknown;
  try { body = JSON.parse(text); } catch { return jsonError("INVALID_REQUEST", 400); }
  if (!body || typeof body !== "object") return jsonError("INVALID_REQUEST", 400);
  const input = body as { url?: unknown; clientSlug?: unknown };
  if (typeof input.url !== "string" || input.url.length > 2_048) return jsonError("INVALID_URL", 400);
  if (auth.mode === "required") {
    const access = await authorizeClient(typeof input.clientSlug === "string" ? input.clientSlug : "", auth.ctx);
    if ("error" in access) return access.error;
  }
  try {
    const fetched = await fetchPublicCatalog(input.url);
    const extraction = extractCatalogContent(fetched.body, fetched.contentType, fetched.finalUrl);
    return NextResponse.json({ sourceUrl: fetched.finalUrl, ...extraction }, { headers: NO_STORE });
  } catch (error) {
    const code = error instanceof Error ? error.message : "CATALOG_READ_FAILED";
    const safeMessages: Record<string, string> = {
      INVALID_URL: "Ingresá una URL HTTPS válida.",
      UNSAFE_URL: "Por seguridad, solo se leen URLs HTTPS públicas en el puerto estándar.",
      UNSAFE_DESTINATION: "El dominio resuelve a una dirección privada o no pública y no puede consultarse.",
      CATALOG_TOO_LARGE: "La fuente supera el límite de lectura de 4 MB.",
      CATALOG_TIMEOUT: "La fuente tardó demasiado en responder.",
      TOO_MANY_REDIRECTS: "La fuente tiene demasiadas redirecciones.",
      SOURCE_UNAVAILABLE: "La fuente respondió con un estado que no permite leer el catálogo.",
      UNSUPPORTED_CONTENT_ENCODING: "La fuente usa una compresión no admitida.",
      UNSUPPORTED_CONTENT_TYPE: "La URL no devuelve HTML, JSON, CSV o XML compatible.",
    };
    const status = code === "UNSAFE_URL" || code === "UNSAFE_DESTINATION" || code === "INVALID_URL" ? 400 : code === "CATALOG_TIMEOUT" || code === "SOURCE_UNAVAILABLE" ? 502 : 422;
    return jsonError(code, status, safeMessages[code] || (error instanceof Error ? error.message : "No se pudo leer el catálogo."));
  }
}
