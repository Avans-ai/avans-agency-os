"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { createSupabaseBrowserClient } from "../../../lib/supabase/client";
import s from "../../ingresar/ingresar.module.css";

export function AcceptInvite() {
  const once = useRef(false);
  const [user, setUser] = useState<{ id:string; email:string } | null>(null);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [done,setDone] = useState(false);
  useEffect(() => {
    if (once.current) return;
    once.current = true;
    const hash = new URLSearchParams(window.location.hash.slice(1));
    const type = hash.get("type");
    const access_token = hash.get("access_token");
    const refresh_token = hash.get("refresh_token");
    window.history.replaceState(null,"","/auth/activar");
    void (async () => {
      if (!access_token || !refresh_token || (type !== "invite" && type !== "recovery")) throw Error();
      const db = createSupabaseBrowserClient();
      const res = await db.auth.setSession({access_token,refresh_token});
      if(res.error) throw Error();
      const {data} = await db.auth.getUser();
      if(!data.user?.email_confirmed_at || !data.user.email) throw Error();
      setUser({ id:data.user.id, email:data.user.email });
    })().catch(()=>setError("El enlace venció o ya se usó. Pedí otra invitación al administrador."));
  },[]);
  async function save(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || busy) return;
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password") || "");
    if (password.length < 12 || password !== form.get("repeat")) {
      setError("Usá al menos 12 caracteres y escribí la misma contraseña dos veces.");
      return;
    }
    setError(""); setBusy(true);
    try {
      const db = createSupabaseBrowserClient();
      const current = await db.auth.getUser();
      if (current.data.user?.id !== user.id) throw Error();
      const {error} = await db.auth.updateUser({password});
      if(error) throw Error();
      setDone(true);
      await db.auth.signOut({scope:"local"});
    } catch {setError("No pudimos guardar la contraseña. Revisá tu enlace e intentá de nuevo.");}
    finally {setBusy(false);}
  }
  if (done) return <><p role="status">Tu contraseña se guardó. Cuando el administrador confirme tu rol, podés ingresar con tu correo.</p><Link className={s.primary} href="/ingresar">Ir al ingreso</Link></>;
  return <>
    {error && <p role="alert" className={s.error}>{error}</p>}
    {!user && !error && <p role="status">Verificando la invitación…</p>}
    {user && <form className={s.credentials} onSubmit={save}>
      <p className={s.muted}>Confirmá que la cuenta es tuya antes de continuar. Estás activando <strong>{user.email}</strong>.</p>
      <label>Nueva contraseña<input name="password" type="password" minLength={12} maxLength={128} autoComplete="new-password" required /></label>
      <label>Repetir contraseña<input name="repeat" type="password" minLength={12} maxLength={128} autoComplete="new-password" required /></label>
      <button className={s.primary} disabled={busy}>{busy ? "Guardando…" : "Guardar contraseña"}</button>
    </form>}
    {!user && error && <Link href="/ingresar">Volver al ingreso</Link>}
  </>;
}
