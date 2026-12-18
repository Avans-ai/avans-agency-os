"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import s from "../../ingresar/ingresar.module.css";

type Account = { id: string; email: string };
type Result = { error?: string; id?: string; email?: string; saved?: boolean };
const messages: Record<string, string> = {
  expired: "El enlace venció o ya se usó. Si lo abriste en otro navegador, volvé a esa pestaña para terminar.",
  missing: "Usá el código o el enlace del último correo. Si ya abriste el enlace, continuá en ese mismo navegador.",
  incomplete: "El enlace está incompleto. Abrilo directamente desde el último correo o pedí uno nuevo.",
  changed: "La cuenta cambió en otra pestaña. Verificá el correo antes de continuar.",
  weak: "Elegí una contraseña más segura de entre 12 y 128 caracteres.",
  same: "Elegí una contraseña diferente de la anterior.",
  unavailable: "No pudimos comunicarnos con el servicio de acceso. Revisá la conexión e intentá de nuevo.",
};

async function session(payload: Record<string, string>): Promise<Result> {
  try {
    const response = await fetch("/auth/activar/sesion", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload), cache: "no-store", credentials: "same-origin", redirect: "error",
    });
    const data = await response.json();
    return response.ok ? data : { error: data.error || "unavailable" };
  } catch { return { error: "unavailable" }; }
}

async function start(): Promise<Result> {
  const hash = new URLSearchParams(window.location.hash.slice(1));
  const query = new URLSearchParams(window.location.search);
  // Limpiar antes de cualquier solicitud. Un enlace inválido nunca usa otra sesión.
  window.history.replaceState(window.history.state, "", "/auth/activar");
  const code = hash.get("error_code") || query.get("error_code");
  if (code || hash.has("error") || query.has("error")) {
    return { error: code === "otp_expired" ? "expired" : "incomplete" };
  }
  if (!hash.size && !query.size) return session({ action: "resume" });
  const access_token = hash.get("access_token");
  const refresh_token = hash.get("refresh_token");
  const type = hash.get("type") ?? "";
  if (!access_token || !refresh_token || !["invite", "signup", "recovery"].includes(type)) {
    return { error: "incomplete" };
  }
  return session({ action: "start", access_token, refresh_token, type });
}

export function AcceptInvite() {
  const once = useRef(false);
  const [user, setUser] = useState<Account | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (once.current) return;
    once.current = true;
    void start().then((data) => {
      if (data.id && data.email) setUser({ id: data.id, email: data.email });
      else setError(messages[data.error ?? ""] ?? messages.unavailable);
    }).catch(() => setError(messages.unavailable));
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || busy) return;
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password") || "");
    if (password.length < 12 || password.length > 128 || password !== form.get("repeat")) {
      setError("Usá entre 12 y 128 caracteres y escribí la misma contraseña dos veces.");
      return;
    }
    setError("");
    setBusy(true);
    const result = await session({ action: "save", id: user.id, password });
    setBusy(false);
    if (result.saved) { setDone(true); return; }
    if (["missing", "expired", "changed"].includes(result.error ?? "")) setUser(null);
    setError(messages[result.error ?? ""] ?? messages.unavailable);
  }

  if (done) return <>
    <p role="status" className={s.info}>Tu contraseña se guardó. Ya podés iniciar sesión con tu correo.</p>
    <Link className={s.primary} href="/ingresar">Ir al ingreso</Link>
  </>;
  return <>
    {error && <p role="alert" className={s.error}>{error}</p>}
    {!user && !error && <p role="status">Verificando el enlace…</p>}
    {user && <form method="post" className={s.credentials} onSubmit={save}>
      <p className={s.muted}>Estás creando una contraseña para <strong>{user.email}</strong>. Verificá que sea tu cuenta.</p>
      <label>Nueva contraseña<input name="password" type="password" minLength={12} maxLength={128} autoComplete="new-password" required /></label>
      <span className={s.muted}>Usá al menos 12 caracteres. Tenés 10 minutos para completar este paso.</span>
      <label>Repetir contraseña<input name="repeat" type="password" minLength={12} maxLength={128} autoComplete="new-password" required /></label>
      <button className={s.primary} disabled={busy}>{busy ? "Guardando…" : "Guardar contraseña"}</button>
    </form>}
    {!user && error && <Link className={s.primary} href="/auth/recuperar">Pedir otro enlace</Link>}
    {!user && error && <Link className={s.secondary} href="/auth/activar/codigo">Ya tengo un código</Link>}
    {(user || error) && <Link className={s.back} href="/ingresar">Volver al ingreso</Link>}
  </>;
}
