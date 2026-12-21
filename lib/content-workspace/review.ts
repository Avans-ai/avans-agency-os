import { isDeepStrictEqual } from "node:util";
import { createHash } from "node:crypto";
import {
  contentHash,
  sketchTexts,
  actionNeedsAudit,
  auditGate,
  buildAuditRun,
} from "../../app/v2/os/modules/content-audit";
import {
  channelCopy,
  pieceChannels,
  pieceFormats,
} from "../../app/v2/os/modules/content-channels";
import {
  contentState,
  contentVersionLabel,
  contentTransitions,
  isDesignReview,
} from "../../app/v2/os/modules/content-workflow";
import type { ModuleRecord } from "../../app/v2/os/modules/types";
import { piecesKey, records, type SharedDoc } from "./model";
import type { ContentAiRequest } from "../content-ai/request";
import type { AuthContext } from "../auth/authorize";

type ReviewAccount = {
  org: string;
  id: string;
  slug: string;
  acaPilot: { id: string; slug: string; org: string } | null;
};
export function requiresClaude(
  ctx: AuthContext,
  account: ReviewAccount,
  scope?: string,
) {
  const membership = ctx.memberships.some(
    (m) => m.organizationId === account.org && m.organizationSlug === "avans",
  );
  return (
    membership &&
    (scope === "all" ||
      (scope === "aca" &&
        account.acaPilot?.id === account.id &&
        account.acaPilot.org === account.org &&
        account.acaPilot.slug === account.slug))
  );
}
// Use the stored version even if a browser supplies different text or context.
export function savedReview(input: ContentAiRequest, doc: SharedDoc) {
  const record = records(doc, piecesKey).find(
    (x) => x.id === input.piece.id && x.client === input.clientSlug,
  );
  if (!record || input.piece.fingerprint !== contentHash(record.values))
    throw Error("STALE");
  const values = record.values;
  const channels = pieceChannels(values);
  const formats = pieceFormats(values);
  const axes = input.axes.filter((x) => x.id === values.eje);
  const piece = {
    id: record.id,
    clientSlug: record.client,
    title: values.titulo || "",
    idea: values.idea || "",
    axis: axes[0]?.name || "",
    copy: values.copy || "",
    channels,
    formats: Object.fromEntries(
      channels.map((channel) => [channel, formats[channel]]),
    ),
    copies: Object.fromEntries(
      channels.map((channel) => [channel, channelCopy(values, channel)]),
    ),
    state: contentState(record),
    version: contentVersionLabel(record),
  };
  const editorialFields = [
    "communicationGoals",
    "commercialGoals",
    "audience",
    "pillars",
    "tone",
    "personality",
    "writingRules",
    "allowedWords",
    "forbiddenWords",
    "avoidExpressions",
  ];
  const plan = Object.fromEntries(
    Object.entries(input.guidelines.values).filter(([field]) =>
      editorialFields.includes(field),
    ),
  );
  const restricted: ContentAiRequest = {
    ...input,
    clientName: "Cuenta en revisión",
    clientSlug: "cuenta",
    piece: { ...piece, clientSlug: "cuenta", id: "pieza" },
    guidelines: {
      clientSlug: "cuenta",
      values: plan,
      revision: input.guidelines.revision,
    },
    axes: [],
    documents: [],
    learnings: [],
    peers: [],
    glossary: { avoid: [], use: [] },
    options: {},
  };
  return { record, restricted, sketch: sketchTexts(values) };
}
// Bind a provider receipt to this client, piece, revision, text and cycle.
export function reviewKey(record: ModuleRecord, revision: number) {
  const v = record.values;
  return createHash("sha256")
    .update(
      JSON.stringify([
        record.client,
        record.id,
        revision,
        contentTransitions(record).filter((t) => t.action === "request-changes")
          .length,
        v.titulo,
        v.idea,
        v.eje,
        pieceChannels(v).map((c) => [c, pieceFormats(v)[c], channelCopy(v, c)]),
        sketchTexts(v),
      ]),
    )
    .digest("hex");
}
export type Receipt = {
  reviewKey: string;
  rules: Parameters<typeof buildAuditRun>[0]["rules"];
  aiFindings: Parameters<typeof buildAuditRun>[0]["aiFindings"];
};
export async function verifyDeliveries(
  previous: SharedDoc,
  next: SharedDoc,
  lookup: (
    id: string,
    piece: string,
    revision: number,
  ) => Promise<Receipt | null>,
) {
  const old = new Map(records(previous, piecesKey).map((p) => [p.id, p]));
  for (const piece of records(next, piecesKey)) {
    const prior = old.get(piece.id);
    if (!prior || contentState(prior) === contentState(piece)) continue;
    const transition = contentTransitions(piece).at(-1);
    if (
      !transition ||
      !actionNeedsAudit(transition.action, isDesignReview(prior))
    )
      continue;
    const gate = auditGate(piece.values);
    if (
      gate.status !== "ok" ||
      gate.run.ai.status !== "ok" ||
      !gate.run.ai.runId
    )
      throw Error("AUDIT_REQUIRED");
    const run = gate.run;
    const receipt = await lookup(
      gate.run.ai.runId,
      piece.id,
      run.guidelinesRevision,
    );
    if (
      !receipt ||
      receipt.reviewKey !== reviewKey(piece, run.guidelinesRevision)
    )
      throw Error("INVALID_RECEIPT");
    const actual = buildAuditRun({
      ...run,
      values: piece.values,
      rules: receipt.rules,
      aiFindings: receipt.aiFindings,
    });
    if (
      !isDeepStrictEqual(
        JSON.parse(JSON.stringify(actual.findings)),
        run.findings,
      )
    )
      throw Error("INVALID_REVIEW");
  }
}
