import { requireApiAuth, isSameOrigin } from "../../../../lib/auth/session";
import { createSupabaseAdminClient } from "../../../../lib/supabase/admin";
import {
  generateTrial,
  trialOrganization,
} from "../../../../lib/client-profile/trial";
export const maxDuration = 60;
function send(value: unknown, status = 200) {
  return Response.json(value, {
    status,
    headers: { "cache-control": "private, no-store" },
  });
}
export async function POST(req: Request) {
  const auth = await requireApiAuth();
  if (!auth.ok) return auth.response;
  const org = trialOrganization(auth.ctx);
  if (!org || !isSameOrigin(req)) return send({ error: "FORBIDDEN" }, 403);
  if (
    new URL(req.url).search ||
    (req.body && !(await req.body.getReader().read()).done)
  )
    return send({ error: "FIXED_INPUT" }, 400);
  try {
    const result = await generateTrial(createSupabaseAdminClient(), org);
    return send(
      result,
      result.state === "failed" || result.state === "off" ? 503 : 200,
    );
  } catch {
    return send({ state: "failed" }, 503);
  }
}
