import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test, type BrowserContext } from "@playwright/test";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";

const app = "http://127.0.0.1:3117";

function localStack() {
  const file = process.env.AVANS_PILOT_LOCAL_STATUS;
  if (!file) throw new Error("Ejecutá bash scripts/db/test-task-pilot.sh para iniciar el stack local.");
  const status = JSON.parse(readFileSync(file, "utf8")) as Record<string, string>;
  const url = status.API_URL;
  if (!["http://127.0.0.1:54321", "http://localhost:54321"].includes(url) ||
      process.env.NEXT_PUBLIC_SUPABASE_URL !== url || process.env.AVANS_AUTH_REQUIRED !== "true") {
    throw new Error("Esta prueba escribe fixtures únicamente en el stack descartable de Supabase.");
  }
  const publicKey = status.PUBLISHABLE_KEY || status.ANON_KEY;
  const adminKey = status.SECRET_KEY || status.SERVICE_ROLE_KEY;
  if (!publicKey || !adminKey) throw new Error("Faltan las claves locales del stack.");
  return { url, publicKey, adminKey };
}

async function signIn(context: BrowserContext, url: string, key: string, email: string, password: string) {
  const cookies = new Map<string, string>();
  const client = createServerClient(url, key, { cookies: {
    getAll: () => [...cookies].map(([name, value]) => ({ name, value })),
    setAll: (updates) => { for (const { name, value } of updates) cookies.set(name, value); },
  } });
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.user) throw new Error(`GoTrue local no inició la sesión: ${error?.message}`);
  expect(cookies.size, "GoTrue emitió cookies de sesión SSR").toBeGreaterThan(0);
  await context.addCookies([...cookies].map(([name, value]) => ({
    name, value, domain: new URL(app).hostname, path: "/", sameSite: "Lax" as const,
  })));
  return { id: data.user.id, db: client };
}

test("dos personas crean y completan una misma tarea bajo sus permisos reales", async ({ browser }) => {
  const { url, publicKey, adminKey } = localStack();
  // El cliente administrador solo prepara el escenario y verifica la fila final.
  const admin = createClient(url, adminKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: organization } = await admin.from("organizations").select("id").eq("slug", "avans").single().throwOnError();
  const run = randomUUID();
  const name = `Cliente piloto ${run.slice(0, 8)}`;
  const title = `Preparar contenido ${run}`;
  const dueAt = "2027-01-15";
  const password = `Prueba-${randomUUID()}-1a!`;
  const { data: company } = await admin.from("clients")
    .insert({ organization_id: organization.id, name, slug: `piloto-${run}` }).select("id").single().throwOnError();
  const scope = { organization_id: organization.id, client_id: company.id };
  const service = "contenidos";
  await admin.from("client_services").insert({ ...scope, service_id: service, label: "Contenidos" }).throwOnError();
  const contexts = await Promise.all(Array.from({ length: 4 }, () => browser.newContext({ baseURL: app })));
  const [a, b, outsider, anonymous] = contexts;
  try {
    const [first, second, third] = await test.step("Autenticar tres identidades distintas y asignar solo dos al cliente", async () => {
      const sessions = [];
      for (const [index, context] of [a, b, outsider].entries()) {
        const email = `piloto-${index}-${run}@avans.agency`;
        const { error } = await admin.auth.admin.createUser({ email, password, email_confirm: true,
          user_metadata: { full_name: `Persona piloto ${index + 1}` } });
        if (error) throw error;
        const session = await signIn(context, url, publicKey, email, password);
        await admin.from("organization_members").insert({ organization_id: organization.id,
          user_id: session.id, role: "content_manager" }).throwOnError();
        if (index < 2) await admin.from("client_assignments")
          .insert({ ...scope, user_id: session.id, service_id: service, can_edit: true }).throwOnError();
        sessions.push(session);
      }
      expect(new Set(sessions.map(item => item.id)).size).toBe(3);
      return sessions;
    });

    const api = `/api/v2/clients/${company.id}/tasks`;
    const pageA = await a.newPage();
    const pageB = await b.newPage();
    const headers = { Origin: app };
    await test.step("Verificar la sesión, las asignaciones y la lectura inicial de la API", async () => {
      const session = await a.request.get("/api/auth/session", { maxRedirects: 0 });
      expect(session.status(), "GET /api/auth/session").toBe(200);
      expect(await session.json()).toMatchObject({ mode: "required", identity: { interfaceRole: "content" } });
      const { data: roster } = await first.db.from("client_assignments")
        .select("user_id, service_id, profile:profiles(full_name)").eq("client_id", company.id).throwOnError();
      expect(roster).toHaveLength(2);
      const workspace = await a.request.get(api, { maxRedirects: 0 });
      const body = await workspace.json();
      expect(workspace.status(), `GET tareas, resultado: ${body.error ?? "sin error"}`).toBe(200);
      expect(body).toMatchObject({ client: { id: company.id }, tasks: [],
        services: [{ id: service, canEdit: true }], assignees: expect.arrayContaining([expect.objectContaining({ id: second.id })]) });
    });
    const task = await test.step("Crear desde el directorio y reintentar el mismo pedido sin duplicar", async () => {
      const directory = await pageA.goto("/v2/clientes");
      expect(directory?.status(), "HTTP del directorio").toBe(200);
      expect(new URL(pageA.url()).pathname).toBe("/v2/clientes");
      const link = pageA.getByRole("link", { name: `Ver tareas de ${name}`, exact: true });
      await expect(link).toBeVisible();
      await link.click();
      await expect(pageA).toHaveURL(`${app}/v2/clientes/${company.id}/tareas`);
      await expect(pageA.getByRole("heading", { name: `Tareas de ${name}` })).toBeVisible();
      await pageA.getByLabel("Título", { exact: true }).fill(title);
      await pageA.getByLabel("Módulo", { exact: true }).selectOption(service);
      await pageA.getByLabel("Responsable", { exact: true }).selectOption(second.id);
      await pageA.getByLabel("Vencimiento", { exact: true }).fill(dueAt);
      const posted = pageA.waitForResponse(response =>
        response.request().method() === "POST" && new URL(response.url()).pathname.endsWith("/tasks"));
      await pageA.getByRole("button", { name: "Crear tarea", exact: true }).click();
      const response = await posted;
      expect(response.status()).toBe(201);
      const created = (await response.json()).task;
      expect(created).toMatchObject({ title, assigneeId: second.id, serviceId: service, dueAt, status: "pendiente" });
      const replay = await a.request.post(api, { headers, data: response.request().postDataJSON() });
      expect(replay.status()).toBe(200);
      expect((await replay.json()).task.id).toBe(created.id);
      return created as { id: string; revision: number };
    });

    await test.step("Completar desde otro navegador y comprobar la revisión al recargar el primero", async () => {
      await pageB.goto(`/v2/clientes/${company.id}/tareas`);
      const row = pageB.getByRole("listitem").filter({ hasText: title });
      const changed = pageB.waitForResponse(response =>
        response.request().method() === "PATCH" && new URL(response.url()).pathname.endsWith("/tasks"));
      await row.getByRole("button", { name: "Completar", exact: true }).click();
      const response = await changed;
      expect(response.status()).toBe(200);
      const completed = (await response.json()).task;
      expect(completed.id).toBe(task.id);
      expect(completed.revision).toBeGreaterThan(task.revision);
      await pageA.reload();
      await expect(pageA.getByLabel(`Estado de ${title}`, { exact: true })).toHaveValue("completada");
      const staleUpdate = await a.request.patch(api, { headers,
        data: { id: task.id, revision: task.revision, status: "en_progreso" } });
      expect(staleUpdate.status()).toBe(409);
    });

    await test.step("Verificar el aislamiento del usuario sin asignación y de la sesión anónima", async () => {
      for (const [context, allowedErrors] of [[outsider, [403, 404]], [anonymous, [401]]] as const) {
        const read = await context.request.get(api, { maxRedirects: 0 });
        expect([...allowedErrors]).toContain(read.status());
        const write = await context.request.post(api, { headers,
          data: { requestId: randomUUID(), title: "No autorizada", serviceId: service } });
        expect([...allowedErrors]).toContain(write.status());
      }
      // Lectura directa con el JWT personal, además de la autorización de Next.
      const { data: hidden } = await third.db.from("tasks").select("id").eq("id", task.id).throwOnError();
      expect(hidden).toEqual([]);
    });

    await test.step("Un perfil de lectura con una asignación heredada puede ver la tarea y Postgres le impide crear otra", async () => {
      await admin.from("organization_members").update({ role: "viewer" })
        .eq("organization_id", organization.id).eq("user_id", third.id).throwOnError();
      await admin.from("client_assignments").insert({ ...scope,
        user_id: third.id, service_id: service, can_edit: true }).throwOnError();
      const read = await outsider.request.get(api);
      expect(read.status()).toBe(200);
      expect((await read.json()).tasks).toContainEqual(expect.objectContaining({ id: task.id, canEdit: false }));
      const { error } = await third.db.from("tasks").insert({ ...scope, service_id: service,
        title: "Intento de creación de solo lectura", external_key: `pilot-task:${company.id}:${third.id}:${randomUUID()}` });
      expect(error?.code).toBe("42501");
    });

    await test.step("Comprobar una única fila persistida y los dos autores en el historial de Postgres", async () => {
      const { data: rows } = await admin.from("tasks").select("id,title,status,assigned_to")
        .eq("client_id", company.id).throwOnError();
      expect(rows).toEqual([{ id: task.id, title, status: "completada", assigned_to: second.id }]);
      const { data: events } = await first.db.from("task_events").select("event,actor_id")
        .eq("task_id", task.id).order("id").throwOnError();
      expect(events).toEqual([{ event: "created", actor_id: first.id }, { event: "status_changed", actor_id: second.id }]);
    });
  } catch (cause) {
    // Solo URLs sin query y texto visible del escenario ficticio, sin cookies ni respuestas de Auth.
    for (const page of [a, b].flatMap(context => context.pages()).filter(page => !page.isClosed())) {
      const labels = await page.locator("h1, h2, [role=alert], main a").allTextContents().catch(() => []);
      console.error("Pantalla del piloto", new URL(page.url()).pathname, labels.join(" | ").slice(0, 700));
    }
    throw cause;
  } finally {
    await Promise.allSettled(contexts.map(context => context.close()));
  }
});
