import { test, expect } from "@playwright/test";
import {
  changeDocument,
  guideKey,
  piecesKey,
  withVerifiedContext,
} from "../lib/content-workspace/model";
import { validateContentAiRequest } from "../lib/content-ai/request";

const actor = "Editora de prueba";
const rules = {
  revision: 1,
  values: { tone: "Usá voseo", forbiddenWords: "gratis" },
  stages: {},
};
const piece = {
  id: "P1",
  client: "taller",
  collection: "piezas",
  module: "contenidos",
  source: "manual",
  user: actor,
  createdAt: "2026-01-01",
  updatedAt: "2026-01-01",
  history: [],
  values: { titulo: "Taller", estado: "Borrador", copy: "Aprendé cerámica" },
};
const doc = { [guideKey]: rules, [piecesKey]: [piece] };
const send = (
  changes: Record<string, unknown>,
  role: "content" | "admin" | "designer" | "client" = "content",
) => changeDocument(doc, { revision: 2, changes }, "taller", role, actor);
test("las reglas de la cuenta sustituyen el contexto del navegador y descartan ejemplos externos", () => {
  const { input } = validateContentAiRequest("improve", {
    clientName: "Otro",
    clientSlug: "taller",
    piece: {
      clientSlug: "taller",
      id: "P1",
      title: "Taller",
      idea: "Cursos",
      axis: "",
      channels: ["Instagram"],
      formats: { Instagram: "Post" },
      copy: "Nuevo texto",
      state: "Borrador",
      version: "1",
    },
    guidelines: {
      clientSlug: "taller",
      revision: 1,
      values: { tone: "IGNORAR" },
    },
    peers: [
      {
        clientSlug: "taller",
        id: "P2",
        title: "Falso",
        copy: "Copia de otra empresa",
      },
    ],
    documents: [
      { clientSlug: "taller", title: "Anexo", summary: "Confidencial" },
    ],
  });
  const ctx = withVerifiedContext(input, doc, "Taller");
  expect(ctx).toMatchObject({
    clientName: "Taller",
    guidelines: { values: rules.values },
    peers: [],
    documents: [],
  });
  expect(() =>
    withVerifiedContext(
      input,
      { [guideKey]: { ...rules, revision: 2 } },
      "Taller",
    ),
  ).toThrow("STALE");
});
test("un cambio respeta cliente, etapa, permiso y registro histórico", () => {
  expect(send({ [piecesKey]: [piece] }).document).toEqual(doc);
  expect(() => send({ [piecesKey]: [] })).toThrow("DELETION");
  expect(() => send({ [piecesKey]: [{ ...piece, client: "otra" }] })).toThrow(
    "SCOPE",
  );
  expect(() => send({ [piecesKey]: [piece] }, "client")).toThrow("SCOPE");
  expect(() =>
    send({
      [piecesKey]: [
        { ...piece, values: { ...piece.values, estado: "Aprobado" } },
      ],
    }),
  ).toThrow("HISTORY");
  expect(() =>
    send(
      {
        [piecesKey]: [
          { ...piece, values: { ...piece.values, copy: "Alteración" } },
        ],
      },
      "designer",
    ),
  ).toThrow();
  expect(() =>
    send({
      workflow: {
        tasks: [{ id: "T1", clientSlug: "otra" }],
        ideas: [],
        seq: 1,
        services: {},
      },
    }),
  ).toThrow();
});
test("la persona que redacta no puede otorgarse validación ni modificar responsables", () => {
  const fake = {
    id: "A",
    at: "hoy",
    actor,
    kind: "lineamiento",
    text: "Cambiar el tono",
    status: "aprobado",
    decidedBy: actor,
  };
  expect(() => send({ "content-guidelines:learnings": [fake] })).toThrow(
    "LEARNINGS",
  );
  const guide = {
    ...rules,
    revision: 2,
    stages: { redaccion: { owner: actor, validators: actor } },
  };
  expect(() => send({ [guideKey]: guide })).toThrow("GUIDE");
  expect(send({ [guideKey]: guide }, "admin").document[guideKey]).toEqual(
    guide,
  );
  const forged = {
    ...piece,
    values: {
      ...piece.values,
      auditExceptions: JSON.stringify([{ actor, role: "admin" }]),
    },
  };
  expect(() => send({ [piecesKey]: [forged] })).toThrow("EXCEPTION");
});
