import { identifyAca } from "../lib/client-profile/pilot-scope";
import { test, expect } from "@playwright/test";
import { strategyFixture } from "./strategy-fixture";
import { strategyExample } from "../lib/client-profile/strategy-example";
import { changeProfile } from "../lib/client-profile/model";
import { strategySources } from "../app/v2/os/knowledge/profile-draft";
import {
  checkedCampaign,
  startStrategy,
  editStrategy,
  explicitAnswers,
  fillAnswers,
  questionState,
} from "../app/v2/os/knowledge/strategy";
import { incorporate } from "../app/v2/os/knowledge/strategy-publish";
import { productionAssistantAllowed, draftAllowed, pilotAllowed, pilotSlots } from "../lib/client-profile/strategy";
import { type AuthContext } from "../lib/auth/authorize";
import type { KnowledgeState } from "../app/v2/os/knowledge/types";

test("Ficha · solo los textos y citas seleccionados, sin competidores inventados ni duplicados", async () => {
  const { sources } = await strategyExample();
  const x = strategyFixture();
  const check = () => checkedCampaign(x, sources, "Taller Nube");
  expect(check()).toEqual(x);
  expect(() =>
    checkedCampaign(
      x,
      sources.filter((s) => s.id !== "source-presentacion"),
      "Taller Nube",
    ),
  ).toThrow("EVIDENCE");
  x.benchmark[0].brand = "Sin aval";
  expect(check).toThrow("COMPETITOR");
  x.benchmark[0].brand = "Taller Nube";
  expect(check).toThrow("COMPETITOR");
  x.benchmark = [];
  expect(check().benchmark).toEqual([]);
  x.answers.push(x.answers[0]);
  expect(check).toThrow("CONFLICT");
});
test("Ficha · corrección manual, no se reenvían documentos por respuestas ni textos confidenciales", async () => {
  const { knowledge: k, sources, piece, ctx } = await strategyExample();
  const data = strategyFixture();
  const result = fillAnswers(k, data.answers, sources, ctx, true);
  expect(questionState(result.questionnaire.responses).collected).toBe(1);
  const texts = () => strategySources(k.clientSlug, result, [piece]);
  const get = () => texts().find((s) => s.id === "answers")?.text;
  expect(get()).toContain("La Plata");
  expect(get()).not.toContain("lámparas");
  result.questionnaire.responses["companyProfile.coverage"].permission =
    "confidential";
  expect(get()).toBeUndefined();
  expect(texts().find((x) => x.id === "piece-pieza-nube")?.text).toContain(
    "Luz que se amasa",
  );
  const r = result.questionnaire.responses["companyProfile.activity"];
  r.origin = "manual";
  r.value = "";
  expect(
    fillAnswers(result, data.answers, sources, ctx, true).questionnaire
      .responses["companyProfile.activity"].value,
  ).toBe("");
  expect(() => strategySources("otra", result, [piece])).toThrow("SCOPE");
});
test("Ficha · dos documentos con zonas de cobertura opuestas requieren revisión", () => {
  const input = explicitAnswers([
    {
      id: "source-1",
      label: "uno",
      text: "Cobertura: La Plata\nLema: Luz que se amasa",
    },
    {
      id: "source-2",
      label: "dos",
      text: "Cobertura: CABA\nActividad: por definir",
    },
  ]);
  expect([...input.conflicts]).toEqual(["companyProfile.coverage"]);
  expect(input.answers.map((x) => x.questionId)).toEqual([
    "companyProfile.tagline",
  ]);
});
test("Ficha · tres capítulos editables, incorporables una sola vez, con persistencia validada", async () => {
  const { knowledge, sources, ctx } = await strategyExample();
  const data = strategyFixture();
  let k: KnowledgeState = startStrategy(
    knowledge,
    data,
    sources,
    ctx,
    "Taller Nube",
  );
  const q = k.questionnaire.responses["companyProfile.activity"];
  q.origin = "manual";
  q.value = "Taller de iluminación";
  k = editStrategy(
    k,
    "discovery",
    { ...data, discovery: { ...data.discovery!, business: "Luz a medida" } },
    ctx,
  );
  k = incorporate(k, "discovery", ctx);
  expect(k.discovery.companyProfile.definition).toBe("Luz a medida");
  expect(k.discovery.companyProfile.activity).toBe("Taller de iluminación");
  expect(k.discovery.companyProfile.status).toBe("Borrador");
  k = incorporate(k, "benchmark", ctx);
  expect(k.benchmark.findings[0]?.values.brand).toBe("Lumbre Sur");
  k = incorporate(k, "plan", ctx);
  expect(k.plan.modules.estrategia?.map((x) => x.section).sort()).toEqual([
    "channels",
    "objectives",
    "positioning",
    "voice",
  ]);
  expect(() => incorporate(k, "plan", ctx)).toThrow("pendiente");
  const state = { ...k, updatedBy: ctx.actor, revision: 1 };
  expect(
    changeProfile({}, { "knowledge:v1": state }, k.clientSlug, ctx.actor)[
      "knowledge:v1"
    ]?.strategyDraft?.applied,
  ).toEqual({ discovery: true, benchmark: true, plan: true });
  expect(() =>
    changeProfile({}, { "knowledge:v1": state }, "otra", ctx.actor),
  ).toThrow("SCOPE");
});
test("Ficha · un dato revisado en Discovery permanece al incorporar la estrategia", async () => {
  const { knowledge: k, sources, ctx } = await strategyExample();
  k.discovery.companyProfile.definition = "Texto revisado por el equipo";
  const draft = startStrategy(
    k,
    strategyFixture(),
    sources,
    ctx,
    "Taller Nube",
  );
  expect(
    incorporate(draft, "discovery", ctx).discovery.companyProfile.definition,
  ).toBe("Texto revisado por el equipo");
});
test("Piloto · solo ACA, producción, organización y administrador correctos", () => {
  const ctx: AuthContext = {
    userId: "example",
    name: null,
    email: "qa@example.com",
    assignments: [],
    memberships: [
      { organizationId: "org", organizationSlug: "avans", role: "admin" },
    ],
  };
  const entry = {
    id: "id",
    org: "org",
    manage: true,
    name: "ACA",
    slug: "nombre-de-ruta-interno",
  };
  const account = { ...entry, acaPilot: identifyAca([entry], entry) };
  expect(
    identifyAca([entry, { ...entry, id: "segunda", slug: "otra" }], entry),
  ).toBeNull();
  expect(identifyAca([{ ...entry, id: "segunda" }], entry)).toBeNull();
  const env = {
    NODE_ENV: "production",
    AVANS_AUTH_REQUIRED: "true",
    VERCEL: "1",
    VERCEL_ENV: "production",
    VERCEL_GIT_REPO_OWNER: "Avans-ai",
    VERCEL_GIT_REPO_SLUG: "avans-agency-os",
    NEXT_PUBLIC_SUPABASE_URL: "https://pxppohtfbbkbodjqqfqb.supabase.co",
    AI_MODEL: "claude-haiku-4-5-20251001",
    AI_PROVIDER: "anthropic",
    ANTHROPIC_API_KEY: "test-only",
  } as NodeJS.ProcessEnv;
  const active={...account,edit:true,contentActive:true};
  expect(draftAllowed(ctx,active,env)).toBe(true);
  for (const role of ["project_manager","content_manager","designer","cliente","viewer","proveedor_externo"] as const) {
    const person={...ctx,memberships:[{...ctx.memberships[0],role}],assignments:[{
      organizationId:"org",clientId:active.id,active:true,serviceId:"contenidos",canEdit:true,canManage:false
    }]};
    const scoped={...active,manage:false};
    expect(draftAllowed(person,scoped,env)).toBe(["project_manager","content_manager"].includes(role));
    expect(pilotAllowed(person,scoped,env)).toBe(false);
    const staff=["project_manager","content_manager","designer"].includes(role);
    expect(productionAssistantAllowed(person,scoped,env)).toBe(staff);
    expect(productionAssistantAllowed(person,scoped,{...env,VERCEL_ENV:"preview",VERCEL_GIT_COMMIT_REF:"avans-ai"})).toBe(staff);
    expect(productionAssistantAllowed(person,scoped,{...env,VERCEL_ENV:"preview",VERCEL_GIT_COMMIT_REF:"otra"})).toBe(false);
    expect(productionAssistantAllowed({...person,assignments:[]},scoped,env)).toBe(false);
    expect(productionAssistantAllowed(person,{...scoped,id:"otro"},env)).toBe(false);
    expect(draftAllowed({...person,assignments:[]},scoped,env)).toBe(false);
    expect(draftAllowed(person,{...scoped,edit:false},env)).toBe(false);
    expect(draftAllowed(person,{...scoped,contentActive:false},env)).toBe(false);
    expect(draftAllowed(person,{...scoped,slug:"otra"},env)).toBe(false);
    expect(draftAllowed(person,{...scoped,org:"otra"},env)).toBe(false);
    expect(draftAllowed(person,scoped,{...env,VERCEL_ENV:"preview"})).toBe(false);
  }
  expect(pilotAllowed(ctx, account, env)).toBe(true);
  expect(
    pilotAllowed(ctx, account, {
      ...env,
      NEXT_PUBLIC_SUPABASE_URL: env.NEXT_PUBLIC_SUPABASE_URL + "  ",
    }),
  ).toBe(true);
  expect(
    pilotAllowed(ctx, account, {
      ...env,
      AVANS_ACA_STRATEGY_ENABLED: "false ",
    }),
  ).toBe(false);
  expect(new Set(pilotSlots).size).toBe(4);
  for (const diff of [
    { slug: "otro" },
    { id: "otra" },
    { acaPilot: null },
    { name: "otro" },
    { org: "otra" },
    { manage: false },
  ])
    expect(pilotAllowed(ctx, { ...account, ...diff }, env)).toBe(false);
  expect(
    pilotAllowed(ctx, account, {
      ...env,
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "avans-ai",
    }),
  ).toBe(false);
  expect(pilotAllowed(null, account, env)).toBe(false);
  ctx.memberships[0].role = "socio";
  expect(pilotAllowed(ctx, account, env)).toBe(false);
});
