import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { authMode } from "../../../../lib/auth/config";
import { isSameOrigin } from "../../../../lib/auth/session";
import { requireSupabasePublicConfig } from "../../../../lib/supabase/config";

// El navegador solo lleva esta sesión al endpoint de activación. No habilita /v2.
// Supabase valida al titular en cada paso. La ruta nunca usa el rol de servicio.
const NAME = "avans-activacion";
const PATH = "/auth/activar/sesion";
const isActivation = (key: string) => key === NAME || /^avans-activacion\.\d+$/.test(key);
const json = (body: Record<string, unknown>, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

export async function POST(request: NextRequest) {
  if (authMode() !== "required" || !isSameOrigin(request)) return json({ error: "denied" }, 403);
  if (!request.headers.get("content-type")?.startsWith("application/json") ||
      Number(request.headers.get("content-length")) > 16_384) return json({ error: "invalid" }, 400);

  const body = await request.json().catch(() => null);
  if (!body || !["start", "resume", "save", "code"].includes(body.action)) return json({ error: "invalid" }, 400);

  const jar = await cookies();
  const opts = { path: PATH, httpOnly: true, secure: request.nextUrl.protocol === "https:", sameSite: "strict" as const };
  const values = () => jar.getAll().filter(({ name }) => isActivation(name));
  function clear() {
    for (const { name } of values()) jar.set(name, "", { ...opts, maxAge: 0 });
  }
  function expired() {
    clear();
    return json({ error: "expired" }, 401);
  }
  if (body.action === "start" || body.action === "code") clear();
  else if (!values().some(({ value }) => value)) return json({ error: "missing" }, 401);

  const { url, publishableKey } = requireSupabasePublicConfig();
  const db = createServerClient(url, publishableKey, {
    cookieOptions: { name: NAME, ...opts },
    cookies: {
      getAll: values,
      setAll(changes) {
        for (const { name, value, options } of changes) {
          if (isActivation(name)) jar.set(name, value, { ...opts, maxAge: !value || options.maxAge === 0 ? 0 : 600 });
        }
      },
    },
  });
  const unavailable = () => json({ error: "unavailable" }, 503);
  try {
    if (body.action === "code") {
      // Supabase valida y consume el código. El navegador no elige el tipo de desafío.
      const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
      const token = typeof body.token === "string" ? body.token.trim() : "";
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+$/.test(email) || !/^[0-9]{6,10}$/.test(token)) {
        return json({ error: "code" }, 400);
      }
      const verified = await db.auth.verifyOtp({ email, token, type: "recovery" });
      if (verified.error?.status === 429) return json({ error: "limit" }, 429);
      if (verified.error && (!verified.error.status || verified.error.status >= 500)) return unavailable();
      if (verified.error || !verified.data.session || !verified.data.user?.email_confirmed_at ||
          verified.data.user.email?.toLowerCase() !== email) {
        clear();
        return json({ error: "code" }, 401);
      }
      return json({ verified: true });
    }
    if (body.action === "start") {
      const { access_token, refresh_token, type } = body;
      if (!["invite", "recovery", "signup"].includes(type) ||
          typeof access_token !== "string" || !access_token || access_token.length > 10_000 ||
          typeof refresh_token !== "string" || !refresh_token || refresh_token.length > 2048) {
        return json({ error: "incomplete" }, 400);
      }
      const { data, error } = await db.auth.setSession({ access_token, refresh_token });
      if (error && (error.status === 429 || (error.status ?? 0) >= 500 || error.status === 0)) return unavailable();
      if (error || !data.session) return expired();
    }
    const { data: { user }, error } = await db.auth.getUser();
    if (error && (error.status === 429 || (error.status ?? 0) >= 500 || error.status === 0)) return unavailable();
    if (error || !user?.email_confirmed_at || !user.email) return expired();

    if (body.action !== "save") return json({ id: user.id, email: user.email });
    // Una segunda pestaña puede haber abierto el enlace de otra persona.
    if (user.id !== body.id) return json({ error: "changed" }, 409);
    if (typeof body.password !== "string" || body.password.length < 12 || body.password.length > 128) {
      return json({ error: "weak" }, 400);
    }
    const result = await db.auth.updateUser({ password: body.password });
    if (result.error) {
      if (result.error.status === 401 || result.error.status === 403) return expired();
      if (result.error.code === "same_password") return json({ error: "same" }, 400);
      if (result.error.code === "weak_password") return json({ error: "weak" }, 400);
      return unavailable();
    }
    if (result.data.user?.id !== user.id) return expired();
    try { await db.auth.signOut({ scope: "local" }); } catch { /* La clave ya cambió. */ }
    clear();
    return json({ saved: true });
  } catch {
    return unavailable();
  }
}
