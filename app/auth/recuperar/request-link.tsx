"use client";

import { useState, type FormEvent } from "react";
import { createClient } from "@supabase/supabase-js";
import type { SupabasePublicConfig } from "../../../lib/supabase/config";
import s from "../../ingresar/ingresar.module.css";

export function RequestLink({ config }: { config: SupabasePublicConfig }) {
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [problem, setProblem] = useState("");

  async function requestLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const email = String(new FormData(event.currentTarget).get("email") || "").trim().toLowerCase();
    if (!email || email.length > 254) return;
    setBusy(true);
    setProblem("");
    try {
      // Mismo destino que las invitaciones. El Site URL lo define Supabase, nunca el solicitante.
      const db = createClient(config.url, config.publishableKey, {
        auth: { flowType: "implicit", autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
      });
      const { error } = await db.auth.resetPasswordForEmail(email);
      if (error?.status === 429) {
        setProblem("Se alcanzó el límite de envíos. Si ya recibiste un código, podés usarlo abajo.");
      } else if (error && (!error.status || error.status >= 500)) {
        setProblem("No pudimos solicitar el correo. Probá de nuevo en unos minutos.");
      } else {
        setSent(true);
      }
    } catch {
      setProblem("No pudimos solicitar el correo. Revisá la conexión y volvé a intentar.");
    } finally { setBusy(false); }
  }

  if (sent) return <p className={s.info} role="status">Si tu cuenta está registrada, recibirás un correo de Supabase. Usá el código o el enlace del mensaje más reciente. Revisá también el correo no deseado.</p>;
  return <form method="post" className={s.credentials} onSubmit={requestLink}>
    <p className={s.muted}>Ingresá el correo de tu cuenta de Avans OS para recibir las instrucciones de acceso.</p>
    <label>Correo electrónico<input name="email" type="email" maxLength={254} autoComplete="email" required /></label>
    {problem && <p className={s.error} role="alert">{problem}</p>}
    <button type="submit" className={s.primary} disabled={busy}>{busy ? "Solicitando…" : "Enviar correo"}</button>
  </form>;
}
