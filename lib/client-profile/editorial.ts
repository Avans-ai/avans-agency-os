import {editorialPlan} from "../../app/v2/os/modules/editorial-plan";
import type { KnowledgeState } from "../../app/v2/os/knowledge/types";
import { discoveryOf } from "../../app/v2/os/knowledge/state";
import { isValidated } from "../../app/v2/os/discovery/model";

// Allowlist for an editor who can also manage the client. Private notes,
// attachments, raw answers and pending proposals are never prompt context.
export function editorialContext(k: KnowledgeState | undefined, slug: string) {
  if (!k || k.clientSlug !== slug) return undefined;
  const discovery = discoveryOf(k);
  const documents: { clientSlug: string; title: string; summary: string }[] =
    [];
  const company = discovery.companyProfile;
  if (isValidated(discovery, "companyProfile", company)) {
    documents.push({
      clientSlug: slug,
      title: "Perfil validado",
      summary: [
        company.definition,
        company.activity,
        company.coverage,
        company.tagline,
      ]
        .filter(Boolean)
        .join(" · ")
        .slice(0, 800),
    });
  }
  for (const product of discovery.offerings) {
    if (documents.length >= 12) break;
    if (isValidated(discovery, "offerings", product))
      documents.push({
        clientSlug: slug,
        title: product.name.slice(0, 200),
        summary: [product.description, product.differentiators]
          .filter(Boolean)
          .join(" · ")
          .slice(0, 800),
      });
  }
  const rules = (k.plan.modules.contenidos ?? []).filter(
    (r) =>
      !r.demo &&
      r.section === "contentRules" &&
      r.status === "Validado" &&
      r.values.rule,
  );
  const donts = rules
    .filter((r) => r.values.type === "Nunca")
    .slice(0, 40)
    .map((r) => ({
      text: String(r.values.rule).slice(0, 400),
      examples: String(r.values.examples || "").slice(0, 400),
    }));
  return {
    documents,
    plan:editorialPlan(k,slug),
    donts,
    glossary: k.brandGlossary,
    writingRules: rules
      .filter((r) => r.values.type === "Siempre")
      .map((r) => r.values.rule)
      .join("\n")
      .slice(0, 4000),
  };
}
export type EditorialContext = ReturnType<typeof editorialContext>;
