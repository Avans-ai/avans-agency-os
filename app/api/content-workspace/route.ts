import { NextResponse } from "next/server";
import { isSameOrigin, requireApiAuth } from "../../../lib/auth/session";
import { createSupabaseServerClient } from "../../../lib/supabase/server";

export async function POST(request: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;
  const admin = auth.ctx?.memberships.find(
    (m) => m.role === "admin" && m.organizationSlug === "avans",
  );
  if (!admin || !isSameOrigin(request))
    return new Response("Acceso denegado", { status: 403 });
  if (
    Number(request.headers.get("content-length")) > 8192 ||
    !request.headers
      .get("content-type")
      ?.startsWith("application/x-www-form-urlencoded")
  )
    return new Response("Solicitud inválida", { status: 400 });
  const raw = (await request.formData()).get("name");
  const name = typeof raw === "string" ? raw.trim().replace(/\s+/g, " ") : "";
  if (name.length < 2 || name.length > 100)
    return new Response("Revisá el nombre de la cuenta.", { status: 400 });
  const slug =
    (name
      .normalize("NFKD")
      .toLowerCase()
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .slice(0, 48)
      .replace(/^-|-$/g, "") || "cuenta") +
    "-" +
    crypto.randomUUID().slice(0, 8);
  const db = await createSupabaseServerClient();
  const { error } = await db
    .from("clients")
    .insert({ organization_id: admin.organizationId, name, slug });
  if (error)
    return new Response(
      "No se pudo crear la cuenta. Volvé a Clientes e intentá de nuevo.",
      { status: 503 },
    );
  return NextResponse.redirect(
    new URL("/v2/clientes/" + slug + "/contenido", request.url),
    303,
  );
}
