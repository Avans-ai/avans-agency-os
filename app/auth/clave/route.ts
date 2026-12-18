import { NextRequest, NextResponse } from "next/server";
import { authMode } from "../../../lib/auth/config";
import { isSameOrigin } from "../../../lib/auth/session";
import { createSupabaseServerClient } from "../../../lib/supabase/server";
import { safeReturnPath } from "../../v2/os/navigation/return-path";

export async function POST(request: NextRequest) {
  const back = (error: string) => NextResponse.redirect(new URL("/ingresar?error=" + error, request.url), 303);
  if (authMode() !== "required" || !isSameOrigin(request)) return back("credenciales");
  if (Number(request.headers.get("content-length")) > 16384) return back("credenciales");
  try {
    const form = await request.formData();
    const email = String(form.get("email") ?? "").trim().toLowerCase();
    const password = String(form.get("password") ?? "");
    if (!email || email.length > 254 || !password || password.length > 1024) return back("credenciales");
    const db = await createSupabaseServerClient();
    const { data, error } = await db.auth.signInWithPassword({ email, password });
    if (error || !data.user) return back("credenciales");
    const { data: member } = await db.from("organization_members").select("organization_id").eq("user_id",data.user.id).limit(1);
    if (!data.user.email_confirmed_at || !member?.length) {
      await db.auth.signOut({ scope: "local" });
      return back("sin-acceso");
    }
    const path = safeReturnPath(String(form.get("volver") ?? "")) ?? "/v2";
    return NextResponse.redirect(new URL(path, request.url), 303);
  } catch {
    return back("credenciales");
  }
}
