import { test, expect } from "@playwright/test";
import {
  prepareExample,
  checkExample,
  copy,
  answer,
  guideText,
} from "./profile-example";
import { reviewProposal } from "../app/v2/os/knowledge/proposals";
import { availableSources } from "../app/v2/os/knowledge/profile-draft";

test("Taller Nube · las tres fuentes respaldan la ficha y requieren revisión", async () => {
  const t = await prepareExample("2026-12-21T12:00:00Z");
  expect(t.sources.map((s) => s.text)).toEqual([
    expect.stringContaining(answer),
    guideText,
    expect.stringContaining(copy),
  ]);
  const fixture = [
    {
      target: "companyProfile.activity",
      source: "source-presentacion",
      value: "Fabrica lámparas de cerámica a mano",
      quote: guideText,
      description: "",
    },
    {
      target: "companyProfile.tagline",
      source: "piece-pieza-nube",
      value: "Luz que se amasa",
      quote: copy,
      description: "",
    },
    {
      target: "companyProfile.coverage",
      source: "answers",
      value: "CABA y La Plata",
      quote: answer,
      description: "",
    },
  ];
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
