"use client";

import { useState, type FormEvent } from "react";
import s from "../../../ingresar/ingresar.module.css";

export function CodeForm() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    const token = String(form.get("token") ?? "").replace(/\s/g, "");
    if (!/^[0-9]{6,10}$/.test(token)) {
      setProblem("Copiá todos los números del código que recibiste por correo.");
      return;
    }
    setBusy(true);
    setProblem("");
    try {
      const response = await fetch("/auth/activar/sesion", {
        method: "POST", headers: { "Content-Type": "application/json" },
        credentials: "same-origin", cache: "no-store", redirect: "error",
        body: JSON.stringify({ action: "code", email, token }),
      });
      if (response.ok && (await response.json()).verified === true) {
        window.location.replace("/auth/activar");
        return;
      }
      if (response.status === 429) setProblem("Demasiados intentos. Esperá unos minutos antes de volver a probar.");
      else if (response.status >= 500) setProblem("El servicio de acceso no está disponible. Probá de nuevo en unos minutos.");
      else setProblem("Revisá el correo y el código. Si el código venció o ya lo usaste, pedí otro.");
    } catch {
      setProblem("Revisá tu conexión e intentá de nuevo.");
    }
    setBusy(false);
  }

  return <form method="post" onSubmit={verify} className={s.credentials}>
    <p className={s.muted}>Escribí el código de tu último correo de Avans OS. Después vas a elegir una contraseña nueva en este navegador.</p>
    <label>Correo electrónico<input name="email" autoComplete="email" type="email" required maxLength={254} /></label>
    <label>Código de un solo uso<input name="token" type="text" autoComplete="one-time-code" inputMode="numeric" spellCheck={false} maxLength={14} required /></label>
    {problem && <p role="alert" className={s.error}>{problem}</p>}
    <button className={s.primary} type="submit" disabled={busy}>{busy ? "Verificando…" : "Verificar código"}</button>
  </form>;
}
