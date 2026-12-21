import { fixture } from "./profile-response";
import { test, expect } from "@playwright/test";
import {
  prepareExample,
  checkExample,
  copy,
  answer,
  guideText,
} from "../lib/client-profile/example";
import { reviewProposal } from "../app/v2/os/knowledge/proposals";
import { availableSources } from "../app/v2/os/knowledge/profile-draft";

test("Taller Nube · las tres fuentes respaldan la ficha y requieren revisión", async () => {
  const t = await prepareExample("2026-12-21T12:00:00Z");
  expect(t.sources.map((s) => s.text)).toEqual([
    expect.stringContaining(answer),
    guideText,
    expect.stringContaining(copy),
  ]);
  expect(() => checkExample(t, fixture.slice(1))).toThrow("MISSING_SOURCE");
  const pending = checkExample(t, fixture);
  expect(pending.discovery.companyProfile.tagline).toBe("");
  const reviewed = pending.proposals.reduce(
    (k, p) => reviewProposal(k, p.id, "approve", t.ctx),
    pending,
  );
  expect(reviewed.discovery.companyProfile).toMatchObject({
    activity: fixture[0].value,
    tagline: fixture[1].value,
    coverage: fixture[2].value,
  });
  expect(availableSources(t.piece.client, reviewed, [t.piece])).toEqual(
    t.sources,
  );
});

import { createClient } from "@supabase/supabase-js";
import {
  generateTrial,
  trialRun,
  readTrial,
} from "../lib/client-profile/trial";
test("prueba de Claude · una reserva para dos pedidos, ámbito de rama y resultado reutilizable", async () => {
  const prev = process.env,
    realFetch = global.fetch;
  let row: Record<string, unknown> | undefined,
    calls = 0;
  const db = createClient("https://local.invalid", "prueba", {
    auth: { persistSession: false },
    global: {
      fetch: async (url, init) => {
        const req = new URL(String(url));
        expect(req.pathname).toBe("/rest/v1/agent_runs");
        switch (init?.method) {
          case "POST":
            if (row) return Response.json({ code: "23505" }, { status: 409 });
            row = {
              ...JSON.parse(String(init.body)),
              created_at: new Date().toISOString(),
            };
            return Response.json(null, { status: 201 });
          case "PATCH":
            expect(req.searchParams.get("status")).toBe("eq.running");
            row = { ...row, ...JSON.parse(String(init.body)) };
            return Response.json({ id: trialRun });
          default:
            expect(req.searchParams.get("organization_id")).toBe(
              "eq.org-ficticia",
            );
            expect(req.searchParams.get("id")).toBe("eq." + trialRun);
            return Response.json(row ? [row] : []);
        }
      },
    },
  });
  try {
    process.env = {
      ...prev,
      AVANS_PROFILE_TRIAL_ENABLED: "true",
      AVANS_AUTH_REQUIRED: "true",
      VERCEL: "1",
      VERCEL_ENV: "preview",
      VERCEL_GIT_COMMIT_REF: "sin-permiso",
      VERCEL_GIT_REPO_OWNER: "Avans-ai",
      VERCEL_GIT_REPO_SLUG: "avans-agency-os",
      NEXT_PUBLIC_SUPABASE_URL: "https://pxppohtfbbkbodjqqfqb.supabase.co",
      AI_PROVIDER: "anthropic",
      AI_MODEL: "claude-haiku-4-5-20251001",
      ANTHROPIC_API_KEY: "no-es-una-clave",
      AI_ASSISTANT_ENABLED: "false",
    };
    global.fetch = async (url, init) => {
      calls++;
      expect(String(url)).toBe("https://api.anthropic.com/v1/messages");
      const sent = JSON.parse(String(init?.body));
      expect(sent.max_tokens).toBeLessThanOrEqual(2400);
      expect(JSON.parse(sent.messages[0].content).sources).toHaveLength(3);
      expect(String(init?.body)).not.toContain("org-ficticia");
      return Response.json({
        usage: { input_tokens: 900, output_tokens: 120 },
        content: [
          {
            type: "tool_use",
            name: "proponer_ficha",
            input: { suggestions: fixture },
          },
        ],
      });
    };
    const generate = () => generateTrial(db, "org-ficticia");
    expect(await generate()).toEqual({ state: "off" });
    process.env.VERCEL_GIT_COMMIT_REF = "avans-ai";
    const both = await Promise.all([generate(), generate()]);
    expect(both.some((r) => r.state === "ready")).toBe(true);
    expect(row).toMatchObject({
      status: "succeeded",
      prompt_tokens: 900,
      completion_tokens: 120,
    });
    expect((await readTrial(db, "org-ficticia")).state).toBe("ready");
    expect(await generate()).toEqual({ state: "ready", suggestions: fixture });
    expect(calls).toBe(1);
    expect(process.env.AI_ASSISTANT_ENABLED).toBe("false");
  } finally {
    process.env = prev;
    global.fetch = realFetch;
  }
});
