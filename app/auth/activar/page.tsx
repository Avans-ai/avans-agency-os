import type { Metadata } from "next";
import { authMode } from "../../../lib/auth/config";
import "../../v2/os/tokens.css";
import s from "../../ingresar/ingresar.module.css";
import { AcceptInvite } from "./invite";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Activar acceso · Avans OS", referrer: "no-referrer", robots: { index: false, follow: false } };

export default function Activate() {
  return <main className={s.page}><section className={s.card}><p className={s.eyebrow}>Avans OS</p>
    <h1>Activá tu acceso</h1>
    {authMode() === "required" ? <AcceptInvite /> : <p>Este entorno todavía no admite invitaciones.</p>}
  </section></main>;
}
