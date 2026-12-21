import { test, expect } from "@playwright/test";
import { osClients } from "../app/v2/os/os-data";
import { seedKnowledge } from "../app/v2/os/knowledge/state";
import { newSource } from "../app/v2/os/knowledge/sources";
import { emptyGlossary } from "../app/v2/os/knowledge/profile-model";
import { reviewProposal } from "../app/v2/os/knowledge/proposals";
import {
  availableSources,
  stageSuggestions,
} from "../app/v2/os/knowledge/profile-draft";
import { changeProfile } from "../lib/client-profile/model";
import { draftProfile, selectSources } from "../lib/client-profile/suggest";
import { editorialContext } from "../lib/client-profile/editorial";
import { createProvider } from "../app/v2/os/assistant/providers";

const ctx = { actor: "Ana Pérez", at: new Date().toISOString() };
const client = {
  ...osClients.find((c) => c.slug === "epsa")!,
  name: "Perfil ficticio",
};
function start() {
  const k = seedKnowledge(client, undefined, undefined, undefined, true);
  k.sources = [
    {
      ...newSource(k.clientSlug, ctx),
      id: "insumo",
      title: "Catálogo",
      rawText: "La empresa fabrica telares para talleres artesanales.",
    },
  ];
  const questionId = "companyProfile.activity";
  k.questionnaire.responses[questionId] = {
    questionId,
    permission: "pending",
    value: "Fabricación de telares",
    updatedAt: ctx.at,
    updatedBy: ctx.actor,
    status: "answered",
    sourceReference: "",
    clarification: "",
  };
  k.questionnaire.responses["companyProfile.legalName"] = {
    ...k.questionnaire.responses[questionId],
    questionId: "companyProfile.legalName",
    permission: "confidential",
    value: "PRIVADO",
  };
  return k;
}
const suggestion = {
  target: "companyProfile.definition",
  value: "Fabricante de telares para talleres artesanales.",
  source: "source-insumo",
  quote: "fabrica telares para talleres artesanales",
  description: "",
};
test("ficha real · no hereda fuentes demo, rechaza edición ajena y evita pisar una revisión", () => {
  const k = start();
  expect(k.discovery.offerings).toEqual([]);
  expect(k.discovery.companyProfile.definition).toBe("");
  expect(k.benchmark.brands).toEqual([]);
  const patch = { "knowledge:v1": { ...k, updatedBy: ctx.actor, revision: 1 } };
  expect(changeProfile({}, patch, k.clientSlug, ctx.actor)).toEqual(patch);
  expect(() => changeProfile(patch, patch, k.clientSlug, ctx.actor)).toThrow();
  expect(() => changeProfile({}, patch, "otro", ctx.actor)).toThrow();
  expect(() =>
    changeProfile({}, { ...patch, workflow: {} }, k.clientSlug, ctx.actor),
  ).toThrow();
  k.sources[0].clientSlug = "otra";
  expect(() => changeProfile({}, patch, k.clientSlug, ctx.actor)).toThrow();
});
test("Claude · el adaptador recibe solo las fuentes elegidas y las sugerencias requieren evidencia y aprobación", async () => {
  const k = start();
  const list = availableSources(k.clientSlug, k, []);
  expect(list).toHaveLength(2);
  expect(JSON.stringify(list)).not.toContain("PRIVADO");
  const chosen = selectSources(list, ["answers", "source-insumo"]);
  let wrong = false;
  const provider = createProvider(
    {
      AI_ASSISTANT_ENABLED: "true",
      AI_PROVIDER: "anthropic",
      ANTHROPIC_API_KEY: "solo-prueba",
      AI_MODEL: "prueba",
    },
    async (url, init) => {
      expect(String(url)).toContain("anthropic.com");
      const body = JSON.parse(String(init?.body));
      expect(body.messages[0].content).toContain("Fabricación de telares");
      expect(body.messages[0].content).toContain("talleres artesanales");
      expect(body.messages[0].content).not.toContain("PRIVADO");
      return Response.json({
        content: [
          {
            type: "tool_use",
            name: "proponer_ficha",
            input: {
              suggestions: [
                wrong
                  ? { ...suggestion, quote: "Frase no mencionada" }
                  : suggestion,
              ],
            },
          },
        ],
        usage: { input_tokens: 100, output_tokens: 25 },
      });
    },
  )!;
  const answer = await draftProfile(provider, chosen);
  const pending = stageSuggestions(k, answer.suggestions, chosen, ctx);
  expect(pending.proposals[0].status).toBe("pending");
  expect(pending.discovery.companyProfile.definition).toBe("");
  const applied = reviewProposal(
    pending,
    pending.proposals[0].id,
    "approve",
    ctx,
  );
  expect(applied.discovery.companyProfile.definition).toBe(suggestion.value);
  expect(applied.discovery.companyProfile.status).toBe("Borrador");
  wrong = true;
  await expect(draftProfile(provider, chosen)).rejects.toThrow("EVIDENCE");
  expect(() => selectSources(list, ["source-otra"])).toThrow();
  expect(() => selectSources(list, ["answers", "answers"])).toThrow();
});
test("IA de contenidos · usa términos de la ficha y no incluye respuestas, propuestas ni material sin validar", () => {
  const k = start();
  k.brandGlossary = { ...emptyGlossary(), avoid: ["garantizado"] };
  const rules = editorialContext(k, k.clientSlug);
  expect(rules?.glossary?.avoid).toEqual(["garantizado"]);
  expect(rules?.documents).toEqual([]);
  expect(JSON.stringify(rules)).not.toContain("PRIVADO");
  expect(editorialContext(k, "otro")).toBeUndefined();
});
