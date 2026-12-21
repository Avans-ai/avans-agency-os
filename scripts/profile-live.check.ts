// Prueba manual y acotada de una sola llamada. Ningún dato de una cuenta existente forma parte de la solicitud.
import { test } from "@playwright/test";
import { createProvider } from "../app/v2/os/assistant/providers";
import { draftProfile } from "../lib/client-profile/suggest";
import { prepareExample, checkExample } from "../tests/profile-example";

test("Taller Nube · documento, publicación y respuesta · Claude", async () => {
  const env = process.env;
  if (
    env.AVANS_PROFILE_TRIAL !== "qa-taller-nube-21" ||
    env.VERCEL !== "1" ||
    env.VERCEL_ENV !== "preview" ||
    env.VERCEL_GIT_COMMIT_REF !== "avans-ai" ||
    env.VERCEL_GIT_REPO_SLUG !== "avans-agency-os" ||
    env.VERCEL_GIT_REPO_OWNER?.toLowerCase() !== "avans-ai" ||
    env.AVANS_AUTH_REQUIRED !== "true" ||
    env.AI_PROVIDER !== "anthropic" ||
    env.AI_MODEL !== "claude-haiku-4-5-20251001" ||
    !env.ANTHROPIC_API_KEY ||
    Date.now() > Date.parse("2026-12-21T18:10:00Z")
  )
    throw Error("AVANS_QA_ENVIRONMENT");
  const example = await prepareExample(new Date().toISOString());
  let count = 0;
  const provider = createProvider(
    { ...env, AI_ASSISTANT_ENABLED: "true" },
    async (url, init) => {
      if (
        String(url) !== "https://api.anthropic.com/v1/messages" ||
        ++count !== 1 ||
        typeof init?.body !== "string" ||
        Buffer.byteLength(init.body) > 18000 ||
        JSON.parse(init.body).max_tokens > 2400
      )
        throw Error("LIMIT");
      return fetch(url, { ...init, redirect: "error" });
    },
  );
  if (!provider || provider.id !== "anthropic") throw Error("PROVIDER");
  const result = await draftProfile(provider, example.sources);
  if (count !== 1 || !result.usage.inputTokens || !result.usage.outputTokens)
    throw Error("NO_USAGE");
  const next = checkExample(example, result.suggestions);
  console.log("AVANS_FICHA · Prueba confirmada", {
    sources: 3,
    proposals: next.proposals.length,
    tokens: result.usage,
  });
});
