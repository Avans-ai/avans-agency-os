import type { Metadata } from "next";
import Link from "next/link";
import { authMode } from "../../../../lib/auth/config";
import "../../../v2/os/tokens.css";
import s from "../../../ingresar/ingresar.module.css";
import { CodeForm } from "./code-form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Contraseña temporal", referrer: "no-referrer", robots: { index: false, follow: false } };

export default function ActivateWithCode() {
  return <main className={s.page}><section className={s.card}>
    <p className={s.eyebrow}>Avans OS</p>
    <h1>Usá tu contraseña temporal</h1>
    {authMode() === "required" ? <>
      <CodeForm />
      <Link className={s.back} href="/auth/recuperar">Solicitar otro correo</Link>
    </> : <p className={s.muted}>El acceso por código no está disponible en este entorno.</p>}
    <Link className={s.back} href="/ingresar">Volver al ingreso</Link>
  </section></main>;
}
