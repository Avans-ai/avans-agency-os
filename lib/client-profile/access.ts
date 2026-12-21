import "server-only";
import { isDeepStrictEqual } from "node:util";
import { createSupabaseServerClient } from "../supabase/server";
import { createSupabaseAdminClient } from "../supabase/admin";
import { isKnowledge } from "../../app/v2/os/knowledge/state";
import type { KnowledgeSource } from "../../app/v2/os/knowledge/types";
import type { ProfileDocument } from "./model";
type Account = { id: string; org: string; slug: string; manage: boolean };
type Snapshot = {
  updatedAt: string;
  revision: number;
  exists: boolean;
  payload: Record<string, unknown>;
  document: ProfileDocument;
  refs: string[];
};

// The management document has stricter RLS and a separate revision from content.
// Source text lives only in knowledge_sources. Immutable references make a
// concurrent save safe: until the revision check succeeds readers see the old list.
export async function readProfile(a: Account): Promise<Snapshot> {
  if (!a.manage) throw Error("ACCESS");
  const db = await createSupabaseServerClient();
  const { data, error } = await db
    .from("client_discoveries")
    .select("revision,payload,updated_at")
    .eq("client_id", a.id)
    .eq("organization_id", a.org)
    .maybeSingle();
  if (error) throw Error("PROFILE");
  const payload = data?.payload ?? {};
  const document: ProfileDocument = { ...payload.workspaceV1 };
  const refs: string[] = payload.sourceRefsV1 ?? [];
  const k = document["knowledge:v1"];
  if (k) {
    const sources: KnowledgeSource[] = [];
    if (!Array.isArray(refs) || refs.length > 300) throw Error("REFS");
    for (let i = 0; i < refs.length; i += 40) {
      const batch = refs.slice(i, i + 40);
      const rows = await db
        .from("knowledge_sources")
        .select("id,metadata,raw_text")
        .eq("client_id", a.id)
        .eq("organization_id", a.org)
        .in("id", batch);
      if (rows.error) throw Error("SOURCES");
      for (const ref of batch) {
        const row = rows.data.find((r) => r.id === ref);
        if (!row?.metadata?.profileSource) throw Error("SOURCE_MISSING");
        sources.push({
          ...row.metadata.profileSource,
          rawText: row.raw_text ?? "",
        });
      }
    }
    document["knowledge:v1"] = { ...k, sources };
    if (!isKnowledge(document["knowledge:v1"], a.slug)) throw Error("INVALID");
  }
  return {
    updatedAt: data?.updated_at,
    revision: Number(data?.revision ?? 0),
    exists: !!data,
    payload,
    document,
    refs,
  };
}

export async function saveProfile(
  a: Account,
  original: Snapshot,
  document: ProfileDocument,
  userId: string,
) {
  if (!a.manage) throw Error("ACCESS");
  const db = createSupabaseAdminClient();
  const k = document["knowledge:v1"];
  const prior = original.document["knowledge:v1"]?.sources ?? [];
  const inserts: Record<string, unknown>[] = [];
  const refs = (k?.sources ?? []).map((source) => {
    const index = prior.findIndex(
      (old) => old.id === source.id && isDeepStrictEqual(source, old),
    );
    if (index !== -1) return original.refs[index];
    const id = crypto.randomUUID();
    const { rawText, ...profileSource } = source;
    inserts.push({
      id,
      organization_id: a.org,
      client_id: a.id,
      type: source.type,
      title: source.title,
      visibility: "managers",
      raw_text: rawText,
      version: source.version,
      metadata: { profileSource },
    });
    return id;
  });
  if (inserts.length) {
    const { error } = await db.from("knowledge_sources").insert(inserts);
    if (error) throw Error("SOURCE_WRITE");
  }
  const payload = {
    ...original.payload,
    workspaceV1: {
      ...document,
      "knowledge:v1": k ? { ...k, sources: undefined } : undefined,
    },
    sourceRefsV1: refs,
  };
  const patch = {
    payload,
    revision: original.revision + 1,
    updated_at: new Date().toISOString(),
    updated_by: userId,
  };
  const query = original.exists
    ? db
        .from("client_discoveries")
        .update(patch)
        .eq("organization_id", a.org)
        .eq("client_id", a.id)
        .eq("revision", original.revision)
        .eq("updated_at", original.updatedAt)
    : db
        .from("client_discoveries")
        .insert({ ...patch, organization_id: a.org, client_id: a.id });
  const { error, data } = await query.select("revision").maybeSingle();
  if (error && error.code !== "23505") throw Error("SAVE");
  return data?.revision ?? null;
}

// Reserve a request before contacting the provider. The updated_at check on
// both writers prevents losing a concurrent reservation or a profile change.
export async function reserveDraft(
  a: Account,
  original: Snapshot,
  userId: string,
  limit: number,
) {
  if (!a.manage) throw Error("ACCESS");
  const day = new Date().toISOString().slice(0, 10);
  const last = original.payload.profileUsageV1 as
    { day: string; count: number } | undefined;
  const count = last?.day === day ? last.count : 0;
  if (count >= limit) return "limit";
  const db = createSupabaseAdminClient();
  const patch = {
    payload: { ...original.payload, profileUsageV1: { day, count: count + 1 } },
    updated_by: userId,
    updated_at: new Date().toISOString(),
  };
  const query = original.exists
    ? db
        .from("client_discoveries")
        .update(patch)
        .eq("organization_id", a.org)
        .eq("client_id", a.id)
        .eq("revision", original.revision)
        .eq("updated_at", original.updatedAt)
    : db
        .from("client_discoveries")
        .insert({
          ...patch,
          organization_id: a.org,
          client_id: a.id,
          revision: 0,
        });
  const { data, error } = await query.select("id").maybeSingle();
  if (error && error.code !== "23505") throw Error("QUOTA");
  return data ? "ok" : "conflict";
}
