import { createProvider } from "../../app/v2/os/assistant/providers";
import type { Suggestion } from "../../app/v2/os/knowledge/profile-draft";
import { draftProfile } from "./suggest";
import { prepareExample, checkExample } from "./example";
import type { AuthContext } from "../auth/authorize";
import type { createSupabaseAdminClient } from "../supabase/admin";

export const trialRun = "3b9e0258-e3bf-43a1-a8e6-0811a03f6b8e";
const tag = "avans_ficha_ficticia_1";
const model = "claude-haiku-4-5-20251001";
type Database = ReturnType<typeof createSupabaseAdminClient>;
export function trialOrganization(ctx: AuthContext | null) {
  return ctx?.memberships.find(
    (m) => m.organizationSlug === "avans" && m.role === "admin",
  )?.organizationId;
}

type TrialResult =
  | { state: "ready"; suggestions: Suggestion[] }
  | { state: "running" | "failed" | "off" | "new" };

// Only this preset can use the single Avans trial. No user-supplied text, IDs,
// attachments, identity, database text or customer information enter the prompt.
export function trialEnabled(env: NodeJS.ProcessEnv) {
  return (
    env.AVANS_PROFILE_TRIAL_ENABLED?.trim().toLowerCase() !== "false" &&
    env.AVANS_AUTH_REQUIRED === "true" &&
    env.VERCEL === "1" &&
    (env.VERCEL_ENV === "production" ||
      (env.VERCEL_ENV === "preview" &&
        env.VERCEL_GIT_COMMIT_REF === "avans-ai")) &&
    env.VERCEL_GIT_REPO_OWNER?.toLowerCase() === "avans-ai" &&
    env.VERCEL_GIT_REPO_SLUG === "avans-agency-os" &&
    env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/\/$/, "") ===
      "https://pxppohtfbbkbodjqqfqb.supabase.co" &&
    env.AI_MODEL?.trim() === model &&
    env.AI_PROVIDER?.trim() === "anthropic" &&
    !!env.ANTHROPIC_API_KEY?.trim()
  );
}
export async function readTrial(
  db: Database,
  org: string,
): Promise<TrialResult> {
  const { data, error } = await db
    .from("agent_runs")
    .select("output,status,created_at")
    .eq("organization_id", org)
    .eq("entity_type", tag)
    .eq("id", trialRun)
    .maybeSingle();
  if (error) throw Error("TRIAL_STORAGE");
  if (!data) return { state: trialEnabled(process.env) ? "new" : "off" };
  if (data.status !== "succeeded")
    return {
      state:
        data.status === "running" &&
        Date.now() - Date.parse(data.created_at) < 100000
          ? "running"
          : "failed",
    };
  const example = await prepareExample(data.created_at);
  const suggestions = data.output?.suggestions;
  checkExample(example, suggestions);
  return { state: "ready", suggestions };
}
export async function generateTrial(
  db: Database,
  org: string,
): Promise<TrialResult> {
  const existing = await readTrial(db, org);
  if (existing.state !== "new") return existing;
  const example = await prepareExample(new Date().toISOString());
  // Independent, fixed-input trial. This does not enable any general assistant.
  let sent = false;
  const provider = createProvider(
    {
      AVANS_AUTH_REQUIRED: "true",
      VERCEL: "1",
      AI_ASSISTANT_ENABLED: "true",
      AI_PROVIDER: "anthropic",
      AI_MODEL: model,
      ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY,
    },
    async (url, init) => {
      if (
        sent ||
        String(url) !== "https://api.anthropic.com/v1/messages" ||
        typeof init?.body !== "string" ||
        Buffer.byteLength(init.body) > 18000 ||
        JSON.parse(init.body).max_tokens > 2400
      )
        throw Error("LIMIT");
      sent = true;
      return fetch(url, { ...init, redirect: "error" });
    },
  );
  if (!provider || provider.id !== "anthropic") return { state: "off" };
  // Atomic reservation across preview and production, including concurrent clicks.
  const { error } = await db.from("agent_runs").insert({
    id: trialRun,
    organization_id: org,
    entity_type: tag,
    status: "running",
    model,
    input: { sourceCount: 3 },
  });
  if (error?.code === "23505") return readTrial(db, org);
  if (error) throw Error("RESERVE");
  const finish = (values: Record<string, unknown>) =>
    db
      .from("agent_runs")
      .update(values)
      .eq("id", trialRun)
      .eq("organization_id", org)
      .eq("entity_type", tag)
      .eq("status", "running")
      .select("id")
      .single();
  try {
    const { suggestions, usage } = await draftProfile(
      provider,
      example.sources,
    );
    if (!sent || !usage.inputTokens || !usage.outputTokens)
      throw Error("USAGE");
    checkExample(example, suggestions);
    const result = await finish({
      status: "succeeded",
      output: { suggestions },
      prompt_tokens: usage.inputTokens,
      completion_tokens: usage.outputTokens,
    });
    if (result.error || !result.data) throw Error("PERSIST");
    return { state: "ready", suggestions };
  } catch {
    await finish({
      status: "failed",
      error_message: "No se pudo verificar la prueba de ficha.",
    });
    return { state: "failed" };
  }
}
