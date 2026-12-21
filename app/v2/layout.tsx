import { redirect } from "next/navigation";
import { authMode } from "../../lib/auth/config";
import type { Metadata } from "next";
import { Figtree } from "next/font/google";
import "./os/tokens.css";
import "./design-tokens.css";
import "./theme-overrides.css";
import "./depth-theme.css";
import { OsStoreProvider } from "./os/os-store";
import { getShellIdentity } from "../../lib/auth/session";

// Resolve the session per request, including when the same build is promoted.
export const dynamic = "force-dynamic";

const figtree = Figtree({
  subsets: ["latin", "latin-ext"],
  weight: ["400", "500", "600"],
  display: "swap",
  variable: "--font-figtree",
});

export const metadata: Metadata = {
  title: { absolute: "Avans OS" },
  description: "Sistema operativo interno de Avans para centralizar clientes, operaciones, ventas, finanzas, RRHH y gerencia.",
  applicationName: "Avans OS",
};

export default async function V2Layout({ children }: { children: React.ReactNode }) {
  // En la preview devuelve null sin leer cookies (las páginas siguen siendo estáticas).
  const identity = await getShellIdentity();
  if (authMode() === "required" && !identity) redirect("/ingresar?error=sin-acceso");
  return (
    <div className={`${figtree.variable} os-root`}>
      <OsStoreProvider identity={identity}>{children}</OsStoreProvider>
    </div>
  );
}
