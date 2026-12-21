import { z } from "zod";
import { requireApiAuth, isSameOrigin } from "../../../../../lib/auth/session";
import {
  getAccount,
  getState,
} from "../../../../../lib/content-workspace/access";
import { piecesKey } from "../../../../../lib/content-workspace/model";
import { readProfile } from "../../../../../lib/client-profile/access";
import { selectSources } from "../../../../../lib/client-profile/suggest";
import { burstLimited } from "../../../../../lib/content-ai/usage";
import { strategySources } from "../../../../v2/os/knowledge/profile-draft";
import {
  pilotAllowed,
  runStrategy,
  remaining,
} from "../../../../../lib/client-profile/strategy";
import { createSupabaseAdminClient } from "../../../../../lib/supabase/admin";
import { contentHash } from "../../../../v2/os/knowledge/sources";
export const maxDuration = 75;
import type { ModuleRecord } from "../../../../v2/os/modules/types";

const schema = z
  .object({
    profileRevision: z.number().int().nonnegative(),
    revision: z.number().int().nonnegative(),
    confirmed: z.literal(true).optional(),
    fingerprint: z.string().length(64).optional(),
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
    if (!pilotAllowed(auth.ctx, a))
      return json(
        { message: "Claude no está habilitado para esta ficha." },
        503,
      );
    if (!input.data.confirmed || !input.data.fingerprint)
      return json({ error: "CONFIRM_SELECTION" }, 400);
    const [state, profile] = await Promise.all([
      getState(a.id, a.org),
      readProfile(a),
    ]);
    if (
      state.revision !== input.data.revision ||
      profile.revision !== input.data.profileRevision
    )
      return conflict();
    const sources = strategySources(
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
    if (
      (await contentHash(JSON.stringify(selection))) !== input.data.fingerprint
    )
      return conflict();
    if (
      selection.some((s) =>
        /-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:sk-ant-|sbp_|sb_secret_)[a-z0-9_-]{12,}|(?:password|contrase[nñ]a|api[ _-]?key|token)\s*[:=]\s*\S+/i.test(
          s.text,
        ),
      )
    )
      return json(
        {
          message:
            "Quitá las claves o credenciales de los textos seleccionados.",
        },
        422,
      );
    const db = createSupabaseAdminClient();
    try {
      const data = await runStrategy(db, {
        ctx: auth.ctx,
        org: a.org,
        account: a,
        sources: selection,
      });
      return json({
        data,
        attempts: await remaining(db, a.org)
          .then((r) => r.slots.length)
          .catch(() => 0),
      });
    } catch (err) {
      const code = err instanceof Error ? err.message : "";
      const attempts = await remaining(db, a.org)
        .then((r) => r.slots.length)
        .catch(() => 0);
      if (code === "BUSY" || code === "LIMIT")
        return json(
          {
            message:
              code === "BUSY"
                ? "Ya hay un análisis en curso."
                : "Se agotaron las pruebas de ACA.",
            attempts,
          },
          429,
        );
      return json(
        {
          attempts,
          message:
            code === "SIZE"
              ? "Elegí menos texto."
              : "No pudimos verificar el análisis. Se conservaron las respuestas y los informes anteriores.",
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
