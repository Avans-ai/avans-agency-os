import { seedKnowledge } from "../../app/v2/os/knowledge/state";
import { newSource } from "../../app/v2/os/knowledge/sources";
import {
  bytesHash,
  extractSource,
} from "../../app/v2/os/knowledge/intake/extraction";
import { addIntakeSource } from "../../app/v2/os/knowledge/intake/mutations";
import {
  availableSources,
  stageSuggestions,
  type Suggestion,
} from "../../app/v2/os/knowledge/profile-draft";
import { changeProfile } from "./model";
import { selectSources } from "./suggest";
import type { ModuleRecord } from "../../app/v2/os/modules/types";
import type { OsClient } from "../../app/v2/os/os-data";

export const trialSlug = "taller-nube-prueba-ficha-21d6";
export const trialName = "Taller Nube · Prueba de Claude";
export const guideText = "Taller Nube fabrica lámparas de cerámica a mano.";
export const copy = "Nuestro lema es «Luz que se amasa».";
export const answer = "Hacemos envíos únicamente a CABA y La Plata.";
export const actor = "Prueba de Avans OS";

export async function prepareExample(at: string, documentText=guideText) {
  const ctx = { actor, at };
  const fileName = "Presentación de Taller Nube.txt";
  const bytes = new TextEncoder().encode(documentText);
  const file = { name: fileName, size: bytes.length, type: "text/plain" };
  const document = await extractSource("presentacion", file, bytes);
  const client = {
    name: trialName,
    slug: trialSlug,
    services: ["contenidos"],
  } as OsClient;
  const knowledge = addIntakeSource(
    seedKnowledge(client, undefined, undefined, undefined, true),
    {
      ...newSource(trialSlug, ctx),
      id: document.sourceId,
      title: fileName,
      type: "document",
      status: "imported",
      visibility: "managers",
      metadata: document.metadata,
      rawText: document.rawText,
      contentHash: await bytesHash(bytes),
      mimeType: file.type,
      intake: {
        fileName,
        status: "ready",
        originalStored: false,
        warnings: [],
        size: file.size,
        extractedAt: at,
      },
    },
    ctx,
  );
  const questionId = "companyProfile.coverage";
  knowledge.questionnaire.responses[questionId] = {
    questionId,
    permission: "public",
    status: "answered",
    updatedAt: at,
    updatedBy: actor,
    origin: "manual",
    value: answer,
    sourceReference: "",
    clarification: "",
  };
  const piece: ModuleRecord = {
    id: "pieza-nube",
    client: trialSlug,
    module: "contenidos",
    collection: "piezas",
    source: "manual",
    user: actor,
    createdAt: at,
    updatedAt: at,
    history: [
      {
        at,
        user: actor,
        text: "Contenido ficticio aprobado para la prueba de ficha",
      },
    ],
    values: {
      titulo: "La frase de nuestra marca",
      canal: "Instagram",
      formato: "Post",
      estado: "Aprobado",
      copy,
      fecha: at.slice(0, 10),
    },
  };
  const sources = selectSources(
    availableSources(trialSlug, knowledge, [piece]),
    ["source-presentacion", "piece-pieza-nube", "answers"],
  );
  return { knowledge, piece, sources, ctx };
}
export function checkExample(
  example: Awaited<ReturnType<typeof prepareExample>>,
  suggestions: Suggestion[],
) {
  const { knowledge, sources, ctx } = example;
  const grounded = (source: string, terms: RegExp[]) =>
    suggestions.some(
      (s) =>
        s.source === source &&
        terms.every(
          (r) => r.test(s.value + " " + s.description) && r.test(s.quote),
        ) &&
        sources.some((x) => x.id === source && x.text.includes(s.quote)),
    );
  if (
    !grounded("answers", [/CABA/i, /La Plata/i]) ||
    !grounded("source-presentacion", [/lámparas/i, /cerámica/i]) ||
    !grounded("piece-pieza-nube", [/Luz que se amasa/i])
  )
    throw Error("MISSING_SOURCE");
  const next = stageSuggestions(knowledge, suggestions, sources, ctx);
  if (
    !next.proposals.length ||
    next.proposals.some((p) => p.status !== "pending") ||
    JSON.stringify(next.discovery) !== JSON.stringify(knowledge.discovery)
  )
    throw Error("PENDING");
  const reviewed = {
    ...next,
    revision: 1,
    updatedBy: ctx.actor,
    updatedAt: ctx.at,
  };
  changeProfile({}, { "knowledge:v1": reviewed }, trialSlug, ctx.actor);
  return reviewed;
}
