"use client";
import { useState, useEffect, type ReactNode } from "react";
import { openShared, pendingShared, retrySave } from "./shared-cache";
import { OsStoreProvider, useOsStore } from "./os-store";
import type { PreviewRole } from "./preview-roles";
const labels = {
  loading: "Cargando los datos de la cuenta…",
  unavailable: "No se pudo abrir el contenido de esta cuenta.",
  saved: "Sincronizado",
  saving: "Guardando cambios…",
  error: "Hay cambios sin guardar. Revisá la conexión y reintentá.",
  invalid: "El servidor rechazó el cambio. Copiá tu trabajo antes de recargar.",
  expired:
    "Tu sesión o permisos cambiaron. Copiá tu trabajo y volvé a ingresar.",
  conflict:
    "Otro integrante guardó cambios. Copiá tu edición antes de recargar la última versión.",
};

export function SharedContent({
  slug,
  role,
  actor,
  children,
}: {
  slug: string;
  role: PreviewRole;
  actor: string;
  children: ReactNode;
}) {
  const { identity } = useOsStore();
  const [state, setState] = useState<keyof typeof labels>("loading");
  useEffect(() => {
    const controller = new AbortController();
    void openShared(slug, actor, setState, controller.signal)
      .then(() => {
        if (!controller.signal.aborted) setState("saved");
      })
      .catch(() => {
        if (!controller.signal.aborted) setState("unavailable");
      });
    const warn = (e: BeforeUnloadEvent) => {
      if (pendingShared()) {
        e.preventDefault();
        e.returnValue = true;
      }
    };
    const pending = (e: MouseEvent) => {
      if (!pendingShared() || !(e.target instanceof Element)) return;
      const link = e.target.closest("a");
      if (link && link.pathname !== location.pathname) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", pending, true);
    return () => {
      controller.abort();
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", pending, true);
    };
  }, [slug, actor]);
  const failed = !["saved", "saving", "loading"].includes(state);
  return (
    <>
      <div
        role={failed ? "alert" : "status"}
        style={{
          position: "sticky",
          top: 0,
          zIndex: 20,
          padding: "8px 16px",
          fontSize: 14,
          color: failed ? "#912812" : "#145742",
          background: failed ? "#fff0eb" : "#edfaf5",
        }}
      >
        {labels[state]}{" "}
        {state === "error" && <button onClick={retrySave}>Reintentar</button>}
        {state !== "loading" && state !== "saving" && (
          <button
            style={{ marginLeft: 12, textDecoration: "underline" }}
            type="button"
            onClick={() => window.location.reload()}
          >
            {failed ? "Recargar" : "Actualizar"}
          </button>
        )}
      </div>
      {identity && state !== "loading" && state !== "unavailable" && (
        <OsStoreProvider identity={{ ...identity, interfaceRole: role }}>
          {children}
        </OsStoreProvider>
      )}
    </>
  );
}
