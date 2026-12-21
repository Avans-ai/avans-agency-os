import { z } from "zod";
import { isDeepStrictEqual as same } from "node:util";
import { serviceCatalog, type ServiceId } from "../../app/v2/os/os-data";
import { collectionDef } from "../../app/v2/os/modules/collections";
import type { ServiceModuleState } from "../../app/v2/os/service-modules";
import type { ModuleRecord } from "../../app/v2/os/modules/types";

const service = z.enum(serviceCatalog.map((s) => s.id));
const event = z
  .object({
    at: z.iso.datetime(),
    actor: z.string().max(200),
    action: z.string().max(500),
  })
  .strict();
export const contracts = z
  .object({
    version: z.literal(1),
    clientSlug: z.string(),
    modules: z.partialRecord(
      service,
      z
        .object({
          serviceId: service,
          active: z.boolean(),
          kind: z.literal("contracted"),
          scope: z.string().max(4000),
          startDate: z.union([z.literal(""), z.iso.date()]),
          leader: z.string().max(150),
          history: z.array(event).max(600),
          updatedAt: z.string(),
          updatedBy: z.string(),
        })
        .strict(),
    ),
  })
  .strict();
const record = z
  .object({
    id: z.string().min(1).max(110),
    client: z.string(),
    module: service,
    collection: z.string(),
    source: z.literal("manual"),
    user: z.string(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    values: z.record(z.string().max(100), z.string().max(30000)),
    history: z
      .array(
        z.object({
          at: z.iso.datetime(),
          user: z.string(),
          text: z.string().max(2000),
        }),
      )
      .min(1)
      .max(600),
  })
  .strict();
export const privateCollection =
  /^module:(?!contenidos:)[a-z0-9-]+:[a-z0-9-]+$/;
export function validateContracts(
  old: ServiceModuleState | undefined,
  value: unknown,
  actor: string,
) {
  const x = contracts.parse(value);
  const mods = x.modules;
  for (const id of Object.keys(old?.modules ?? {}) as ServiceId[])
    if (!mods[id]) throw Error("HISTORY");
  for (const [key, row] of Object.entries(mods)) {
    if (row.serviceId !== key) throw Error("SERVICE");
    const prior = old?.modules[row.serviceId];
    if (same(prior, row)) continue;
    if (
      !prior &&
      key === "contenidos" &&
      row.active &&
      !row.history.length &&
      !row.updatedAt &&
      !row.updatedBy &&
      !row.scope &&
      !row.leader &&
      !row.startDate
    )
      continue;
    const offset = prior?.history.length || 0;
    if (
      (row.active && !row.scope.trim()) ||
      row.updatedBy !== actor ||
      row.history.length <= offset ||
      !same(row.history.slice(0, offset), prior?.history ?? []) ||
      row.history
        .slice(offset)
        .some((h) => h.actor !== actor || h.at !== row.updatedAt)
    )
      throw Error("CONTRACT");
  }
  if (!mods.contenidos) throw Error("MISSING");
  return x;
}
export function checkedRecords(
  key: string,
  v: unknown,
  prior: ModuleRecord[],
  config: ServiceModuleState | undefined,
  slug: string,
  actor: string,
) {
  const [, module, name] = key.split(":");
  const id = service.parse(module);
  if (!privateCollection.test(key) || !config?.modules[id]?.active)
    throw Error("INACTIVE");
  const def = collectionDef(id, name);
  if (!def) throw Error("COLLECTION");
  const items = record.array().max(1500).parse(v);
  const old = new Map(prior.map((x) => [x.id, x]));
  if (
    new Set(items.map((x) => x.id)).size !== items.length ||
    prior.some((x) => !items.some((y) => x.id === y.id))
  )
    throw Error("HISTORY");
  for (const x of items) {
    const before = old.get(x.id);
    if (x.module !== id || x.collection !== name || x.client !== slug)
      throw Error("SCOPE");
    if (same(x, before)) continue;
    if (
      x.user !== actor ||
      x.history[0]?.user !== actor ||
      x.history[0].at !== x.updatedAt ||
      (before &&
        (!same(x.history.slice(1), before.history) ||
          x.createdAt !== before.createdAt)) ||
      (!before && x.history.some((h) => h.user !== actor))
    )
      throw Error("HISTORY");
    if (
      def.fields.some((f) => f.required && !x.values[f.key]?.trim()) ||
      Object.keys(x.values).some(
        (k) => !def.fields.some((f) => f.key === k) && k !== "notaRevision",
      )
    )
      throw Error("FIELDS");
  }
  return items;
}
