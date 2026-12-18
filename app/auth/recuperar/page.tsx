import type { Metadata } from "next";
import Link from "next/link";
import { authMode } from "../../../lib/auth/config";
import { requireSupabasePublicConfig } from "../../../lib/supabase/config";
import "../../v2/os/tokens.css";
import s from "../../ingresar/ingresar.module.css";
import { RequestLink } from "./request-link";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Recuperar acceso", referrer: "no-referrer", robots: { index: false, follow: false } };

export default function Recover() {
  return <main className={s.page}><section className={s.card}>
    <p className={s.eyebrow}>Avans OS</p>
    <h1>Creá o recuperá tu contraseña</h1>
    {authMode() === "required"
      ? <RequestLink config={requireSupabasePublicConfig()} />
      : <p className={s.muted}>La recuperación no está disponible en este entorno.</p>}
    {authMode() === "required" && <Link className={s.secondary} href="/auth/activar/codigo">Ya tengo un código</Link>}
    <Link className={s.back} href="/ingresar">Volver al ingreso</Link>
  </section></main>;
}
