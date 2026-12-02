import { NextResponse } from "next/server";
import { canManageClient, canReadClient } from "../../../lib/auth/authorize";
import { isSameOrigin, requireApiAuth } from "../../../lib/auth/session";
import { createSupabaseAdminClient } from "../../../lib/supabase/admin";
import { createSupabaseServerClient } from "../../../lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BUCKET = "avans-client-files";
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const NO_STORE = { "Cache-Control": "private, no-store" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SLUG = /^[a-z0-9][a-z0-9-]{0,62}$/;
const MIME_BY_EXTENSION: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv",
  txt: "text/plain",
  md: "text/markdown",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  mp4: "video/mp4",
  mov: "video/quicktime",
  mp3: "audio/mpeg",
  wav: "audio/wav",
};
const CATEGORIES = new Set([
  "Identidad de marca", "Logos", "Manuales", "Tipografías", "Colores",
  "Fotografías", "Videos", "Catálogos", "Brochures", "Fichas técnicas",
  "Material comercial", "Presentaciones", "Documentos institucionales", "Otros",
]);

type ClientRow = { id: string; organization_id: string; slug: string };
type CloudFileRow = {
  id: string;
  organization_id: string;
  client_id: string;
  storage_path: string;
  title: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  category: string;
  folder: string;
  description: string;
  uploaded_by: string | null;
  created_at: string;
};

function jsonError(error: string, status: number, message?: string) {
  return NextResponse.json({ error, ...(message ? { message } : {}) }, { status, headers: NO_STORE });
}

async function resolveClient(slug: string, ctx: NonNullable<Extract<Awaited<ReturnType<typeof requireApiAuth>>, { ok: true; mode: "required" }>["ctx"]>): Promise<ClientRow | null> {
  if (!SLUG.test(slug)) throw new Error("INVALID_CLIENT");
  const organizationIds = ctx.memberships.map((membership) => membership.organizationId);
  if (!organizationIds.length) return null;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("clients")
    .select("id,organization_id,slug")
    .eq("slug", slug)
    .in("organization_id", organizationIds)
    .limit(2);
  if (error) throw new Error("CLIENT_LOOKUP_FAILED");
  if (!data?.length) return null;
  if (data.length !== 1) throw new Error("AMBIGUOUS_CLIENT");
  return data[0] as ClientRow;
}

function safeFileName(value: string) {
  return value
    .split(/[\\/]/)
    .pop()!
    .normalize("NFKC")
    .replace(/[\u0000-\u001f\u007f<>:"|?*\u202a-\u202e\u2066-\u2069]/g, "_")
    .slice(0, 160)
    .trim() || "archivo";
}

function fileType(fileName: string) {
  const extension = fileName.split(".").pop()?.toLowerCase() ?? "";
  return MIME_BY_EXTENSION[extension] ? { extension, mimeType: MIME_BY_EXTENSION[extension] } : null;
}

function cloudRecord(row: CloudFileRow) {
  return {
    id: row.id,
    title: row.title,
    fileName: row.file_name,
    mimeType: row.mime_type,
    size: Number(row.size_bytes),
    category: row.category,
    folder: row.folder,
    description: row.description,
    uploadedAt: row.created_at,
    uploadedBy: row.uploaded_by ?? "",
    storage: "cloud" as const,
  };
}

async function authorizedClient(slug: string, ctx: NonNullable<Extract<Awaited<ReturnType<typeof requireApiAuth>>, { ok: true; mode: "required" }>["ctx"]>, manage = false) {
  let client: ClientRow | null;
  try {
    client = await resolveClient(slug, ctx);
  } catch (error) {
    const code = error instanceof Error ? error.message : "";
    if (code === "INVALID_CLIENT") return { error: jsonError(code, 400) } as const;
    if (code === "AMBIGUOUS_CLIENT") return { error: jsonError(code, 409, "El cliente no es único dentro de las organizaciones de esta cuenta.") } as const;
    return { error: jsonError("CLIENT_LOOKUP_FAILED", 503) } as const;
  }
  if (!client) return { error: jsonError("CLIENT_NOT_FOUND", 404) } as const;
  const allowed = manage
    ? canManageClient(ctx, client.organization_id, client.id)
    : canReadClient(ctx, client.organization_id, client.id);
  if (!allowed) return { error: jsonError("FORBIDDEN_CLIENT", 403) } as const;
  return { client } as const;
}

export async function GET(request: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;
  const url = new URL(request.url);
  const slug = url.searchParams.get("clientSlug") ?? "";
  if (auth.mode === "preview") {
    if (url.searchParams.has("fileId")) return jsonError("PREVIEW_LOCAL_ONLY", 409);
    return NextResponse.json({ mode: "preview", files: [] }, { headers: NO_STORE });
  }
  const access = await authorizedClient(slug, auth.ctx, false);
  if ("error" in access) return access.error;
  const fileId = url.searchParams.get("fileId");
  let admin;
  try {
    admin = createSupabaseAdminClient();
  } catch {
    return jsonError("FILE_STORAGE_NOT_CONFIGURED", 503, "Falta configurar el acceso privado a Supabase Storage.");
  }
  if (fileId) {
    if (!UUID.test(fileId)) return jsonError("INVALID_FILE_ID", 400);
    const { data: row, error } = await admin
      .from("client_files")
      .select("id,organization_id,client_id,storage_path,title,file_name,mime_type,size_bytes,category,folder,description,uploaded_by,created_at")
      .eq("id", fileId)
      .eq("organization_id", access.client.organization_id)
      .eq("client_id", access.client.id)
      .maybeSingle();
    if (error) return jsonError("FILE_LOOKUP_FAILED", 503);
    if (!row) return jsonError("FILE_NOT_FOUND", 404);
    const { data, error: downloadError } = await admin.storage.from(BUCKET).download(row.storage_path);
    if (downloadError || !data) return jsonError("FILE_DOWNLOAD_FAILED", 502);
    const inline = /^image\/(png|jpeg|webp)$/.test(row.mime_type);
    return new Response(data, {
      headers: {
        ...NO_STORE,
        "Content-Type": row.mime_type || "application/octet-stream",
        "Content-Length": String(row.size_bytes),
        "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(row.file_name)}`,
        "X-Content-Type-Options": "nosniff",
      },
    });
  }
  const { data, error } = await admin
    .from("client_files")
    .select("id,organization_id,client_id,storage_path,title,file_name,mime_type,size_bytes,category,folder,description,uploaded_by,created_at")
    .eq("organization_id", access.client.organization_id)
    .eq("client_id", access.client.id)
    .order("created_at", { ascending: false });
  if (error) return jsonError("FILE_LIST_FAILED", 503);
  return NextResponse.json({ mode: "cloud", files: (data ?? []).map((row) => cloudRecord(row as CloudFileRow)) }, { headers: NO_STORE });
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return jsonError("FORBIDDEN_ORIGIN", 403);
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;
  if (auth.mode === "preview") return jsonError("PREVIEW_LOCAL_ONLY", 409);
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > MAX_FILE_BYTES + 32_000) return jsonError("FILE_TOO_LARGE", 413);
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonError("INVALID_MULTIPART", 400);
  }
  const slug = String(form.get("clientSlug") ?? "");
  const id = String(form.get("id") ?? "");
  const title = String(form.get("title") ?? "").trim().slice(0, 180);
  const categoryInput = String(form.get("category") ?? "Otros");
  const folder = String(form.get("folder") ?? "").trim().slice(0, 80);
  const description = String(form.get("description") ?? "").trim().slice(0, 1200);
  const value = form.get("file");
  if (!UUID.test(id)) return jsonError("INVALID_FILE_ID", 400);
  if (!(value instanceof File)) return jsonError("FILE_REQUIRED", 400);
  if (!value.size) return jsonError("EMPTY_FILE", 400);
  if (value.size > MAX_FILE_BYTES) return jsonError("FILE_TOO_LARGE", 413);
  const fileName = safeFileName(value.name);
  const detected = fileType(fileName);
  if (!detected) return jsonError("UNSUPPORTED_FILE_TYPE", 415, "Formato no admitido. Usá PDF, Office, CSV, texto, imágenes o audio/video comunes.");
  const category = CATEGORIES.has(categoryInput) ? categoryInput : "Otros";
  const access = await authorizedClient(slug, auth.ctx, true);
  if ("error" in access) return access.error;
  let admin;
  try {
    admin = createSupabaseAdminClient();
  } catch {
    return jsonError("FILE_STORAGE_NOT_CONFIGURED", 503, "Falta configurar el acceso privado a Supabase Storage.");
  }
  const storagePath = `${access.client.organization_id}/${access.client.id}/${id}`;
  const bytes = new Uint8Array(await value.arrayBuffer());
  const { error: uploadError } = await admin.storage.from(BUCKET).upload(storagePath, bytes, {
    contentType: detected.mimeType,
    upsert: false,
    cacheControl: "3600",
  });
  if (uploadError) return jsonError("FILE_UPLOAD_FAILED", 502, uploadError.message);
  const { data: row, error: insertError } = await admin
    .from("client_files")
    .insert({
      id,
      organization_id: access.client.organization_id,
      client_id: access.client.id,
      storage_path: storagePath,
      title: title || fileName,
      file_name: fileName,
      mime_type: detected.mimeType,
      size_bytes: value.size,
      category,
      folder,
      description,
      uploaded_by: auth.ctx.userId,
    })
    .select("id,title,file_name,mime_type,size_bytes,category,folder,description,uploaded_by,created_at")
    .single();
  if (insertError || !row) {
    await admin.storage.from(BUCKET).remove([storagePath]).catch(() => undefined);
    return jsonError("FILE_METADATA_SAVE_FAILED", 502);
  }
  return NextResponse.json({ file: { ...cloudRecord({ ...row, id, organization_id: access.client.organization_id, client_id: access.client.id, storage_path: storagePath } as CloudFileRow) } }, { headers: NO_STORE });
}

export async function DELETE(request: Request) {
  if (!isSameOrigin(request)) return jsonError("FORBIDDEN_ORIGIN", 403);
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;
  if (auth.mode === "preview") return jsonError("PREVIEW_LOCAL_ONLY", 409);
  let body: { clientSlug?: unknown; fileId?: unknown };
  try {
    body = await request.json();
  } catch {
    return jsonError("INVALID_REQUEST", 400);
  }
  const slug = typeof body.clientSlug === "string" ? body.clientSlug : "";
  const fileId = typeof body.fileId === "string" ? body.fileId : "";
  if (!UUID.test(fileId)) return jsonError("INVALID_FILE_ID", 400);
  const access = await authorizedClient(slug, auth.ctx, true);
  if ("error" in access) return access.error;
  let admin;
  try {
    admin = createSupabaseAdminClient();
  } catch {
    return jsonError("FILE_STORAGE_NOT_CONFIGURED", 503);
  }
  const { data: row, error } = await admin
    .from("client_files")
    .select("storage_path")
    .eq("id", fileId)
    .eq("organization_id", access.client.organization_id)
    .eq("client_id", access.client.id)
    .maybeSingle();
  if (error) return jsonError("FILE_LOOKUP_FAILED", 503);
  if (!row) return jsonError("FILE_NOT_FOUND", 404);
  const { error: removeError } = await admin.storage.from(BUCKET).remove([row.storage_path]);
  if (removeError) return jsonError("FILE_DELETE_FAILED", 502);
  const { error: deleteError } = await admin
    .from("client_files")
    .delete()
    .eq("id", fileId)
    .eq("organization_id", access.client.organization_id)
    .eq("client_id", access.client.id);
  if (deleteError) return jsonError("FILE_METADATA_DELETE_FAILED", 502);
  return NextResponse.json({ success: true }, { headers: NO_STORE });
}
