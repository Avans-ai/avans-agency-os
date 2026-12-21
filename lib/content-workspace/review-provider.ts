import "server-only";
import { createSupabaseAdminClient } from "../supabase/admin";
import { createProvider } from "../../app/v2/os/assistant/providers";
import { trialEnabled } from "../client-profile/trial";

// This pilot is separate from discovery. Unique reservation IDs apply across
// deployments, branches and users, even on provider errors and concurrent submits.
export function reviewProvider(org: string) {
  if (!trialEnabled(process.env)) return null;
  const model = "claude-haiku-4-5-20251001";
  let sent = false;
  return createProvider(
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
        Buffer.byteLength(init.body) > 52000 ||
        JSON.parse(init.body).max_tokens > 2200
      )
        throw Error("LIMIT");
      sent = true;
      const db = createSupabaseAdminClient();
      for (let i = 0; i < 8; i++) {
        const id = "bf1fa7cd-f7bf-4ccb-bebb-62c9e13c300" + i;
        const { error } = await db
          .from("agent_runs")
          .insert({
            id,
            organization_id: org,
            entity_type: "avans_revision_contenidos_1",
            status: "running",
            model,
            input: { reservation: i + 1 },
          });
        if (error?.code === "23505") continue;
        if (error) throw Error("RESERVE");
        let ok = false;
        try {
          const response = await fetch(url, { ...init, redirect: "error" });
          ok = response.ok;
          return response;
        } finally {
          await db
            .from("agent_runs")
            .update({ status: ok ? "succeeded" : "failed" })
            .eq("organization_id", org)
            .eq("id", id)
            .eq("status", "running");
        }
      }
      throw Error("QUOTA");
    },
  );
}
