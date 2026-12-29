"use client";
import { useState } from "react";
import { canAssignTeam, sharedRevisionWrite, ensureSharedSaved, sharedRevisions } from "../shared-cache";
import { teamRoles, type TeamRole } from "./production";
import { buttonClass } from "../ui";
import p from "./production.module.css";

type Member = { id: string; name: string; base: TeamRole; role: TeamRole };
export function ProductionTeam({ slug }: { slug: string }) {
  const [members, setMembers] = useState<Member[] | null>(null);
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const [roles, setRoles] = useState<Record<string, TeamRole>>({});
  const url = "/api/content-workspace/" + encodeURIComponent(slug) + "/team";
  if (!canAssignTeam(slug)) return null;
  async function load() {
    setBusy(true);
    setMessage("");
    try {
      await ensureSharedSaved();
      const r = await fetch(url, { cache: "no-store" });
      if (!r.ok) throw Error("No se pudo consultar el equipo.");
      const data = await r.json();
      if (data.revision !== sharedRevisions()?.revision) throw Error("Actualizá la cuenta antes de asignar.");
      setMembers(data.members);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "No se pudo consultar el equipo.");
    } finally {
      setBusy(false);
    }
  }
  async function save(member: Member) {
    const role = roles[member.id];
    if (!role || role === member.role || busy) return;
    setBusy(true);
    setMessage("");
    try {
      await sharedRevisionWrite(
        slug,
        async (revision) => {
          const response = await fetch(url, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ revision, user: member.id, role: role === member.base ? null : role }),
          });
          if (!response.ok)
            throw Error(
              response.status === 409
                ? "Actualizá la cuenta y revisá la asignación."
                : "El permiso cambió o no se pudo guardar.",
            );
          return (await response.json()).revision;
        },
        "team",
      );
      setMembers((list) => list?.map((m) => (m.id === member.id ? { ...m, role } : m)) ?? null);
      setMessage("Rol actualizado. La persona lo verá al recargar la cuenta.");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "No se pudo guardar.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={p.group}>
      {members === null ? (
        <button className={buttonClass("secondary", true)} type="button" onClick={load} disabled={busy}>
          {busy ? "Consultando…" : "Asignar roles de producción"}
        </button>
      ) : (
        <>
          <strong>Equipo con acceso a Contenidos</strong>
          <small>
            El rol se aplica a los calendarios y sus piezas en esta cuenta. Elegí el rol de origen para
            restaurarlo. Los permisos generales se mantienen.
          </small>
          {!members.length && (
            <p>No hay PM, CM ni diseñadores con permiso de edición asignados a esta cuenta.</p>
          )}
          {members.map((m) => (
            <div className={p.row} key={m.id}>
              <label className={p.field}>
                {m.name}
                <select
                  disabled={busy}
                  aria-label={"Rol de " + m.name}
                  value={roles[m.id] || m.role}
                  onChange={(e) => setRoles({ ...roles, [m.id]: e.target.value as TeamRole })}
                >
                  {(["pm", "content", "designer"] as const).map((r) => (
                    <option value={r} key={r}>
                      {teamRoles[r].label}
                      {r === m.base ? " · de origen" : ""}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className={buttonClass("secondary", true)}
                disabled={busy || !roles[m.id] || roles[m.id] === m.role}
                onClick={() => save(m)}
              >
                Guardar rol
              </button>
            </div>
          ))}
        </>
      )}
      {message && <p role="status">{message}</p>}
    </div>
  );
}
