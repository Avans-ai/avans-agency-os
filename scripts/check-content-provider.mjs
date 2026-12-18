// Prueba aislada de dos solicitudes con texto ficticio. Sólo registra métricas.
import ts from "typescript";
import { createRequire } from "node:module";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { createClient } from "@supabase/supabase-js";

const env = process.env;
if (
  env.VERCEL_ENV !== "preview" ||
  env.VERCEL_GIT_COMMIT_REF !== "avans-ai" ||
  process.argv[2] !== "--run-paid-check"
)
  throw Error("Ejecutar sólo manualmente en un entorno de pruebas autorizado.");
if (
  env.AVANS_AUTH_REQUIRED !== "true" ||
  env.AI_MODEL !== "claude-haiku-4-5-20251001" ||
  env.AI_PROVIDER !== "anthropic" ||
  !env.ANTHROPIC_API_KEY ||
  !env.SUPABASE_SERVICE_ROLE_KEY ||
  !env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
)
  throw Error("AVANS_CHECK CONFIG");
const dir = await mkdtemp(join(process.cwd(), "node_modules", ".avans-check-"));
try {
  const db = createClient(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
  const { error } = await db
    .from("content_workspaces")
    .select("revision", { head: true })
    .limit(1);
  if (error) throw Error("AVANS_CHECK STORAGE");
  console.log("AVANS_CHECK STORAGE OK");
  const paths = [
    "app/v2/os/assistant/providers",
    "app/v2/os/assistant/types",
    "lib/content-ai/request",
    "lib/content-ai/prompts",
    ...[
      "content-audit",
      "content-guideline-check",
      "content-workflow",
      "content-channels",
      "content-guidelines-model",
    ].map((file) => "app/v2/os/modules/" + file),
  ];
  const requireModule = createRequire(import.meta.url);
  for (const path of paths) {
    const code = ts.transpileModule(await readFile(path + ".ts", "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText;
    await mkdir(dirname(join(dir, path)), { recursive: true });
    await writeFile(join(dir, path + ".js"), code);
  }
  const { createProvider } = requireModule(join(dir, paths[0]));
  const { validateContentAiRequest, OUTPUT } = requireModule(
    join(dir, paths[2]),
  );
  const { buildContentPrompt } = requireModule(join(dir, paths[3]));
  const provider = createProvider({ ...env, AI_ASSISTANT_ENABLED: "true" });
  const clientSlug = "qa-ficcion";
  for (const action of ["wireframe", "improve"]) {
    const { input } = validateContentAiRequest(action, {
      clientSlug,
      clientName: "Taller Nube (ficción)",
      guidelines: {
        clientSlug,
        revision: 1,
        values: {
          tone: "Cercano, en voseo",
          writingRules:
            "El taller es exclusivamente presencial. Está prohibido ofrecer clases a distancia o por videollamada. El tono es cercano.",
          forbiddenWords: "gratis",
        },
      },
      piece: {
        clientSlug,
        id: "QA01",
        idea: "Presentar el taller de cerámica. No hay información de precios.",
        axis: "Talleres",
        title: "Taller de cerámica",
        copy: "Aprendé cerámica desde tu casa por videollamada. Escribinos.",
        channels: ["Instagram"],
        formats: { Instagram: "Post" },
        state: "Borrador",
        version: "v1",
      },
      options: { channel: "Instagram", format: "Post" },
    });
    const spec = OUTPUT[action],
      prompt = buildContentPrompt(action, input);
    if (JSON.stringify([prompt, spec.schema]).length > 15000)
      throw Error("AVANS_CHECK CONTEXT");
    const response = await provider.generateStructured({
      ...prompt,
      schema: spec.schema,
      toolName: spec.tool,
      maxTokens: spec.maxTokens,
      signal: AbortSignal.timeout(28000),
    });
    console.log(
      "AVANS_CHECK RESPONSE",
      action,
      response.usage.inputTokens,
      response.usage.outputTokens,
    );
    const out = spec.parse(response.data);
    const passed =
      action === "wireframe"
        ? out.frames.length === 1 &&
          !!out.frames[0].visual.trim() &&
          out.frames[0].visual.length <= 300
        : out.proposals.every(
            (p) =>
              p.copy.trim() &&
              !/videollamada|desde tu casa/i.test(p.copy + " " + p.headline),
          );
    console.log(
      "AVANS_CHECK",
      action,
      passed ? "OK" : "REVIEW",
      provider.model,
      "INPUT",
      response.usage.inputTokens,
      "OUTPUT",
      response.usage.outputTokens,
    );
    if (!passed) throw Error("AVANS_CHECK GUIDELINES");
  }
} catch (e) {
  console.error(
    "AVANS_CHECK FAILED",
    e.status || e.name,
    e.issues?.slice(0, 3).map((x) => x.code + " " + x.path.join(".")) || "",
  );
  process.exitCode = 1;
} finally {
  await rm(dir, { recursive: true, force: true });
}
