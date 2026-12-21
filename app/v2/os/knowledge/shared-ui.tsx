"use client";
import {sharedOpen} from "../shared-cache";
import { useState } from "react";
import { serviceCatalog, type OsClient } from "../os-data";
import { recordsOf } from "../discovery/model";
import { fields, type EntityKind } from "../discovery/schema";
import { OSSidePanel } from "../overlays";
import { buttonClass } from "../ui";
import { discoveryOf, acknowledgeReviews } from "./state";
import type { KnowledgeState, KnowledgeItem } from "./types";
import {
  type KnowledgeField,
  type KnowledgeValue,
  type Blueprint,
  commonKnowledgeFields,
  planCommonFields,
  visibleFields,
} from "./blueprints";
import { itemValues, itemFromValues } from "./benchmark";
import { useKnowledge } from "./use-knowledge";
import m from "./knowledge.module.css";
export function safeUrl(url: string) {
  try {
    const parsed = new URL(url);
    return ["https:", "http:"].includes(parsed.protocol) ? parsed.href : null;
  } catch {
    return null;
  }
}
export function ExternalLink({ url, label }: { url: string; label?: string }) {
  const safe = safeUrl(url);
  return safe ? (
    <a href={safe} target="_blank" rel="noopener noreferrer">
      {label || url}
    </a>
  ) : (
    <span>{url || "Sin enlace original"}</span>
  );
}
export function formatValue(value: unknown) {
  if (value === null || value === undefined || value === "") return "Sin dato";
  return typeof value === "object"
    ? JSON.stringify(value, null, 2)
    : typeof value === "boolean"
      ? value
        ? "Sí"
        : "No"
      : String(value);
}
export function referenceOptions(
  k: KnowledgeState,
  ref: KnowledgeField["reference"],
): { id: string; label: string }[] {
  const d = discoveryOf(k);
  if (ref === "services")
    return serviceCatalog.map((s) => ({ id: s.id, label: s.label }));
  if (ref === "sources")
    return k.sources.map((s) => ({
      id: s.id,
      label: `${s.title}${s.demo ? " · DEMO" : ""}`,
    }));
  if (ref === "findings")
    return k.benchmark.findings.map((i) => ({
      id: i.id,
      label: String(i.values.statement || "Conclusión sin título"),
    }));
  if (ref === "campaigns" || ref === "pages")
    return Object.values(k.plan.modules).flatMap((items) =>
      (items ?? [])
        .filter(
          (i) => i.section === (ref === "pages" ? "sitemap" : "campaigns"),
        )
        .map((i) => ({
          id: i.id,
          label: String(i.values.name || "Sin nombre"),
        })),
    );
  const kinds: EntityKind[] =
    ref === "segments"
      ? ["targetSegments"]
      : ref === "icps"
        ? ["b2bIcps", "b2cIcps"]
        : ref === "offerings"
          ? ["offerings"]
          : (Object.keys(fields) as EntityKind[]).filter(
              (x) => x !== "sources",
            );
  return kinds.flatMap((kind) =>
    recordsOf(d, kind).map((r) => ({
      id: r.id,
      label: `${"name" in r ? r.name : kind} · ${r.status}${r.demo ? " · DEMO" : ""}`,
    })),
  );
}
export function FieldInput({
  field,
  value,
  onChange,
  k,
  disabled = false,
}: {
  field: KnowledgeField;
  value: KnowledgeValue | undefined;
  onChange: (v: KnowledgeValue) => void;
  k: KnowledgeState;
  disabled?: boolean;
}) {
  const options = field.reference ? referenceOptions(k, field.reference) : [];
  return (
    <label className={m.field}>
      <span>
        {field.label}
        {field.required ? " *" : ""}
      </span>
      {field.kind === "boolean" ? (
        <input
          type="checkbox"
          checked={value === true}
          onChange={(e) => onChange(e.target.checked)}
          disabled={disabled}
        />
      ) : field.kind === "select" ? (
        <select
          value={String(value ?? "")}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
        >
          <option value="">Seleccionar</option>
          {field.options?.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      ) : field.kind === "relations" ? (
        <>
          <select
            multiple
            value={Array.isArray(value) ? value : []}
            onChange={(e) =>
              onChange(Array.from(e.target.selectedOptions, (o) => o.value))
            }
            disabled={disabled}
          >
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
          <small>
            Podés elegir varias opciones con Ctrl o ⌘.{" "}
            {options.length ? "" : "Todavía no hay registros para vincular."}
          </small>
        </>
      ) : field.kind === "long" ? (
        <textarea
          value={String(value ?? "")}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled}
        />
      ) : (
        <input
          type={field.kind === "number" ? "number" : "text"}
          min={field.kind === "number" ? 0 : undefined}
          max={field.max}
          step={field.kind === "number" ? "any" : undefined}
          value={typeof value === "number" ? value : String(value ?? "")}
          onChange={(e) =>
            onChange(
              field.kind === "number"
                ? e.target.value === ""
                  ? null
                  : Number(e.target.value)
                : e.target.value,
            )
          }
          disabled={disabled}
        />
      )}
    </label>
  );
}
export function ItemEditor({
  item,
  bp,
  k,
  onSave,
  onClose,
  plan = false,
}: {
  item: KnowledgeItem;
  bp: Blueprint;
  k: KnowledgeState;
  onSave: (item: KnowledgeItem) => string[];
  onClose: () => void;
  plan?: boolean;
}) {
  const [data, setData] = useState(() => itemValues(item));
  const [errors, setErrors] = useState<string[]>([]);
  const all = [
    ...visibleFields(bp, data),
    ...(plan ? planCommonFields : commonKnowledgeFields),
  ];
  const unique = all.filter(
    (f, i) => all.findIndex((x) => x.key === f.key) === i,
  );
  return (
    <OSSidePanel
      persistentFooter
      label={`Editar ${bp.label}`}
      heading={<h2>{bp.label}</h2>}
      onClose={onClose}
      footer={
        <button
          className={buttonClass("primary")}
          type="submit"
          form="knowledge-item-form"
        >
          Guardar registro
        </button>
      }
    >
      <form
        id="knowledge-item-form"
        onSubmit={(e) => {
          e.preventDefault();
          const result = onSave(
            itemFromValues(item, data, {
              actor: item.updatedBy,
              at: item.updatedAt,
            }),
          );
          setErrors(result);
          if (!result.length) onClose();
        }}
      >
        <p className={m.muted}>
          Podés guardar información parcial como borrador. Validar requiere
          completar los campos y respaldarlos con fuentes verificadas.
        </p>
        {bp.methodology ? <p className={m.notice}>{bp.methodology}</p> : null}
        {unique.map((f) => (
          <FieldInput
            key={f.key}
            field={f}
            value={data[f.key]}
            onChange={(v) => setData({ ...data, [f.key]: v })}
            k={k}
          />
        ))}
        {errors.length ? (
          <div role="alert" className={m.error}>
            {errors.map((e, i) => (
              <p key={i}>{e}</p>
            ))}
          </div>
        ) : null}
      </form>
    </OSSidePanel>
  );
}
export function ItemDetails({
  item,
  bp,
  k,
}: {
  item: KnowledgeItem;
  bp: Blueprint;
  k: KnowledgeState;
}) {
  const values = itemValues(item);
  return (
    <dl className={m.details}>
      {[...visibleFields(bp, values), ...commonKnowledgeFields].map((f) => (
        <div key={f.key}>
          <dt>{f.label}</dt>
          <dd>
            {f.kind === "relations" && Array.isArray(values[f.key])
              ? (values[f.key] as string[])
                  .map(
                    (id) =>
                      referenceOptions(k, f.reference).find((o) => o.id === id)
                        ?.label ?? id,
                  )
                  .join(" · ") || "Sin vínculos"
              : formatValue(values[f.key])}
          </dd>
        </div>
      ))}
    </dl>
  );
}
export function ReviewBanner({
  client,
  type,
  id,
}: {
  client: OsClient;
  type: string;
  id: string;
}) {
  const { k, editable, mutate } = useKnowledge(client);
  const notices = k.reviews.filter(
    (r) =>
      !r.resolvedAt &&
      r.entityType === type &&
      (id === "all" || r.entityId === id || r.entityId === "all"),
  );
  if (!notices.length) return null;
  return (
    <div className={m.notice}>
      <strong>Requiere revisión</strong>
      <ul>
        {notices.map((r) => (
          <li key={r.id}>{r.reason}</li>
        ))}
      </ul>
      <p>
        Revisá los datos vinculados y actualizá los registros afectados. La
        versión anterior se conserva.
      </p>
      <button
        type="button"
        className={buttonClass("secondary", true)}
        disabled={!editable}
        onClick={() => mutate((s, c) => acknowledgeReviews(s, type, id, c))}
      >
        Registrar revisión completada
      </button>
    </div>
  );
}
export function History({
  k,
  type,
  id,
}: {
  k: KnowledgeState;
  type?: string;
  id?: string;
}) {
  const versions = k.versions.filter(
    (v) => (!type || v.entityType === type) && (!id || v.entityId === id),
  );
  return (
    <details className={m.card}>
      <summary>Versiones y auditoría ({versions.length})</summary>
      {versions
        .slice()
        .reverse()
        .map((v) => (
          <details key={v.id}>
            <summary>
              {v.entityType} · {v.entityId} · v{v.version} · {v.changedBy} ·{" "}
              {v.changedAt}
            </summary>
            <pre className={m.pre}>{JSON.stringify(v.snapshot, null, 2)}</pre>
            {v.sourceId ? (
              <p>
                Fuente:{" "}
                {k.sources.find((s) => s.id === v.sourceId)?.title ||
                  v.sourceId}
              </p>
            ) : null}
          </details>
        ))}
      <details>
        <summary>Registro de actividad</summary>
        {k.audit
          .slice()
          .reverse()
          .map((a) => (
            <p key={a.id} className={m.small}>
              {a.at} · {a.actor} · {a.action}
            </p>
          ))}
      </details>
    </details>
  );
}
export function LocalNotice({ invalid = false }: { invalid?: boolean }) {
  if(sharedOpen()&&!invalid)return null;
  return (
    <p className={m.notice} role={invalid ? "alert" : undefined}>
      {invalid
        ? "El formato almacenado no es compatible. No se sobrescribirá."
        : "Almacenamiento local · sin sincronización entre usuarios."}
    </p>
  );
}
