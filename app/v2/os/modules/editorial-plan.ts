import type { KnowledgeState } from "../knowledge/types";
import type { ModuleRecord } from "./types";

/** Publicación mínima para producción editorial. No expone notas, documentos,
 * presupuestos ni el cuestionario del área de gestión. */
export function editorialPlan(
  k: Pick<KnowledgeState, "clientSlug" | "plan" | "brandGlossary"> | undefined,
  slug: string,
  demo = false,
) {
  const account = k?.clientSlug === slug ? k : undefined;
  const current = (
    section: string,
    service: "contenidos" | "estrategia" = "estrategia",
  ) =>
    (account?.plan?.modules?.[service] ?? []).filter(
      (x) =>
        x.section === section && (demo || !x.demo) && x.status === "Validado",
    );
  const str = (v: unknown) =>
    typeof v === "string" ? v.trim().slice(0, 4000) : "";
  const join = (list: string[]) =>
    [...new Set(list.filter(Boolean))].join("\n").slice(0, 4000);
  const field = (section: string, key: string) =>
    join(current(section).map((row) => str(row.values[key])));
  const axes = current("contentAxes", "contenidos")
    .map((row) => ({
      id: row.id,
      ...(typeof row.values.piecesPerMonth==="number"?{piecesPerMonth:row.values.piecesPerMonth}:{}),
      name: str(row.values.name).slice(0, 160),
      description: str(row.values.description).slice(0, 600),
      audience: str(row.values.audience).slice(0, 400),
      formats: str(row.values.formats).slice(0, 200),
    }))
    .filter((x) => x.name);
  const rules = current("contentRules", "contenidos")
    .map((row) => ({
      id: row.id,
      type:
        row.values.type === "Nunca" ? ("Nunca" as const) : ("Siempre" as const),
      rule: str(row.values.rule),
      examples: str(row.values.examples).slice(0, 400),
      basis: "",
      status: row.status,
    }))
    .filter((x) => x.rule);
  const values: Record<string, string> = Object.fromEntries(
    Object.entries({
      communicationGoals: field("objectives", "statement"),
      commercialGoals: field("objectives", "outcome"),
      audience:
        field("positioning", "audience") || join(axes.map((a) => a.audience)),
      pillars: join(axes.map((a) => a.name)),
      tone: field("voice", "sound"),
      personality: field("voice", "attributes"),
      writingRules: join(
        rules.filter((r) => r.type === "Siempre").map((r) => r.rule),
      ),
      avoidExpressions: field("voice", "avoid"),
    }).filter(([, v]) => v),
  );
  const glossary = {
    tone: str(account?.brandGlossary?.tone),
    use: (account?.brandGlossary?.use ?? []).map(str).filter(Boolean),
    avoid: (account?.brandGlossary?.avoid ?? []).map(str).filter(Boolean),
  };
  return { values, axes, rules, glossary };
}
export type EditorialPlan = ReturnType<typeof editorialPlan>;
export function editorialRevision(revision: number, plan?: EditorialPlan) {
  if (
    !plan ||
    (!Object.keys(plan.values).length &&
      !plan.rules.length &&
      !plan.axes.length &&
      !plan.glossary.use.length &&
      !plan.glossary.avoid.length &&
      !plan.glossary.tone)
  )
    return revision;
  const text = JSON.stringify([
    revision,
    plan.values,
    plan.axes,
    plan.rules,
    plan.glossary,
  ]);
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++)
    hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return hash >>> 1 || 1;
}
export function editorialAxes(
  plan: EditorialPlan | undefined,
  slug: string,
  existing: ModuleRecord[],
) {
  const approved = (plan?.axes ?? []).map((a): ModuleRecord => ({
    id: a.id,
    client: slug,
    module: "contenidos",
    collection: "ejes",
    user: "Plan de marketing",
    createdAt: "",
    updatedAt: "",
    history: [],
    source: "integration",
    values: {
      nombre: a.name,
      descripcion: a.description,
      perfil: a.audience,
      formatos: a.formats,
      ...(a.piecesPerMonth?{cantidad:String(a.piecesPerMonth)}:{}),
      estado: "Activo",
    },
  }));
  return [
    ...approved,
    ...existing.filter(
      (x) => x.client === slug && !approved.some((a) => a.id === x.id),
    ),
  ];
}
