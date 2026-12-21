import { test, expect } from "@playwright/test";
import {
  editorialAxes,
  editorialPlan,
  editorialRevision,
} from "../app/v2/os/modules/editorial-plan";
import { healthByMonth } from "../app/v2/os/modules/content-health";
import {
  auditGate,
  buildAuditRun,
  contentHash,
  runRuleAudit,
  withAuditRun,
} from "../app/v2/os/modules/content-audit";
import { applyContentAction } from "../app/v2/os/modules/content-workflow";
import {
  baseWireframe,
  withWireframe,
} from "../app/v2/os/modules/content-wireframe";
import { channelValues } from "../app/v2/os/modules/content-channels";
import type { ModuleRecord } from "../app/v2/os/modules/types";
import type { KnowledgeState } from "../app/v2/os/knowledge/types";
import {
  changeDocument,
  guideKey,
  piecesKey,
  withVerifiedContext,
} from "../lib/content-workspace/model";
import {
  requiresClaude,
  reviewKey,
  savedReview,
  verifyDeliveries,
} from "../lib/content-workspace/review";
import { validateContentAiRequest } from "../lib/content-ai/request";
import type { AuthContext } from "../lib/auth/authorize";
const v: Record<string, string> = {
  titulo: "Paseo",
  estado: "Borrador",
  eje: "E1",
  idea: "Caminar",
  copy: "Conocé el barrio",
  fecha: "2026-12-19",
  ...channelValues(["Instagram", "LinkedIn"], {
    Instagram: "Carrusel",
    LinkedIn: "Carrusel",
  }),
};
const piece: ModuleRecord = {
  id: "P1",
  client: "prueba",
  module: "contenidos",
  collection: "piezas",
  source: "manual",
  createdAt: "2026-12-01",
  updatedAt: "2026-12-01",
  user: "Editor",
  history: [],
  values: v,
};
const guidelines = {
  forbiddenWords: ["gratis"],
  avoidExpressions: [],
  allowedWords: [],
  writingRules: [],
  fichaAvoid: [],
  fichaUse: [],
  donts: [],
};
const rules = runRuleAudit({ values: v, guidelines, peers: [] });
const audit = buildAuditRun({
  values: v,
  actor: "Editor",
  at: "2026-12-21",
  id: "R1",
  ai: { status: "ok", runId: "ai1" },
  guidelinesRevision: 1,
  rules,
  contentVersion: "v1",
});
const doc = {
  [piecesKey]: [piece],
  [guideKey]: { revision: 1, stages: {}, values: { forbiddenWords: "gratis" } },
};
const input = validateContentAiRequest("audit", {
  clientSlug: "prueba",
  clientName: "Prueba",
  piece: {
    id: "P1",
    clientSlug: "prueba",
    title: "Título falso",
    copy: "Texto falso",
    axis: "E1",
    channels: [],
    formats: {},
    state: "",
    version: "",
    idea: "",
    fingerprint: contentHash(v),
  },
  guidelines: { clientSlug: "prueba", revision: 1, values: {} },
}).input;
test("salud del servicio cuenta una pieza multicanal una vez, cruza diciembre y aísla clientes", () => {
  const another = (fecha: string, id: string) => ({
    ...piece,
    id,
    values: { ...v, fecha, estado: "Información del cliente" },
  });
  const data = healthByMonth(
    [
      piece,
      another("2027-01-01", "2"),
      another("", "3"),
      another("2026-11-20", "4"),
      { ...piece, client: "otra" },
    ],
    "prueba",
    "2026-12-31",
  );
  expect(data.months.map((m) => [m.id, m.total])).toEqual([
    ["2026-12", 1],
    ["2027-01", 1],
    ["2027-02", 0],
    ["2027-03", 0],
  ]);
  expect(data.visible).toEqual(["Borrador", "Información del cliente"]);
  expect(data.undated).toBe(1);
});
test("solo decisiones validadas, eje reutilizable y caducidad por cambio de voz del plan", () => {
  const k = {
    clientSlug: "prueba",
    plan: {
      modules: {
        estrategia: [
          {
            id: "v",
            section: "voice",
            status: "Validado",
            values: { sound: "Cercano", private: "oculto" },
          },
        ],
        contenidos: [
          {
            id: "E1",
            section: "contentAxes",
            status: "Validado",
            values: { name: "Barrio", insight: "oculto" },
          },
          {
            id: "r",
            section: "contentRules",
            status: "Validado",
            values: { type: "Siempre", rule: "Voseo" },
          },
          {
            id: "d",
            section: "contentRules",
            status: "Borrador",
            values: { rule: "oculto" },
          },
          {
            id: "e",
            demo: true,
            section: "contentRules",
            status: "Validado",
            values: { rule: "oculto" },
          },
        ],
      },
    },
  } as unknown as KnowledgeState;
  const plan = editorialPlan(k, "prueba");
  expect(JSON.stringify(plan)).not.toContain("oculto");
  expect(plan.values).toMatchObject({
    writingRules: "Voseo",
    tone: "Cercano",
    pillars: "Barrio",
  });
  expect(editorialAxes(plan, "prueba", [])[0].id).toBe("E1");
  expect(editorialPlan(k, "otro").rules).toHaveLength(0);
  const revision = editorialRevision(1, plan);
  expect(auditGate(withAuditRun(v, audit), revision).status).toBe("stale");
  expect(
    withVerifiedContext(
      { ...input, guidelines: { ...input.guidelines, revision } },
      doc,
      "Prueba",
      {
        plan,
        donts: [],
        writingRules: "Voseo",
        documents: [],
        glossary: undefined,
      },
    ).guidelines.values.tone,
  ).toBe("Cercano");
  expect(() =>
    changeDocument(
      doc,
      {
        revision: 1,
        changes: { [guideKey]: { revision: 2, stages: {}, values: {} } },
      },
      "prueba",
      "content",
      "Editor",
    ),
  ).toThrow("GUIDE");
});
test("el texto del boceto activo invalida la revisión y un crítico frena el pase también en el servidor", () => {
  const frame = baseWireframe({
    channel: "Instagram",
    format: "Carrusel",
    values: v,
    visual: {},
    by: "Editor",
    at: "2026-12-20",
  });
  frame.frames[1].text = "Todo gratis";
  const values = withWireframe(v, frame);
  expect(
    runRuleAudit({ values, guidelines, peers: [] }).findings,
  ).toContainEqual(
    expect.objectContaining({
      field: "boceto",
      severity: "critical",
      element: expect.stringContaining("cuadro 2"),
    }),
  );
  expect(auditGate(withAuditRun(values, audit)).status).toBe("stale");
  const before = { ...piece, values };
  const forged = { ...audit, contentHash: contentHash(values), findings: [] };
  const after = applyContentAction(
    { ...before, values: withAuditRun(values, forged) },
    "submit",
    { actor: "Editor", role: "content" },
  );
  expect(() =>
    changeDocument(
      { ...doc, [piecesKey]: [before] },
      { revision: 1, changes: { [piecesKey]: [after] } },
      "prueba",
      "content",
      "Editor",
    ),
  ).toThrow("CRITICAL");
});
test("el servidor revisa la versión persistida, excluye fuentes privadas y rechaza el envío si falta el comprobante de Claude", async () => {
  const previous = withVerifiedContext(input, doc, "Prueba");
  const { restricted } = savedReview(
    {
      ...previous,
      documents: [
        { clientSlug: "prueba", title: "Privado", summary: "oculto" },
      ],
    },
    doc,
  );
  expect(restricted.piece.copy).toBe(v.copy);
  expect(restricted.documents).toHaveLength(0);
  expect(() =>
    savedReview(input, {
      [piecesKey]: [{ ...piece, values: { ...v, copy: "nueva" } }],
    }),
  ).toThrow("STALE");
  const after = applyContentAction(
    { ...piece, values: withAuditRun(v, audit) },
    "submit",
    { actor: "Editor", role: "content" },
  );
  const next = { ...doc, [piecesKey]: [after] };
  await expect(verifyDeliveries(doc, next, async () => null)).rejects.toThrow(
    "INVALID_RECEIPT",
  );
  const receipt = { rules, reviewKey: reviewKey(piece, 1), aiFindings: [] };
  await expect(
    verifyDeliveries(doc, next, async () => receipt),
  ).resolves.toBeUndefined();
  await expect(
    verifyDeliveries(doc, next, async () => ({
      ...receipt,
      aiFindings: [{ severity: "critical" } as never],
    })),
  ).rejects.toThrow("INVALID_REVIEW");
  const ctx = {
    memberships: [{ organizationId: "1", organizationSlug: "avans" }],
  } as AuthContext;
  const account = { org: "1", id: "a", slug: "uno", acaPilot: null };
  expect(requiresClaude(ctx, account)).toBe(false);
  expect(requiresClaude(ctx, account, "aca")).toBe(false);
  expect(requiresClaude(ctx, { ...account, acaPilot: account }, "aca")).toBe(
    true,
  );
  expect(requiresClaude(ctx, { ...account, org: "2" }, "all")).toBe(false);
});
