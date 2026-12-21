import { z } from "zod";
import { requireApiAuth, isSameOrigin } from "../../../../../lib/auth/session";
import {
  getAccount,
  getState,
} from "../../../../../lib/content-workspace/access";
import { piecesKey } from "../../../../../lib/content-workspace/model";
import {
  readProfile,
  reserveDraft,
} from "../../../../../lib/client-profile/access";
import {
  draftProfile,
  selectSources,
} from "../../../../../lib/client-profile/suggest";
import { burstLimited, dailyLimit } from "../../../../../lib/content-ai/usage";
import { availableSources } from "../../../../v2/os/knowledge/profile-draft";
import { createProvider } from "../../../../v2/os/assistant/providers";
import type { ModuleRecord } from "../../../../v2/os/modules/types";

const schema = z
  .object({
    profileRevision: z.number().int().nonnegative(),
    revision: z.number().int().nonnegative(),
    ids: z.array(z.string().max(180)).min(1).max(12),
  })
  .strict();
const json = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const conflict = () =>
  json(
    { message: "La cuenta cambió. Actualizá y revisá las fuentes otra vez." },
    409,
  );
export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;
  if (!auth.ctx || !isSameOrigin(request))
    return json({ error: "FORBIDDEN" }, 403);
  if (
    !request.headers.get("content-type")?.startsWith("application/json") ||
    Number(request.headers.get("content-length")) > 9000
  )
    return json({ error: "INPUT" }, 400);
  const text = await request.text();
  if (text.length > 9000) return json({ error: "SIZE" }, 413);
  const input = schema.safeParse(
    await Promise.resolve()
      .then(() => JSON.parse(text))
      .catch(() => null),
  );
  if (!input.success) return json({ error: "INPUT" }, 400);
  const { slug } = await params;
  try {
    const a = await getAccount(auth.ctx, slug);
    if (!a?.manage) return json({ error: "FORBIDDEN" }, 403);
    const provider = createProvider();
    if (
      !provider ||
      provider.id !== "anthropic" ||
      process.env.AVANS_PROFILE_AI_ENABLED !== "true"
    )
      return json(
        { message: "Claude no está habilitado para fichas en este entorno." },
        503,
      );
    const [state, profile] = await Promise.all([
      getState(a.id, a.org),
      readProfile(a),
    ]);
    if (
      state.revision !== input.data.revision ||
      profile.revision !== input.data.profileRevision
    )
      return conflict();
    const sources = availableSources(
      slug,
      profile.document["knowledge:v1"],
      (state.document[piecesKey] ?? []) as ModuleRecord[],
    );
    let selection;
    try {
      selection = selectSources(sources, input.data.ids);
    } catch {
      return json(
        {
          message:
            "Revisá la selección. Se admiten 12 fuentes y 32.000 caracteres en total.",
        },
        422,
      );
    }
    if (burstLimited("profile:" + auth.ctx.userId))
      return json({ message: "Esperá unos minutos antes de reintentar." }, 429);
    const reserved = await reserveDraft(
      a,
      profile,
      auth.ctx.userId,
      Math.min(3, dailyLimit()),
    );
    if (reserved === "conflict") return conflict();
    if (reserved === "limit")
      return json(
        { message: "Se alcanzó el límite diario de esta ficha." },
        429,
      );
    try {
      const result = await draftProfile(provider, selection);
      return json(result);
    } catch {
      return json(
        {
          message:
            "No se pudo obtener una propuesta con evidencia verificable. La ficha se conserva sin cambios.",
        },
        502,
      );
    }
  } catch {
    return json(
      {
        message:
          "No pudimos consultar la cuenta. No se aplicó ningún cambio en la ficha.",
      },
      503,
    );
  }
}
