import {openCurrentStage} from "./content-validation-helpers";
import { fixture as exampleSuggestions } from "./profile-response";
import { test, expect, type BrowserContext } from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

/* Modo con autenticación obligatoria, sin tocar Supabase real: un stub local de
 * Supabase Auth/REST responde como el servicio y dos servidores Next usan el mismo
 * build con distintas variables (configurado / mal configurado). */

const BASE_PORT = Number(process.env.PLAYWRIGHT_PORT ?? process.env.E2E_PORT ?? 3000);
const REQUIRED_PORT = BASE_PORT + 21;
const MISCONFIGURED_PORT = BASE_PORT + 22;
const REQUIRED = `http://localhost:${REQUIRED_PORT}`;
const MISCONFIGURED = `http://localhost:${MISCONFIGURED_PORT}`;
const VALID_TOKEN = "token-valido-de-prueba";
const USER = { id: "11111111-0000-0000-0000-000000000002", aud: "authenticated", role: "authenticated", email: "ana@avans.agency", app_metadata: { provider: "google" }, user_metadata: {}, created_at: "2026-11-01T00:00:00Z" };

// JWT ficticio aceptado exclusivamente por el servidor de prueba.
const part = (data: unknown) => Buffer.from(JSON.stringify(data)).toString("base64url");
const ACTIVATION = [part({ alg: "HS256" }), part({ sub: USER.id, exp: Math.floor(Date.now() / 1000) + 3600 }), part("local")].join(".");
const ACTIVATED = { ...USER, email_confirmed_at: "2026-11-02T00:00:00Z" };
const link = (type: string) => REQUIRED + "/auth/activar#" + new URLSearchParams({ type, access_token: ACTIVATION, refresh_token: "mock-refresh" });
let savedPassword = "";
let codeUsed = false;

const account = {id:"cuenta-a",name:"Taller Nube",slug:"taller-nube",organization_id:"org-a"};
const another = {...account,id:"cuenta-b",slug:"epsa",name:"Cliente sin ejemplos"};
const campaigns=[
  {id:"104b1231-e012-4bcd-b4ef-dcdd76d6743c",organization_id:another.organization_id,client_id:another.id,name:"Campaña de verano"},
  {id:"204b1231-e012-4bcd-b4ef-dcdd76d6743c",organization_id:another.organization_id,client_id:another.id,name:"Semana de diseño"},
  {id:"304b1231-e012-4bcd-b4ef-dcdd76d6743c",organization_id:"org-b",client_id:another.id,name:"Cuenta ajena"},
];
const tables: Record<string,Record<string,unknown>[]>={content_workspaces:[],client_discoveries:[],knowledge_sources:[]};
const reader="solo-lectura-local";
const trialAdmin="administracion-local";
const productionEditor="b6564f25-21c4-4ccb-94ba-8f3d7039e211";
const productionAdmin="87058414-3ce2-4282-bdc1-7aa654648bb1";
const staff:Record<string,string>={teamAdmin:"admin",teamEditor:"content_manager",cmTest:"content_manager",pmTest:"project_manager",designTest:"designer",clientTest:"cliente"};
function approvedDecember(){
  const current=tables.content_workspaces.find(r=>r.client_id===account.id);
  const entry=current||{client_id:account.id,organization_id:account.organization_id,revision:1,document:{}};
  const doc=entry.document as Record<string,unknown>;
  const at="2026-11-30T13:00:00.000Z";
  doc["module:contenidos:calendarios"]??=[{id:"MES-2026-12",client:account.slug,collection:"calendarios",module:"contenidos",user:"Ana Pérez",source:"manual",createdAt:at,updatedAt:at,
    values:{estado:"Aprobado",mes:"2026-12",temas:"Producción textil",vence:"2026-12-01",accion:"approve"},history:[{at,user:"Ana Pérez",text:"Aprobado"}]}];
  if(!current)tables.content_workspaces.push(entry);
}

let stub: Server;
let stubUrl = "";
const servers: ChildProcess[] = [];
const stubCalls: string[] = [];

function startNext(port: number, env: Record<string, string>) {
  const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(port)], {
    cwd: process.cwd(),
    env: { ...process.env, ...env, NODE_ENV: "production" },
    stdio: "ignore",
  });
  servers.push(child);
}

async function waitFor(url: string) {
  for (let attempt = 0; attempt < 120; attempt++) {
    try {
      const response = await fetch(url, { redirect: "manual" });
      if (response.status < 500 || response.status === 503) return;
    } catch {
      /* todavía no levantó */
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`No levantó ${url}`);
}

function sessionCookie(accessToken: string) {
  const session = { access_token: accessToken, token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: "refresh-de-prueba", user: USER };
  return { name: "sb-127-auth-token", value: `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`, url: REQUIRED };
}

async function signIn(context: BrowserContext, token = VALID_TOKEN) {
  await context.addCookies([sessionCookie(token)]);
}

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  const voices=new Map<string,Buffer>();
  const signed=new Set<string>(), originals=new Map<string,Buffer>();
  stub = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://stub");
    const bearer = request.headers.authorization?.replace(/^Bearer\s+/i, "");
    stubCalls.push(`${request.method} ${url.pathname}`);
    const json = (status: number, body: unknown) => {
      response.writeHead(status, { "Content-Type": "application/json" });
      response.end(JSON.stringify(body));
    };
    const storage="/storage/v1/object/", resource=url.pathname.slice(storage.length);
    if(url.pathname.startsWith(storage)&&resource.startsWith("upload/sign/avans-client-files/")){
      if(request.method==="POST"&&bearer==="private-stub"){
        signed.add(resource);
        return json(200,{url:"/object/"+resource+"?token=local"});
      }
      response.setHeader("Access-Control-Allow-Origin",REQUIRED);
      response.setHeader("Access-Control-Allow-Methods","PUT, OPTIONS");
      response.setHeader("Access-Control-Allow-Headers","*");
      if(request.method==="OPTIONS")return json(200,{});
      if(request.method!=="PUT"||url.searchParams.get("token")!=="local"||!signed.delete(resource))return json(403,{});
      const chunks:Buffer[]=[];
      for await (const chunk of request)chunks.push(Buffer.from(chunk));
      const form=await new Response(Buffer.concat(chunks),{headers:{"Content-Type":request.headers["content-type"]!}}).formData();
      const file=form.get("");
      if(!file||typeof file==="string")return json(400,{});
      originals.set(resource.slice("upload/sign/".length),Buffer.from(await file.arrayBuffer()));
      return json(200,{});
    }
    if(url.pathname===storage+"sign/avans-client-files"&&request.method==="POST"&&bearer==="private-stub"){
      let raw="";
      for await(const chunk of request)raw+=chunk;
      const {paths}=JSON.parse(raw) as {paths:string[]};
      return json(200,paths.map(path=>({path,signedURL:"/object/sign/avans-client-files/"+path+"?token=local"})));
    }
    if(url.pathname.startsWith(storage)&&resource.includes("/originals/")&&request.method==="GET"){
      const key=resource.replace(/^(authenticated|sign)\//,"");
      if(!(bearer==="private-stub"||url.searchParams.get("token")==="local")||!originals.has(key))return json(404,{});
      response.writeHead(200,{"Content-Type":"image/png"});
      return response.end(originals.get(key));
    }
    if(url.pathname.startsWith("/storage/v1/object/")&&bearer==="private-stub"){
      const file=url.pathname.replace("/authenticated/","/");
      if(request.method==="POST"){
        const chunks=[];
        for await(const chunk of request)chunks.push(Buffer.from(chunk));
        voices.set(file,Buffer.concat(chunks));
        return json(200,{Key:file});
      }
      if(request.method==="GET"&&voices.has(file)){
        response.writeHead(200,{"Content-Type":"audio/wav"});return response.end(voices.get(file));
      }
      return json(404,{});
    }
    if (url.pathname === "/auth/v1/verify" && request.method === "POST") {
      let body = "";
      for await (const chunk of request) body += chunk;
      const input = JSON.parse(body);
      if (input.type !== "recovery" || input.email !== USER.email || input.token !== "00987654" || codeUsed) {
        return json(403, { error_code: "otp_expired", msg: "invalid or expired" });
      }
      codeUsed = true;
      return json(200, { access_token: ACTIVATION, refresh_token: "mock-code", token_type: "bearer", expires_in: 3600, user: ACTIVATED });
    }
    if (url.pathname === "/auth/v1/user" && bearer === ACTIVATION) {
      if (request.method === "PUT") {
        let body = "";
        for await (const chunk of request) body += chunk;
        savedPassword = JSON.parse(body).password;
      }
      return json(200, ACTIVATED);
    }
    if (url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "password") {
      let body = "";
      for await (const chunk of request) body += chunk;
      const input = JSON.parse(body);
      if (savedPassword && input.password === savedPassword && input.email === USER.email) {
        return json(200, { access_token: VALID_TOKEN, refresh_token: "login-mock", token_type: "bearer", expires_in: 3600, user: ACTIVATED });
      }
    }
    if (url.pathname === "/auth/v1/user") return bearer === VALID_TOKEN || bearer===trialAdmin || bearer===reader || !!staff[bearer||""] ? json(200, bearer==="teamAdmin"?{...USER,id:productionAdmin}:bearer==="teamEditor"?{...USER,id:productionEditor}:USER) : json(401, { code: 401, error_code: "bad_jwt", msg: "invalid JWT" });
    if (url.pathname === "/auth/v1/token") return json(400, { code: 400, error_code: "refresh_token_not_found", msg: "Invalid Refresh Token" });
    if (url.pathname === "/auth/v1/logout") { response.writeHead(204); return response.end(); }
    const authorized = bearer === VALID_TOKEN || bearer===trialAdmin || bearer===reader || !!staff[bearer||""];
    if(url.pathname==="/rest/v1/client_files")return json(200,[]);
    if(url.pathname==="/rest/v1/clients")return json(200,authorized?[account,another]:[]);
    if(url.pathname==="/rest/v1/projects"){
      const q=url.searchParams;
      if(!authorized||request.method!=="GET"||q.get("archived_at")!=="is.null"||q.get("status")!=="eq.activo"||
        q.get("or")!=="(service_id.is.null,service_id.eq.contenidos)")return json(403,{});
      const ids=q.get("client_id")?.slice(4,-1).split(",")??[];
      return json(200,campaigns.filter(row=>ids.includes(row.client_id)&&(!q.has("id")||q.get("id")==="eq."+row.id)));
    }
    const table=url.pathname.slice("/rest/v1/".length);
    if(table==="agent_runs" && request.method==="GET" && (bearer===trialAdmin||bearer==="private-stub")){
      return json(200,[{created_at:"2026-12-21T12:00:00Z",status:"succeeded",output:{suggestions:exampleSuggestions}}]);
    }
    if(Object.hasOwn(tables,table)){
      const records=tables[table];
      const match=(row:Record<string,unknown>)=>["organization_id","client_id","revision","id"].every(key=>{
        const criterion=url.searchParams.get(key);
        return !criterion||criterion==="eq."+row[key]||(criterion.startsWith("in.(")&&criterion.slice(4,-1).split(",").includes(String(row[key])));
      });
      if(request.method==="GET"&&table==="client_discoveries"&&url.searchParams.get("select")?.includes("active:payload")&&bearer==="private-stub")return json(200,records.filter(match).map(row=>({organization_id:row.organization_id,client_id:row.client_id,active:(row.payload as {workspaceV1:{"service-modules"?:{modules:{contenidos:{active:boolean}}}}}).workspaceV1?.["service-modules"]?.modules.contenidos.active})));
      if(request.method==="GET"&&table==="client_discoveries"&&url.searchParams.get("select")?.includes("strategy:payload")&&bearer==="private-stub"){
        expect(url.searchParams.get("client_id")).toBe("eq."+account.id);
        expect(url.searchParams.get("organization_id")).toBe("eq."+account.organization_id);
        return json(200,[{clientSlug:account.slug,strategy:[{section:"voice",status:"Validado",values:{sound:"Frase editorial",internal:"nota privada"}}],contents:[{id:"draft",section:"contentRules",status:"Borrador",values:{rule:"no compartir"}}]}]);
      }
      if(request.method==="GET"&&authorized)return json(200,records.filter(match).map(row=>{
        if(table==="client_discoveries"&&url.searchParams.get("select")?.includes("private_tasks:")){
          const data=(row.payload as {workspaceV1:{"service-modules"?:{modules:unknown},"service-tasks"?:unknown}}).workspaceV1;
          return {organization_id:row.organization_id,client_id:row.client_id,settings:data?.["service-modules"]?.modules,private_tasks:data?.["service-tasks"]};
        }
        if(!url.searchParams.get("select")?.includes("tasks:"))return row;
        return {...row,team:(row.document as Record<string,unknown>)["production-team:v1"],production:(row.document as Record<string,unknown>)["production-index:v1"],tasks:(row.document as {workflow?:{tasks:unknown[]}}).workflow?.tasks??[]}
      }));
      if(bearer!=="private-stub")return json(403,{});
      let content="";
      for await (const part of request) content+=part;
      const patch=JSON.parse(content);
      if(request.method==="POST"){
        const list=Array.isArray(patch)?patch:[patch];
        records.push(...list);
        return json(201,list);
      }
      const rows=records.filter(match);
      for(const row of rows)Object.assign(row,patch);
      return json(200,rows);
    }
    if(bearer==="teamAdmin"){
      const select=url.searchParams.get("select");
      if(table==="client_assignments"&&select==="user_id"){
        const q=url.searchParams;
        if(q.get("organization_id")!=="eq.org-a"||q.get("client_id")!=="eq.cuenta-a"||
           q.get("can_edit")!=="eq.true"||q.get("active")!=="eq.true"||!q.get("or")?.includes("service_id.eq.contenidos"))return json(403,{});
        return json(200,[{user_id:productionEditor}]);
      }
      if(table==="organization_members"&&select==="user_id,role"&&url.searchParams.get("organization_id")==="eq.org-a")
        return json(200,[{user_id:productionEditor,role:"content_manager"}]);
      if(table==="profiles"&&select==="id,full_name")return json(200,[{id:productionEditor,full_name:"Clara"}]);
    }
    if (url.pathname === "/rest/v1/organization_members") return json(200, authorized ? [{ organization_id: "org-a", organization:{slug:"avans"},role: staff[bearer||""]||(bearer===reader?"content_manager":bearer===trialAdmin?"admin":"socio") }] : []);
    if (url.pathname === "/rest/v1/client_assignments") return json(200, (bearer===reader||staff[bearer||""])?[{organization_id:"org-a",client_id:account.id,service_id:"contenidos",active:true,can_manage:false,can_edit:bearer!==reader}]:[]);
    if (url.pathname === "/rest/v1/profiles") {
      const single = String(request.headers.accept ?? "").includes("vnd.pgrst.object");
      return authorized ? json(200, single ? { full_name: "Ana Pérez" } : [{ full_name: "Ana Pérez" }]) : json(single ? 406 : 200, single ? { code: "PGRST116" } : []);
    }
    json(404, { error: "stub: ruta no simulada" });
  });
  await new Promise<void>((resolve) => stub.listen(0, "127.0.0.1", resolve));
  stubUrl = `http://127.0.0.1:${(stub.address() as AddressInfo).port}`;
  startNext(REQUIRED_PORT, { AVANS_AUTH_REQUIRED: "true", SUPABASE_SERVICE_ROLE_KEY:"private-stub", AI_ASSISTANT_ENABLED:"false", NEXT_PUBLIC_SUPABASE_URL: stubUrl, NEXT_PUBLIC_SUPABASE_ANON_KEY: "clave-publica-de-prueba" });
  startNext(MISCONFIGURED_PORT, { AVANS_AUTH_REQUIRED: "true", NEXT_PUBLIC_SUPABASE_URL: "", NEXT_PUBLIC_SUPABASE_ANON_KEY: "", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "" });
  await Promise.all([waitFor(`${REQUIRED}/ingresar`), waitFor(`${MISCONFIGURED}/ingresar`)]);
});

test.afterAll(async () => {
  servers.forEach((child) => child.kill("SIGTERM"));
  await new Promise<void>((resolve) => stub.close(() => resolve()));
});

test("without a session every page and API is closed, keeping the requested destination", async ({ page, request }) => {
  await page.goto(`${REQUIRED}/v2/clientes/aca?view=plan`);
  await expect(page).toHaveURL(`${REQUIRED}/ingresar?volver=%2Fv2%2Fclientes%2Faca%3Fview%3Dplan`);
  await expect(page.getByRole("heading", { name: "Ingresar" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Ingresar con Google (@avans.agency)" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Soy cliente o proveedor invitado" })).toBeVisible();
  for (const path of ["/", "/v2", "/v2/configuracion"]) {
    const response = await request.get(`${REQUIRED}${path}`, { maxRedirects: 0 });
    expect(response.status(), path).toBe(307);
    expect(response.headers().location, path).toContain("/ingresar?volver=");
  }
  for (const path of ["/api/assistant/status", "/api/auth/session", "/api/presentations/status", "/api/integrations/google/status"]) {
    const response = await request.get(`${REQUIRED}${path}`);
    expect(response.status(), path).toBe(401);
  }
  const health = await request.get(`${REQUIRED}/api/health/persistence`);
  expect((await health.json()).authMode).toBe("required");
});

test("an expired or forged session is rejected with a clear message", async ({ page, context }) => {
  await signIn(context, "token-vencido-o-falso");
  await page.goto(`${REQUIRED}/v2/mis-tareas`);
  await expect(page).toHaveURL(/\/ingresar\?volver=%2Fv2%2Fmis-tareas&motivo=sesion-expirada/);
  await expect(page.getByRole("main").getByRole("status")).toHaveText("Tu sesión venció. Volvé a ingresar para continuar.");
});

test("a valid session shows the real identity; the role cannot be simulated from localStorage", async ({ page, context, request }) => {
  await signIn(context);
  // Intento de manipular el rol guardado en el navegador antes de cargar la app.
  await page.addInitScript(() => {
    localStorage.setItem("avans-os:preview:v1:workspace", JSON.stringify({ version: 1, value: { role: "client" }, savedAt: new Date().toISOString() }));
  });
  await page.goto(`${REQUIRED}/v2`);
  const profile = page.getByRole("button", { name: "Perfil: Ana Pérez, Socio" });
  await expect(profile).toBeVisible();
  await profile.click();
  await expect(page.getByRole("dialog", { name: "Perfil y sesión" })).toContainText("ana@avans.agency");
  await expect(page.getByRole("group", { name: "Rol simulado" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cerrar sesión" })).toBeVisible();
  // La vista corresponde al rol real (Socio → dirección), no al «client» guardado.
  await expect(page.getByText("Espacio del cliente")).toHaveCount(0);

  await page.goto(`${REQUIRED}/v2/configuracion`);
  await expect(page.getByText("Tu acceso")).toBeVisible();
  await expect(page.getByText("ana@avans.agency · Socio")).toBeVisible();

  const session = await page.request.get(`${REQUIRED}/api/auth/session`);
  expect(session.status()).toBe(200);
  const body = await session.json();
  expect(body).toMatchObject({ mode: "required", identity: { email: "ana@avans.agency", roleLabel: "Socio", interfaceRole: "admin" } });
  expect(JSON.stringify(body)).not.toContain(VALID_TOKEN);

  // Cerrar sesión: revoca en Auth, borra cookies y vuelve a cerrar el acceso.
  await page.getByRole("button", { name: /^Perfil:/ }).click();
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page).toHaveURL(`${REQUIRED}/ingresar?motivo=salida`);
  await expect(page.getByRole("main").getByRole("status")).toHaveText("Cerraste la sesión.");
  expect(stubCalls).toContain("POST /auth/v1/logout");
  expect((await context.cookies(REQUIRED)).some((cookie) => cookie.name.startsWith("sb-127-auth-token"))).toBe(false);
  const after = await request.get(`${REQUIRED}/v2`, { maxRedirects: 0 });
  expect(after.status()).toBe(307);
});

test("login and logout only accept same-origin posts; provider errors map to safe messages", async ({ request }) => {
  const crossSite = await request.post(`${REQUIRED}/auth/login`, { form: { volver: "/v2" }, headers: { origin: "https://evil.example" }, maxRedirects: 0 });
  expect(crossSite.status()).toBe(303);
  expect(crossSite.headers().location).toContain("/ingresar?error=callback");
  const blocked = await request.get(`${REQUIRED}/auth/callback?error=server_error&error_description=Database+error+saving+new+user`, { maxRedirects: 0 });
  expect(blocked.headers().location).toContain("/ingresar?error=dominio");
  const noCode = await request.get(`${REQUIRED}/auth/callback`, { maxRedirects: 0 });
  expect(noCode.headers().location).toContain("/ingresar?error=callback");
  const page = await request.get(`${REQUIRED}/ingresar?error=dominio&volver=https%3A%2F%2Fevil.example`);
  const html = await page.text();
  expect(html).toContain("Solo pueden ingresar cuentas @avans.agency o personas invitadas por el equipo.");
  // El destino externo se descarta: los formularios vuelven a /v2.
  expect(html.match(/name="volver" value="([^"]*)"/g)).toEqual(Array(3).fill('name="volver" value="/v2"'));
});

test("if authentication is required but not configured, access fails closed", async ({ page, request }) => {
  await page.goto(`${MISCONFIGURED}/v2`);
  await expect(page).toHaveURL(`${MISCONFIGURED}/ingresar?error=no-configurado`);
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("La autenticación no está configurada en este entorno.");
  await expect(page.getByRole("button", { name: /Ingresar con Google/ })).toHaveCount(0);
  const api = await request.get(`${MISCONFIGURED}/api/assistant/status`);
  expect(api.status()).toBe(503);
  const health = await request.get(`${MISCONFIGURED}/api/health/persistence`);
  expect((await health.json()).authMode).toBe("misconfigured");
});

test("activation survives refresh, stays outside the app, saves only for its owner and allows login", async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(link("recovery"));
  const password = page.getByLabel("Nueva contraseña");
  await expect(password).toBeVisible();
  await expect(page).toHaveURL(REQUIRED + "/auth/activar");
  expect((await context.cookies()).find(c => c.name === "avans-activacion")).toMatchObject({
    httpOnly: true, sameSite: "Strict", path: "/auth/activar/sesion",
  });
  expect((await context.cookies(REQUIRED + "/v2")).length).toBe(0);
  expect((await page.request.get(REQUIRED + "/v2", { maxRedirects: 0 })).status()).toBe(307);
  await page.reload();
  await expect(password).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const endpoint = REQUIRED + "/auth/activar/sesion";
  const wrong = { action: "save", id: "otra-persona", password: "clave-simulada-de-prueba" };
  expect((await page.request.post(endpoint, { data: wrong, headers: { origin: REQUIRED } })).status()).toBe(409);
  expect((await page.request.post(endpoint, { data: wrong, headers: { origin: "https://otro.example" } })).status()).toBe(403);
  expect((await page.request.post(endpoint, { data: { ...wrong, id: USER.id, password: "corta" }, headers: { origin: REQUIRED } })).status()).toBe(400);
  await password.fill(wrong.password);
  await page.getByLabel("Repetir contraseña").fill(wrong.password + "X");
  await page.getByRole("button", { name: "Guardar contraseña" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("misma contraseña");
  expect(savedPassword).toBe("");
  await page.getByLabel("Repetir contraseña").fill(wrong.password);
  await page.getByRole("button", { name: "Guardar contraseña" }).click();
  await expect(page.getByRole("status")).toContainText("Tu contraseña se guardó");
  expect(savedPassword).toBe(wrong.password);
  expect((await context.cookies()).some(c => c.name.startsWith("avans-activacion"))).toBe(false);
  await page.getByRole("link", { name: "Ir al ingreso" }).click();
  await page.getByLabel("Correo electrónico").fill(USER.email);
  await page.getByLabel("Contraseña", { exact: true }).fill(wrong.password);
  await page.getByRole("button", { name: "Ingresar", exact: true }).click();
  await expect(page).toHaveURL(REQUIRED + "/v2");
  expect((await page.request.get(REQUIRED + "/api/auth/session")).status()).toBe(200);
});

test("invitation and signup links require a valid verified session and invalid links never reuse it", async ({ page }) => {
  for (const type of ["invite", "signup"]) {
    await page.goto("about:blank");
    await page.goto(link(type));
    await expect(page.getByLabel("Nueva contraseña")).toBeVisible();
    await expect(page.getByText(USER.email)).toBeVisible();
  }
  await page.goto(REQUIRED + "/auth/activar?error=access_denied&error_code=otp_expired");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("venció");
  await expect(page.getByLabel("Nueva contraseña")).toHaveCount(0);
  await page.goto(REQUIRED + "/auth/activar?from=test#type=recovery&access_token=falso");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("incompleto");
  await expect(page.getByLabel("Nueva contraseña")).toHaveCount(0);
});

test("a missing link and the login page both offer recovery without exposing account existence", async ({ page }) => {
  await page.goto(REQUIRED + "/auth/activar");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("último correo");
  await page.getByRole("link", { name: "Pedir otro enlace" }).click();
  await expect(page.getByRole("button", { name: "Enviar correo" })).toBeVisible();
  await page.getByRole("link", { name: "Volver al ingreso" }).click();
  await page.getByRole("link", { name: "Crear o recuperar mi contraseña" }).click();
  const sent: string[] = [];
  await page.route("**/auth/v1/recover*", async route => {
    const req = route.request();
    if (req.method() === "POST") sent.push(req.postDataJSON().email);
    await route.fulfill({ status: 200, headers: { "access-control-allow-origin": REQUIRED, "access-control-allow-headers": "*" }, json: {} });
  });
  await page.getByLabel("Correo electrónico").fill("Persona@example.test");
  await page.getByRole("button", { name: "Enviar correo" }).click();
  await expect(page.getByRole("status")).toContainText("Si tu cuenta está registrada");
  expect(sent).toEqual(["persona@example.test"]);
});

test("temporary recovery code is verified only on submit, scoped to activation, single use and absent from URLs", async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(REQUIRED + "/ingresar");
  await page.getByRole("link", { name: "Usar contraseña temporal" }).click();
  await expect(page.getByRole("button", { name: "Verificar código" })).toBeVisible();
  expect(stubCalls).not.toContain("POST /auth/v1/verify");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const token = page.getByLabel("Código de un solo uso");
  const submit = page.getByRole("button", { name: "Verificar código" });
  await page.getByLabel("Correo electrónico").fill(USER.email);
  await token.fill("00000000");
  await submit.click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Revisá el correo");
  expect((await context.cookies()).some(c => c.name.startsWith("avans-activacion"))).toBe(false);
  await token.fill("0098 7654");
  await submit.click();
  await expect(page.getByLabel("Nueva contraseña")).toBeVisible();
  await expect(page).toHaveURL(REQUIRED + "/auth/activar");
  expect((await page.request.get(REQUIRED + "/v2", { maxRedirects: 0 })).status()).toBe(307);
  expect((await context.cookies()).find(c => c.name === "avans-activacion")?.httpOnly).toBe(true);
  await page.getByLabel("Nueva contraseña").fill("nueva-de-prueba-2026");
  await page.getByLabel("Repetir contraseña").fill("nueva-de-prueba-2026");
  await page.getByRole("button", { name: "Guardar contraseña" }).click();
  await expect(page.getByRole("status")).toContainText("Tu contraseña se guardó");
  expect(savedPassword).toBe("nueva-de-prueba-2026");
  const replay = await page.request.post(REQUIRED + "/auth/activar/sesion", { headers: { origin: REQUIRED }, data: { action: "code", token: "00987654", email: USER.email } });
  expect(replay.status()).toBe(401);
  expect((await context.cookies()).some(c => c.name.startsWith("avans-activacion"))).toBe(false);
});

test("shared clients · márgenes, estrategia en columnas y resumen del plan en el panel de Contenidos",async({page,context},info)=>{
  await signIn(context);
  const root=REQUIRED+"/v2/clientes/"+account.slug;
  const dimensions=async (width:number)=>{
    await page.setViewportSize({width,height:960});
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  };
  await page.goto(root);
  const link=page.getByRole("link",{name:"Ver lineamientos",exact:true});
  await expect(link).toBeVisible();
  for(const width of [1440,390]){
    await dimensions(width);
    await page.screenshot({path:info.outputPath("inicio-"+width+".png"),fullPage:true});
    for (const node of [link,page.getByText("Todavía no hay piezas cargadas.",{exact:true}),page.getByText(/Completá el cuestionario o importá material/),page.getByRole("link",{name:"Discovery del negocio",exact:true})]){
      const inset=await node.evaluate(el=>{
        const box=el.closest("section")!.getBoundingClientRect();
        // Un párrafo con padding ocupa toda la tarjeta. Medimos su texto visible,
        // y en un enlace medimos el área que se puede pulsar.
        const range=document.createRange();
        range.selectNodeContents(el);
        const pos=el.tagName==="P"?range.getBoundingClientRect():el.getBoundingClientRect();
        return Math.min(pos.x-box.x,box.right-pos.right,box.bottom-pos.bottom);
      });
      expect(inset,width+" px · "+await node.innerText()).toBeGreaterThanOrEqual(12);
    }
  }
  await link.click();
  await expect(page.getByRole("link",{name:"Editar en el plan de marketing"})).toBeVisible();
  await expect(page.getByRole("region",{name:"Resumen editorial"})).toBeVisible();
  await expect(page.locator("#editorial-overview").getByRole("textbox")).toHaveCount(0);
  await page.getByRole("link",{name:"Editar en el plan de marketing"}).click();
  await expect(page).toHaveURL(/view=plan.*tab=estrategia#plan-contenidos/);
  const strategy=page.locator("#plan-lineamientos-generales");
  const progress=strategy.getByRole("group",{name:"Avance de la estrategia"});
  await expect(progress).toContainText("0 de 6 áreas validadas");
  await expect(progress.getByRole("link")).toHaveCount(6);
  const contentTitle=page.locator("#plan-contenidos-title");
  await expect.poll(()=>contentTitle.evaluate(el=>{
    const rect=el.getBoundingClientRect();
    return rect.top>=120 && rect.bottom<window.innerHeight-72;
  })).toBe(true);
  await expect(page.getByText("Sincronizado",{exact:false}).first()).not.toBeInViewport();
  await page.screenshot({path:info.outputPath("salto-plan-390.png")});
  await expect(strategy.getByText("Sin decisiones cargadas.")).toHaveCount(0);
  for(const width of [1440,900,390]){
    await dimensions(width);
    const cols=await strategy.locator("section[data-topic]").evaluateAll(elements=>new Set(elements.map(el=>Math.round(el.getBoundingClientRect().left))).size);
    if(width===1440)expect(cols).toBe(3);
    if(width===900)expect(cols).toBe(2);
    if(width===390)expect(cols).toBe(1);
    await strategy.screenshot({path:info.outputPath("estrategia-"+width+".png")});
    await page.locator("#plan-contenidos").screenshot({path:info.outputPath("pautas-"+width+".png")});
  }
  await page.getByRole("navigation",{name:"Secciones de lineamientos"}).getByRole("button",{name:"Resumen",exact:true}).click();
  await expect(page.getByRole("region",{name:"Resumen editorial"})).toBeVisible();
});

test("shared clients · Inicio, Gestión, fuentes, tareas y contenido conservan la cuenta al recargar",async({page,context})=>{
  await signIn(context);
  const root=REQUIRED+"/v2/clientes/"+account.slug;
  const saved=()=>expect(page.getByText("Sincronizado",{exact:false}).first()).toBeVisible();
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("response",r=>{if(r.status()>=400&&r.url().includes("/api/content-workspace"))errors.push(r.status()+" "+r.url())});
  await page.goto(REQUIRED+"/v2");
  await expect(page.getByRole("heading",{name:"Buen día, Ana"})).toBeVisible();
  await expect(page.getByRole("heading",{name:"Requiere atención"})).toBeVisible();
  await page.getByRole("link",{name:"Ver clientes",exact:true}).click();
  await page.getByRole("link",{name:/Taller Nube/}).click();
  await expect(page).toHaveURL(root);
  const nav=page.getByRole("navigation",{name:"Navegación de Taller Nube"});
  await expect(nav.getByText("Inicio")).toBeVisible();
  await nav.getByText("Gestión y estrategia").click();
  await page.getByRole("link",{name:"Ficha del cliente",exact:true}).click();
  const q=page.getByLabel("¿Cómo describirías la empresa en una o dos frases?",{exact:true});
  await page.getByText("Responder a mano",{exact:true}).click();
  await q.fill("Fabricamos telares para pequeñas empresas");
  await page.getByRole("button",{name:"Guardar respuestas",exact:true}).click();
  await saved();
  await page.reload();
  await page.getByText("Revisar respuestas",{exact:true}).click();
  await page.getByRole("combobox",{name:"Ir a una pregunta"}).selectOption("companyProfile.definition");
  await expect(q).toHaveValue("Fabricamos telares para pequeñas empresas");
  await page.getByRole("button",{name:"Cerrar",exact:true}).last().click();
  await page.getByRole("button",{name:"Enviar respuestas a revisión",exact:true}).click();
  await saved();
  await page.getByRole("button",{name:"Aprobar propuesta",exact:true}).click();
  await saved();
  await page.getByText("Revisar respuestas",{exact:true}).click();
  const guide=page.getByRole("dialog",{name:"Editar cuestionario"});
  await expect(guide.getByRole("textbox")).toHaveCount(1);
  await expect(guide.getByRole("option")).toHaveCount(37);
  await guide.getByRole("button",{name:/Sin respuesta/}).click();
  await expect(guide.getByRole("option")).toHaveCount(36);
  await page.keyboard.press("Escape");
  await page.getByText("Pegar texto de un documento o reunión",{exact:true}).click();
  await page.getByLabel("Título de la fuente",{exact:true}).fill("Manual QA");
  await page.getByLabel("Texto disponible",{exact:true}).fill("Terminología específica de los telares.");
  await page.getByRole("button",{name:"Registrar fuente",exact:true}).click();
  await expect(page.getByText("Fuentes disponibles · 2")).toBeVisible();
  await saved();
  await page.reload();
  await expect(page.getByText("Fuentes disponibles · 2")).toBeVisible();
  await expect(page.getByText(/Claude está desactivado para esta cuenta/)).toBeVisible();
  await expect(page.getByRole("button",{name:"Generar ficha con Claude"})).toHaveCount(0);
  await page.getByLabel("Subir documentos",{exact:true}).setInputFiles({name:"Marca.txt",mimeType:"text/plain",buffer:Buffer.from("Telares artesanales de la línea Horizonte.")});
  await expect(page.getByText("Fuentes disponibles · 3")).toBeVisible();
  await saved();
  await page.reload();
  await page.getByText("Fuentes disponibles · 3").click();
  await page.getByRole("dialog",{name:"Fuentes de la ficha"}).getByText("Marca.txt",{exact:true}).click();
  await expect(page.getByText("Telares artesanales de la línea Horizonte.",{exact:true})).toBeVisible();
  await page.keyboard.press("Escape");
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBeTruthy();
  await page.setViewportSize({width:1280,height:800});
  await page.getByRole("tab",{name:"Glosario"}).click();
  await page.getByRole("button",{name:"Editar glosario"}).click();
  await page.getByLabel("Tono de marca",{exact:true}).fill("Simple y claro");
  await page.getByRole("button",{name:"Guardar glosario"}).click();
  await saved();
  await page.reload();
  await expect(page.getByText("Simple y claro",{exact:true})).toBeVisible();
  await page.getByRole("tab",{name:"Productos y servicios"}).click();
  await expect(page.getByRole("tabpanel")).toContainText("Productos");
  await page.getByRole("tab",{name:"Discovery del negocio"}).click();
  await expect(page.getByRole("heading",{name:"Discovery del negocio"}).first()).toBeVisible();
  await expect(page.getByText("Fabricamos telares para pequeñas empresas",{exact:true}).first()).toBeVisible();
  for(const label of ["Plan de marketing","Benchmark","Archivos y documentos","Reportes"]){
    await page.getByRole("navigation",{name:"Gestión y estrategia de Taller Nube"}).getByRole("link",{name:label,exact:true}).click();
    await expect(page.getByRole("heading",{name:label==="Archivos y documentos"?"Archivos de la cuenta":label=== "Reportes"?/Reportes/:new RegExp(label,"i")}).first()).toBeVisible();
  }
  await nav.getByText("Tareas").click();
  await page.getByRole("button",{name:"Nueva tarea"}).click();
  await page.getByLabel("Título",{exact:true}).fill("Revisar paleta");
  await page.getByRole("button",{name:"Guardar tarea"}).click();
  await expect(page.getByText("Revisar paleta",{exact:true})).toBeVisible();
  await saved();
  await page.reload();
  await expect(page.getByText("Revisar paleta",{exact:true})).toBeVisible();
  await page.getByLabel("Estado de Revisar paleta").selectOption("En curso");
  await saved();
  await page.reload();
  await expect(page.getByLabel("Estado de Revisar paleta")).toHaveValue("En curso");
  await nav.getByText("Contenidos").click();
  await expect(page.getByRole("heading",{name:"Contenidos",exact:true}).first()).toBeVisible();
  await nav.getByText("Inicio").click();
  await expect(page.getByText("Revisar paleta",{exact:true})).toBeVisible();
  await page.goto(REQUIRED+"/v2");
  await expect(page.getByText("Revisar paleta",{exact:true})).toBeVisible();
  await page.goto(REQUIRED+"/v2/clientes/epsa?view=ficha&ficha=cuestionario");
  await page.getByText("Responder a mano",{exact:true}).click();
  await expect(q).toHaveValue("");
  await expect(page.locator("body")).not.toContainText("Revisar paleta");
  await page.setViewportSize({width:390,height:844});
  await page.goto(root);
  await saved();
  await expect(page.getByRole("heading",{name:"Taller Nube"})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBeTruthy();
  const firstTask = page.getByText("Revisar paleta",{exact:true}).locator("..");
  await expect(firstTask).toBeVisible();
  expect((await firstTask.boundingBox())?.width).toBeGreaterThan(160);
  expect(errors).toEqual([]);
});
test("shared clients · asignación de solo lectura no recibe la ficha ni accede a otro cliente",async({page,context})=>{
  await signIn(context,reader);
  const api=REQUIRED+"/api/content-workspace/";
  const doc=await page.request.get(api+account.slug);
  expect(doc.status()).toBe(200);
  expect(await doc.json()).toMatchObject({profile:null,manage:false,editable:false,editorial:{values:{tone:"Frase editorial"}}});
  expect(await doc.text()).not.toMatch(/nota privada|no compartir/);
  await page.goto(REQUIRED+"/v2/clientes/"+account.slug+"/contenido?area=lineamientos&tab=verbal");
  await expect(page.getByText("Frase editorial",{exact:true})).toBeVisible();
  await expect(page.getByRole("link",{name:"Editar en el plan de marketing"})).toHaveCount(0);
  expect((await page.request.get(api+another.slug)).status()).toBe(403);
  for(const scope of ["profile","content"])expect((await page.request.put(api+account.slug,{headers:{origin:REQUIRED},data:{scope,changes:{},revision:0}})).status()).toBe(403);
  await page.goto(REQUIRED+"/v2/clientes/"+account.slug+"?view=ficha");
  await expect(page.getByText(/quienes gestionan esta cuenta/)).toBeVisible();
  await expect(page.getByText("Guardar respuestas")).toHaveCount(0);
  await page.goto(REQUIRED+"/v2/clientes/"+another.slug);
  await expect(page.locator("body")).not.toContainText(another.name);
});

test("shared clients · contenido nuevo mantiene su tarea, el glosario y el control de versiones",async({page,context})=>{
  approvedDecember();
 await signIn(context);
 const root=REQUIRED+"/v2/clientes/"+account.slug;
 const api=REQUIRED+"/api/content-workspace/"+account.slug;
 const saved=()=>expect(page.getByText("Sincronizado",{exact:false}).first()).toBeVisible();
 await page.goto(root+"/contenido?area=lineamientos&tab=estrategia");
  await page.getByRole("link",{name:"Editar en el plan de marketing",exact:true}).click();
  await expect(page).toHaveURL(/view=plan.*#plan-contenidos/);
 await page.getByRole("button",{name:"Nuevo eje temático",exact:true}).click();
 const axis=page.getByRole("dialog",{name:"Nuevo eje temático",exact:true});
 await axis.getByLabel(/^Eje/).fill("Producción artesanal");
 await axis.getByLabel("Descripción",{exact:true}).fill("Cómo se produce un telar.");
 await axis.getByRole("button",{name:"Guardar en la cuenta",exact:true}).click();
 await expect(axis).toHaveCount(0);
 await saved();
 await page.goto(root+"/contenido?vista=mes&fecha=2026-12-09");
 await page.getByRole("button",{name:"Crear contenido el 2026-12-09",exact:true}).click();
 const modal=page.getByRole("dialog",{name:"Nuevo contenido",exact:true});
 await modal.getByLabel("Título *").fill("Un telar por dentro");
 await modal.getByLabel("Eje temático").selectOption({label:"Producción artesanal"});
 await modal.getByLabel("Idea o concepto").fill("Explicar el proceso.");
 await modal.getByRole("checkbox",{name:"LinkedIn"}).check();
 await modal.locator("#piece-format-LinkedIn").selectOption("Carrusel");
 await modal.getByRole("button",{name:"Crear contenido",exact:true}).click();
 await expect(page.getByRole("heading",{level:2,name:"Un telar por dentro"})).toBeVisible();
 await saved();
 const response=await page.request.get(api);
 const body=await response.json();
 expect(body.document.workflow.tasks.some((t:{clientSlug:string;title:string})=>t.clientSlug===account.slug&&t.title.includes("Un telar por dentro"))).toBeTruthy();
 expect(body.document["module:contenidos:piezas"][0].values.titulo).toBe("Un telar por dentro");
 expect(body.document["knowledge:v1"]).toBeUndefined();
 const conflict=await page.request.put(api,{headers:{origin:REQUIRED},data:{scope:"profile",changes:{channels:[]},revision:99}});
 expect(conflict.status()).toBe(409);
 const forged=await page.request.put(api,{headers:{origin:REQUIRED},data:{scope:"profile",changes:{"knowledge:v1":{clientSlug:"otro"}},revision:body.profile.revision}});
 expect(forged.status()).toBe(422);
 const ai=await page.request.post(REQUIRED+"/api/client-profile/"+account.slug+"/suggest",{headers:{origin:REQUIRED},data:{profileRevision:body.profile.revision,revision:body.revision,ids:["answers"]}});
 expect(ai.status()).toBe(503);
 await page.goto(root+"/tareas");
 await expect(page.getByText(/Un telar por dentro/).first()).toBeVisible();
 // Con auth y persistencia compartida. El envío guarda el último texto, incluso si el
 // redactor no pulsó previamente Guardar, y no adjudica tarea al PM hasta revisar.
 const record=body.document["module:contenidos:piezas"][0];
 await page.goto(root+"/contenido?pieza="+record.id);
 const timeline=page.getByRole("complementary",{name:"Validación"});
 await page.getByLabel("Copy del contenido").fill("El proceso artesanal del telar y cada una de sus etapas.");
 await openCurrentStage(timeline);
 const check=page.waitForResponse(res=>res.url().endsWith("/api/content-ai/audit"));
 await timeline.getByRole("button",{name:"Enviar a revisión interna"}).click();
 const auditResponse=await check;
 expect(auditResponse.status()).toBe(200);
 const result=await auditResponse.json();
 expect(result.ai.status).toBe("no-configurada");
 expect(result.rules.findings.filter((f:{severity:string})=>f.severity==="critical")).toHaveLength(0);
 if(result.rules.findings.length)await timeline.getByRole("button",{name:"Confirmar envío al gestor"}).click();
 const persisted=async()=> (await (await page.request.get(api)).json()).document["module:contenidos:piezas"][0].values;
 await expect.poll(async()=> (await persisted()).estado).toBe("Revisión interna de producción");
 expect((await persisted()).copy).toContain("proceso artesanal");
 expect(JSON.parse((await persisted()).auditRuns)).toHaveLength(1);
 await page.reload();
 await expect(timeline.locator('li[aria-current="step"]')).toContainText("Revisión borrador interna");
});

test("prueba de ficha · solo administración, tres fuentes, decisiones locales, sin escrituras al recargar",async({context,page})=>{
  const route=REQUIRED+"/api/client-profile/example", url=REQUIRED+"/v2/prueba-ficha";
  const call=()=>page.request.post(route,{headers:{origin:REQUIRED}});
  expect((await call()).status()).toBe(401);
  await signIn(context,reader);
  expect((await call()).status()).toBe(403);
  await signIn(context,trialAdmin);
  expect((await page.request.post(route,{headers:{origin:"https://otro.example"}})).status()).toBe(403);
  expect((await page.request.post(route,{headers:{origin:REQUIRED},data:{text:"privado"}})).status()).toBe(400);
  expect((await page.request.post(route+"?id=otro",{headers:{origin:REQUIRED}})).status()).toBe(400);
  const writes=()=>stubCalls.filter(s=>/^(POST|PATCH|DELETE) \/rest/.test(s)).length;
  const before=writes();
  const result=await call();
  expect(result.status()).toBe(200);
  expect(await result.json()).toMatchObject({state:"ready",suggestions:exampleSuggestions});
  await page.goto(REQUIRED+"/v2/clientes");
  await page.getByRole("link",{name:"Probar ficha con Claude"}).click();
  await expect(page).toHaveURL(url);
  await expect(page.getByRole("heading",{name:"Taller Nube",exact:true})).toBeVisible();
  await expect(page.getByRole("region",{name:"Las tres fuentes"}).getByRole("article")).toHaveCount(3);
  const approve=page.getByRole("button",{name:"Aprobar",exact:true});
  await expect(approve).toHaveCount(3);
  await approve.first().click();
  await expect(page.getByRole("complementary")).toContainText("cerámica");
  await page.getByRole("button",{name:"Descartar"}).first().click();
  await expect(page.getByText("1 por revisar")).toBeVisible();
  await page.getByRole("button",{name:"Reiniciar revisión"}).click();
  await expect(approve).toHaveCount(3);
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2)).toBeTruthy();
  await page.reload();
  await expect(approve).toHaveCount(3);
  expect(writes()).toBe(before);
});

test("Ficha compartida · importa datos explícitos y preserva la corrección manual con nuevos documentos",async({context,page})=>{
 await signIn(context,trialAdmin);
 const root=REQUIRED+"/v2/clientes/"+another.slug;
 await page.goto(root+"?view=ficha");
 const push=async(name:string,body:string)=>{
  const synced=page.waitForResponse(r=>r.url().includes("/api/content-workspace/")&&r.request().method()==="PUT");
  await page.getByLabel("Subir documentos",{exact:true}).setInputFiles({name,mimeType:"text/plain",buffer:Buffer.from(body)});
  expect((await synced).ok()).toBe(true);
  await expect(page.getByText("Sincronizado").first()).toBeVisible();
 };
 await push("Material.txt","Actividad: Fabricación de pantallas\nCobertura: CABA\nPúblico objetivo: arquitectos");
 await page.reload();
 await page.getByText("Revisar respuestas",{exact:true}).click();
 const guide=page.getByRole("dialog",{name:"Editar cuestionario"});
 await guide.getByRole("combobox").selectOption("companyProfile.coverage");
 await expect(guide.getByRole("textbox")).toHaveValue("CABA");
 await guide.getByRole("textbox").fill("CABA y La Plata");
 await guide.getByRole("button",{name:"Guardar respuestas"}).click();
 await expect(page.getByText("Sincronizado").first()).toBeVisible();
 await push("Otra.txt","Cobertura: Córdoba\nLema: Luz y raíces");
 await expect(page.getByText(/Hay datos distintos/)).toBeVisible();
 await page.reload();
 await page.getByText("Revisar respuestas",{exact:true}).click();
 await guide.getByRole("combobox").selectOption("companyProfile.coverage");
 await expect(guide.getByRole("textbox")).toHaveValue("CABA y La Plata");
 await guide.getByRole("combobox").selectOption("companyProfile.tagline");
 await expect(guide.getByRole("textbox")).toHaveValue("Luz y raíces");
 await page.keyboard.press("Escape");
 await expect(page.getByText("Analizar con Claude")).toHaveCount(0);
});
test("Servicios compartidos · alta, registro, tarea, recarga, aislamiento, baja y reactivación",async({context,page})=>{
 await signIn(context,trialAdmin);
 const root=REQUIRED+"/v2/clientes/"+another.slug,url=REQUIRED+"/api/content-workspace/"+another.slug;
 const nav=page.getByRole("navigation",{name:"Navegación de "+another.name});
 const api=async()=>await (await page.request.get(url)).json();
 const errors:string[]=[];
 page.on("response",r=>{if(r.url()===url&&r.status()>=400)errors.push(String(r.status()))});
 const sync=async()=>{await expect(page.getByText("Sincronizado").first()).toBeVisible()};
 const toggle=async(enabled:boolean)=>{
  await page.goto(root);
  await nav.getByRole("button",{name:"+ Agregar módulo",exact:true}).click();
  const panel=page.getByRole("dialog",{name:/Módulos de servicio/});
  const row=panel.getByRole("listitem").filter({has:page.getByText("Desarrollo web",{exact:true})}).first();
  await row.getByRole("checkbox").setChecked(enabled);
  if(enabled){
   await row.getByLabel("Alcance contratado",{exact:false}).fill("Rediseño y mantenimiento");
   await row.getByLabel("Responsable o líder").fill("Equipo web");
  }
  await panel.getByRole("checkbox",{name:/Confirmo/}).check();
  await panel.getByRole("button",{name:/Guardar 1 cambio/}).click();
  await expect(panel).toHaveCount(0);
  await sync();
  await page.reload();
  await expect(nav.getByRole("link",{name:/Desarrollo web/})).toHaveCount(enabled?1:0);
 };
 await toggle(true);
 await nav.getByRole("link",{name:/Desarrollo web/}).click();
 await expect(page.getByRole("heading",{name:"Proyectos web",exact:true})).toBeVisible();
 await page.getByRole("button",{name:"Nuevo proyecto web"}).click();
 const modal=page.getByRole("dialog",{name:"Nuevo proyecto web"});
 await modal.getByLabel(/^Proyecto/).fill("Tienda de prueba");
 await modal.getByLabel(/^Tipo/).selectOption({label:"Ecommerce"});
 await modal.getByLabel(/^Etapa/).selectOption({label:"Desarrollo"});
 await modal.getByLabel(/^Estado/).selectOption({label:"Planificado"});
 await modal.getByRole("button",{name:"Guardar en la cuenta"}).click();
 await sync();
 await page.reload();
 await expect(page.getByText("Tienda de prueba",{exact:true}).first()).toBeVisible();
 await page.getByRole("navigation",{name:"Secciones de Desarrollo web"}).getByRole("link",{name:"Tareas"}).click();
 await page.getByRole("button",{name:"Nueva tarea"}).click();
 await page.getByRole("dialog").getByLabel("Título").fill("Maquetar catálogo");
 await page.getByRole("button",{name:"Guardar tarea"}).click();
 await expect.poll(async()=> (await api()).profile.document["service-tasks"]?.[0]?.title).toBe("Maquetar catálogo");
 await page.reload();
 await expect(page.getByText("Maquetar catálogo").first()).toBeVisible();
 await page.goto(REQUIRED+"/v2/mis-tareas");
 await expect(page.getByText("Maquetar catálogo",{exact:true}).first()).toBeVisible();
 await page.goto(root+"?view=plan");
 await expect(page.getByRole("heading",{name:"Desarrollo web",exact:true}).first()).toBeVisible();
 await toggle(false);
 await page.goto(root+"/desarrollo-web");
 await expect(page.getByText(/está inactivo/)).toBeVisible();
 await toggle(true);
 await nav.getByRole("link",{name:/Desarrollo web/}).click();
 await expect(page.getByText("Tienda de prueba",{exact:true}).first()).toBeVisible();
 expect(errors).toEqual([]);
 await page.goto(REQUIRED+"/v2/clientes/"+account.slug);
 await expect(page.getByRole("heading",{name:account.name,exact:true}).first()).toBeVisible();
 await expect(page.getByRole("link",{name:/Desarrollo web/})).toHaveCount(0);
 await signIn(context,reader);
 expect((await page.request.get(url)).status()).toBe(403);
 const readerView=await (await page.request.get(REQUIRED+'/api/content-workspace/'+account.slug)).json();
 expect(readerView.profile).toBeNull();
 expect(JSON.stringify(readerView)).not.toContain("Maquetar catálogo");
 expect((await page.request.put(url,{headers:{origin:REQUIRED},data:{scope:"profile",revision:0,changes:{"service-modules":{}}}})).status()).toBe(403);
});

test("Captura en una cuenta · texto, audio privado, recarga, restricciones y aviso de tarea",async({page,context},info)=>{
  approvedDecember();
  test.setTimeout(160000);
  await signIn(context);
  const root=REQUIRED+"/v2/clientes/"+account.slug;
  const api=REQUIRED+"/api/content-workspace/"+account.slug;
  await page.setViewportSize({width:390,height:848});
  await page.goto(root);
  const fab=page.getByRole("button",{name:"Nueva idea",exact:true});
  const dialog=page.getByRole("dialog",{name:"Nueva idea",exact:true});
  const save=dialog.getByRole("button",{name:"Guardar idea"});
  await fab.click();
  await expect(dialog.getByRole("combobox")).toHaveCount(0);
  await expect(save).toBeDisabled();
  await dialog.getByLabel("Idea",{exact:true}).fill("Cómo se arma un telar");
  await page.screenshot({path:info.outputPath("captura-390.png")});
  await save.click();
  await expect(dialog).toHaveCount(0);
  await page.goto(root+"/contenido?seccion=ideas");
  const card=page.getByRole("article").filter({hasText:"Cómo se arma un telar"});
  await expect(card).toBeVisible();
  await fab.click();
  await page.evaluate(()=>{
    const ctx=new AudioContext(), sound=ctx.createOscillator(), output=ctx.createMediaStreamDestination();
    sound.connect(output);sound.start();void ctx.resume();
    Object.defineProperty(navigator,"mediaDevices",{value:{getUserMedia:async()=>output.stream},configurable:true});
    Object.assign(window,{testMic:output.stream});
  });
  await dialog.getByRole("button",{name:"Grabar audio"}).click();
  const stop=dialog.getByRole("button",{name:/Detener/});
  await expect(stop).toHaveText(/Detener · [1-9]/);
  await stop.click();
  await expect(dialog.locator("audio")).toBeVisible();
  expect(await page.evaluate(()=> (window as Window &{testMic?:MediaStream}).testMic?.active)).toBe(false);
  await save.click();
  await expect(dialog).toHaveCount(0);
  await page.reload();
  const voice=page.getByLabel("Escuchar nota de voz").first();
  await expect(voice).toBeVisible();
  const url=REQUIRED+await voice.getAttribute("src");
  const wav=await page.request.get(url);
  expect(wav.status()).toBe(200);
  expect((await wav.body()).toString("ascii",0,4)).toBe("RIFF");
  expect((await page.request.get(url.replace(account.slug,another.slug))).status()).toBe(404);
  const state=await (await page.request.get(api)).json();
  expect(JSON.stringify(state.document)).not.toContain("data:audio");
  const post=api+"/ideas";
  const meta={id:"IDE-01234567-89ab-cdef-0123-456789abcdef",text:"Otro",revision:String(state.revision)};
  expect((await page.request.post(post,{headers:{origin:"https://other.test"},multipart:meta})).status()).toBe(403);
  expect((await page.request.post(post,{headers:{origin:REQUIRED},multipart:{...meta,revision:"-1"}})).status()).toBe(409);
  expect((await page.request.post(post,{headers:{origin:REQUIRED},multipart:{...meta,voice:{name:"x.wav",mimeType:"audio/wav",buffer:Buffer.from("inválido")}}})).status()).toBe(422);
  expect((await page.request.post(post+"/expand",{headers:{origin:REQUIRED},data:{id:meta.id,text:"Una prueba",updatedAt:"fecha",revision:state.revision,guidelines:true}})).status()).toBe(403);
  await expect(page.getByRole("button",{name:"Ampliar con IA"})).toHaveCount(0);
  const mobileBar=page.getByRole("navigation",{name:"Navegación móvil"});
  for(const width of [320,390]){
    await page.setViewportSize({width,height:848});
    const bounds=await fab.boundingBox(),bar=await mobileBar.boundingBox();
    expect(bounds!.y).toBeGreaterThanOrEqual(bar!.y);
    expect(bounds!.x).toBeGreaterThanOrEqual((await mobileBar.getByRole("link",{name:"Mis tareas"}).evaluate(el=>el.getBoundingClientRect().right)));
    expect(bounds!.x+bounds!.width).toBeLessThanOrEqual((await mobileBar.getByRole("link",{name:/Aprobaciones/}).boundingBox())!.x);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  await page.screenshot({path:info.outputPath("ideas-390.png")});
  await page.setViewportSize({width:1440,height:900});
  await page.screenshot({path:info.outputPath("ideas-1440.png")});
  // Solo se ofrece la transcripción de un audio guardado, dentro del diálogo autorizado.
  await page.route(api,async route=>{
    const r=await route.fetch();
    await route.fulfill({response:r,json:{...await r.json(),profileAi:true,draftAi:true,attempts:1}});
  });
  await page.reload();
  const soundCard=page.getByRole("article").filter({hasText:"Nota de voz"}).first();
  await soundCard.getByRole("button",{name:"Ampliar con IA"}).click();
  const expansion=page.getByRole("dialog",{name:"Ampliar con Claude"});
  await expect(expansion.getByRole("button",{name:"Generar propuesta"})).toBeDisabled();
  // El navegador de prueba no cuenta con paquetes locales. Simulá explícitamente esa falta.
  await page.evaluate(()=>{
    for(const field of ["SpeechRecognition","webkitSpeechRecognition"])Object.defineProperty(window,field,{value:undefined,configurable:true});
  });
  await expansion.getByRole("button",{name:"Transcribir en este dispositivo"}).click();
  await expect(expansion.getByRole("alert")).toContainText("El audio sigue guardado");
  await expansion.getByLabel("Texto para Claude").fill("Cómo se teje la tela");
  await expect(expansion.getByRole("button",{name:"Generar propuesta"})).toBeEnabled();
  await expansion.getByRole("button",{name:"Cancelar"}).click();
  await page.unroute(api);
  await card.getByRole("button",{name:"Planificar contenido"}).click();
  const editor=page.getByRole("dialog",{name:"Planificar idea como contenido"});
  await editor.getByLabel("Fecha de publicación *").fill("2026-12-10");
  await editor.getByRole("checkbox",{name:"Instagram"}).check();
  await editor.locator("#piece-format-Instagram").selectOption("Reel");
  // Esta variante continúa manualmente con el cupo disponible.
  await editor.getByRole("checkbox",{name:"Preparar copy y boceto por canal con Claude"}).uncheck();
  const sent=page.waitForResponse(r=>r.url()===api&&r.request().method()==="PUT");
  await editor.getByRole("button",{name:"Crear contenido"}).click();
  expect((await sent).ok()).toBe(true);
  await page.reload();
  await expect(card.getByRole("link",{name:"Abrir contenido"})).toBeVisible();
  await page.getByRole("button",{name:/Notificaciones de Contenidos/}).click();
  const alert=page.getByRole("dialog",{name:"Tareas de Contenidos"});
  await expect(alert.getByText(/Preparar propuesta · Cómo se arma un telar/)).toHaveCount(0); // Borrador no genera aviso de etapa.
  await alert.getByRole("link",{name:/Cómo se arma un telar/}).click();
  await expect(page.getByRole("heading",{level:2,name:"Cómo se arma un telar"})).toBeVisible();
  await signIn(context,reader);
  await page.goto(root+"/contenido?seccion=ideas");
  await expect(page.getByRole("heading",{name:"Ideas",exact:true})).toBeVisible();
  await expect(fab).toHaveCount(0);
  expect((await page.request.post(post,{headers:{origin:REQUIRED},multipart:meta})).status()).toBe(403);
  expect((await (await page.request.get(REQUIRED+"/api/content-attention")).json()).items).toEqual([]);
});

test("Propuesta de ideas con respuesta simulada · revisable, borrador editable y sin autoaprobación",async({page,context})=>{
  approvedDecember();
  await signIn(context);
  const root=REQUIRED+"/v2/clientes/"+account.slug;
  const api=REQUIRED+"/api/content-workspace/"+account.slug;
  const url=root+"/contenido?seccion=ideas";
  await page.goto(url);
  await page.getByRole("button",{name:"Nueva idea",exact:true}).click();
  await page.getByLabel("Idea",{exact:true}).fill("Textura del algodón");
  await page.getByRole("button",{name:"Guardar idea",exact:true}).click();
  await expect(page.getByRole("dialog",{name:"Nueva idea"})).toHaveCount(0);
  let calls=0;
  await page.route(api,async route=>{
    if(route.request().method()!=="GET")return route.continue();
    const r=await route.fetch();
    await route.fulfill({response:r,json:{...await r.json(),profileAi:true,draftAi:true,attempts:1}});
  });
  const {draftFields}=await import("../app/v2/os/modules/channel-proposals");
  const frame={title:"Del campo a la tela",text:"Empezamos con la fibra",visual:"Detalle de la planta",duration:"3 s"};
  const prepared=draftFields([{channel:"Instagram",format:"Reel",copy:"¿Cómo empieza?",frames:[frame,{...frame,title:"El telar"}]}],"simulado",new Date().toISOString());
  await page.route(api+"/draft",r=>{calls++;return r.abort();});
  await page.route(api+"/ideas/expand",async route=>{
    const body=route.request().postDataJSON();
    expect(body.text).toBe("Textura del algodón");
    expect(Object.keys(body).sort()).toEqual(["guidelines","id","revision","text","updatedAt"]);
    calls++;
    await route.fulfill({json:{remaining:0,proposal:{...prepared,titulo:"De la fibra a la tela",canal:"Instagram",formato:"Reel",canales:'["Instagram"]',formatos:'{"Instagram":"Reel"}',idea:"Mostrar el recorrido del algodón",copy:"¿Cómo empieza?",brief:"Acercamiento de la fibra",controlPM:"Verificar el origen de los materiales",fecha:"2026-12-27"}}});
  });
  await page.reload();
  const card=page.getByRole("article").filter({hasText:"Textura del algodón"});
  await card.getByRole("button",{name:"Ampliar con IA"}).click();
  expect(calls).toBe(0);
  await page.getByRole("button",{name:"Generar propuesta"}).click();
  const preview=page.getByRole("dialog",{name:"Revisar propuesta de Claude"});
  await expect(preview.getByLabel("Copy sugerido")).toHaveValue("¿Cómo empieza?");
  await preview.getByLabel("Copy sugerido").fill("De la planta al telar");
  const sent=page.waitForResponse(r=>r.url()===api&&r.request().method()==="PUT");
  await preview.getByRole("button",{name:"Guardar borrador"}).click();
  expect((await sent).ok()).toBe(true);
  await expect(page.getByLabel("Copy del contenido")).toHaveValue("De la planta al telar");
  await expect(page.getByRole("article",{name:"Vista previa en Instagram"})).toContainText("Del campo a la tela");
  await page.goto(url);
  await expect(card.getByRole("link",{name:"Abrir contenido"})).toBeVisible();
  const state=await (await page.request.get(api)).json();
  expect(state.document["module:contenidos:piezas"][0].values).toMatchObject({estado:"Borrador",copy:"De la planta al telar",canal:"Instagram",fecha:"2026-12-27",brief:"Acercamiento de la fibra"});
  expect(calls).toBe(1);
});

test("Clientes · acceso único a servicios y espacio interior en el alta y la búsqueda",async({page,context})=>{
  await signIn(context,trialAdmin);
  const clients=REQUIRED+"/v2/clientes";
  await page.goto(clients+"/"+account.slug);
  const nav=page.getByRole("navigation",{name:"Navegación de "+account.name});
  await expect(nav.getByRole("button",{name:"+ Agregar módulo",exact:true})).toBeVisible();
  await expect(nav.getByRole("link",{name:/Contenidos/})).toBeVisible();
  await expect(page.getByRole("heading",{name:"Servicios contratados"})).toHaveCount(0);
  const lamp=page.locator("[data-quick-idea]");
  await expect(lamp).toHaveCount(1);
  await page.setViewportSize({width:1440,height:950});
  const planning=page.getByRole("link",{name:"Planificación",exact:true});
  await expect(planning).toBeVisible();
  expect((await planning.evaluate(el=>el.getBoundingClientRect().right))).toBeLessThan((await lamp.boundingBox())!.x);
  await page.setViewportSize({width:320,height:800});
  await page.goto(clients+"/"+account.slug+"?view=benchmark");
  await expect(page.getByRole("button",{name:/Ejecutar escaneo/})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.goto(clients+"?q=nombre-inexistente");
  const create=page.getByRole("region",{name:"Nuevo cliente"});
  await expect(create.getByRole("button",{name:"Crear cliente"})).toBeVisible();
  const empty=page.getByText("No encontramos clientes con ese nombre.");
  await expect(empty).toBeVisible();
  await page.evaluate(()=>document.fonts.ready);
  for(const width of [320,390,768,1440]){
    await page.setViewportSize({width,height:860});
    const gaps=await create.evaluate(section=>{
      const box=section.getBoundingClientRect();
      const title=section.querySelector("h2")!.getBoundingClientRect();
      const field=section.querySelector("input")!.getBoundingClientRect();
      const button=section.querySelector("button")!.getBoundingClientRect();
      return [title.left-box.left,title.top-box.top,field.left-box.left,box.right-field.right,box.right-button.right,box.bottom-button.bottom];
    });
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(14);
    expect(Math.abs(gaps[0]-gaps[2])).toBeLessThan(1);
    expect(await empty.evaluate(el=>parseFloat(getComputedStyle(el).paddingLeft))).toBeGreaterThanOrEqual(16);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
});

test("Lamparita global · destino explícito, persistencia, aislamiento y solo lectura",async({page,context},info)=>{
  await signIn(context,trialAdmin);
  const root=REQUIRED+"/v2";
  const api=REQUIRED+"/api/content-workspace/";
  const fab=page.getByRole("button",{name:"Nueva idea",exact:true});
  const modal=page.getByRole("dialog",{name:"Nueva idea"});
  const readRequests:string[]=[];
  page.on("request",r=>{if(r.url().startsWith(api)&&r.method()==="GET")readRequests.push(r.url());});
  for(const path of ["","/mis-tareas","/aprobaciones","/configuracion","/clientes"]){
    await page.goto(root+path);
    await expect(fab).toBeVisible();
    await expect(fab).toHaveText("");
    await expect(fab.locator("svg")).toHaveCount(1);
    await expect(fab).toHaveCSS("position","fixed");
    const bounds=await fab.boundingBox();
    expect(bounds!.width).toBe(bounds!.height);
    expect(bounds!.width).toBeGreaterThanOrEqual(44);
  }
  await page.setViewportSize({width:390,height:844});
  await fab.click();
  await expect(modal.getByRole("button",{name:"Grabar audio"})).toBeEnabled();
  const save=modal.getByRole("button",{name:"Guardar idea"});
  const field=modal.getByLabel("Idea",{exact:true});
  const note="Idea desde la cartera del equipo";
  await field.fill(note);
  await expect(save).toBeDisabled();
  const selector=modal.getByRole("combobox",{name:"Proyecto",exact:true});
  await expect(selector).toHaveValue("");
  await selector.selectOption(account.slug);
  await selector.selectOption(another.slug);
  await expect(field).toHaveValue(note);
  await page.screenshot({path:info.outputPath("idea-global-390.png")});
  await save.click();
  await expect(modal).toHaveCount(0);
  expect(readRequests).toEqual([]);
  const state=async(slug:string)=>(await page.request.get(api+slug)).json();
  expect(JSON.stringify((await state(another.slug)).document)).toContain(note);
  expect(JSON.stringify((await state(account.slug)).document)).not.toContain(note);
  await page.goto(root+"/clientes/"+another.slug+"/contenido?seccion=ideas");
  await expect(page.getByRole("article").filter({hasText:note})).toBeVisible();
  const upload=(target:string)=>page.request.post(api+account.slug+"/ideas",{
    headers:{origin:REQUIRED},multipart:{id:"IDE-eadf2307-cc07-4a75-8592-721929746622",text:"No guardar",target}
  });
  expect((await upload(another.id)).status()).toBe(409);
  await signIn(context,reader);
  expect((await upload(account.id)).status()).toBe(403);
  const feed=page.waitForResponse(REQUIRED+"/api/content-attention");
  await page.goto(root);
  expect((await (await feed).json()).ideaClients).toEqual([]);
  await expect(fab).toHaveCount(0);
});

test("Inicio · exige elegir proyecto aunque solo haya uno y respeta la cuenta al entrar",async({page,context},info)=>{
  await signIn(context,trialAdmin);
  await page.route(REQUIRED+"/api/content-attention",async route=>{
    const response=await route.fetch();
    const feed=await response.json();
    feed.ideaClients=feed.ideaClients.filter((c:{id:string})=>c.id===account.id);
    await route.fulfill({response,json:feed});
  });
  const root=REQUIRED+"/v2";
  const fab=page.getByRole("button",{name:"Nueva idea",exact:true});
  const modal=page.getByRole("dialog",{name:"Nueva idea"});
  const selector=modal.getByRole("combobox",{name:"Proyecto",exact:true});
  const save=modal.getByRole("button",{name:"Guardar idea"});
  const note="Una idea desde Inicio para un solo proyecto";
  await page.setViewportSize({width:390,height:844});
  await page.goto(root);
  await expect(fab).toHaveAttribute("title","Anotar o grabar una idea");
  await fab.click();
  await expect(selector).toBeVisible();
  await expect(selector).toHaveValue("");
  await expect(selector.locator("option")).toHaveText(["Seleccioná un proyecto",account.name]);
  await expect(modal.getByRole("button",{name:"Grabar audio"})).toBeEnabled();
  await page.screenshot({path:info.outputPath("inicio-proyecto-390.png")});
  const field=modal.getByRole("textbox",{name:"Idea"});
  await field.fill(note);
  await expect(save).toBeDisabled();
  await selector.selectOption(account.slug);
  await expect(field).toHaveValue(note);
  await expect(save).toBeEnabled();
  await save.click();
  await expect(modal).toHaveCount(0);
  await fab.click();
  await expect(selector).toHaveValue("");
  await modal.getByRole("button",{name:"Cancelar"}).click();
  await page.goto(root+"/clientes/"+account.slug+"/contenido?seccion=ideas");
  await expect(page.getByRole("article").filter({hasText:note})).toBeVisible();
  await fab.click();
  await expect(modal).toContainText(account.name);
  await expect(modal.getByRole("combobox")).toHaveCount(0);
});

test("Ideas · dos proyectos del mismo cliente, guardado y rechazo de destinos ajenos",async({page,context})=>{
  await signIn(context,trialAdmin);
  const root=REQUIRED+"/v2";
  const api=REQUIRED+"/api/content-workspace/";
  await page.goto(root);
  await page.getByRole("button",{name:"Nueva idea",exact:true}).click();
  const dialog=page.getByRole("dialog",{name:"Nueva idea"});
  const selector=dialog.getByRole("combobox",{name:"Proyecto",exact:true});
  const choices=selector.locator("option");
  await expect(choices).toHaveText(["Seleccioná un proyecto",account.name,another.name+" · General",
    campaigns[0].name+" · "+another.name,campaigns[1].name+" · "+another.name]);
  const note="Una idea para la semana de diseño";
  await selector.selectOption(another.slug+"/"+campaigns[0].id);
  await dialog.getByLabel("Idea",{exact:true}).fill(note);
  await selector.selectOption(another.slug+"/"+campaigns[1].id);
  await dialog.getByRole("button",{name:"Guardar idea"}).click();
  await expect(dialog).toHaveCount(0);
  await page.goto(root+"/clientes/"+another.slug+"/contenido?seccion=ideas");
  const card=page.getByRole("article").filter({hasText:note});
  await expect(card).toContainText(campaigns[1].name);
  await expect(card).not.toContainText(campaigns[0].name);
  const state=async(slug:string)=>(await (await page.request.get(api+slug)).json()).document;
  expect((await state(another.slug))["module:contenidos:ideas"][0].values).toMatchObject({
    projectId:campaigns[1].id,proyecto:campaigns[1].name,idea:note
  });
  const upload=(client:typeof account,projectId:string)=>page.request.post(api+client.slug+"/ideas",{
    headers:{origin:REQUIRED},multipart:{id:"IDE-345fa882-1d5d-4382-80a3-e5c6dc9b7631",text:"Intento inválido",target:client.id,projectId}
  });
  expect((await upload(account,campaigns[1].id)).status()).toBe(403);
  expect((await upload(another,campaigns[2].id)).status()).toBe(403);
  expect((await upload(another,"desconocido")).status()).toBe(422);
  expect(JSON.stringify(await state(account.slug))).not.toContain(note);
  expect(JSON.stringify(await state(another.slug))).not.toContain("Intento inválido");
});

test("Calendario · un pedido multicanal con Claude simulado, edición persistente y sin entrega automática",async({page,context},info)=>{
  approvedDecember();
  await signIn(context,trialAdmin);
  const root=REQUIRED+"/v2/clientes/"+account.slug+"/contenido";
  const api=REQUIRED+"/api/content-workspace/"+account.slug;
  const key="module:contenidos:piezas";
  const input={title:"Novedades del taller",idea:"La textura natural",axis:"",guidelines:true,revision:0,destinations:[{channel:"Instagram",format:"Carrusel"},{channel:"LinkedIn",format:"Publicación"}]};
  // El servidor real de QA no está autorizado a enviar fuentes de esta cuenta.
  const attempt=()=>page.request.post(api+"/draft",{headers:{origin:REQUIRED},data:input});
  expect((await attempt()).status()).toBe(403);
  expect((await page.request.post(api+"/draft",{headers:{origin:"https://unrelated.example"},data:input})).status()).toBe(403);
  const {parseDraft,draftRequest}=await import("../lib/content-workspace/channel-drafts");
  const slide={title:"De la fibra al telar",text:"Hilos con historia",visual:"Detalle de la trama",duration:""};
  let calls=0;
  await page.route(api,async r=>{
    if (r.request().method()!=="GET")return r.continue();
    const response=await r.fetch();
    await r.fulfill({response,json:{...await response.json(),profileAi:true,draftAi:true,attempts:2}});
  });
  await page.route(api+"/draft",async route=>{
    calls++;
    const body=route.request().postDataJSON();
    expect(body).toEqual({...input,revision:expect.any(Number)});
    const draft=parseDraft({concept:"Un proceso",brief:"Fondo marfil",check:"Confirmar materiales",variants:[
      {...input.destinations[0],copy:"Deslizá para ver el proceso",frames:[slide,{...slide,title:"Tejemos a mano"}]},
      {...input.destinations[1],copy:"Cómo elegimos las fibras para tu empresa",frames:[{...slide,title:"Producción textil local"}]},
    ]},draftRequest.parse(body),"modelo-simulado",new Date().toISOString());
    await route.fulfill({json:{remaining:1,draft}});
  });
  await page.goto(root+"?mes=2026-12");
  await page.getByRole("button",{name:"Crear contenido el 2026-12-23"}).click();
  const form=page.getByRole("dialog",{name:"Nuevo contenido"});
  await form.getByLabel("Título *").fill(input.title);
  await form.getByLabel("Idea o concepto").fill(input.idea);
  await form.getByLabel("URL de referencia").fill("https://privado.example/ignorar");
  for(const dest of input.destinations){
    await form.getByRole("checkbox",{name:dest.channel,exact:true}).check();
    await form.locator("#piece-format-"+dest.channel).selectOption(dest.format);
  }
  await expect(form.getByLabel(/Preparar copy y boceto/)).toBeChecked();
  expect(calls).toBe(0);
  const saved=()=>page.waitForResponse(r=>r.url()===api&&r.request().method()==="PUT");
  const created=saved();
  await form.getByRole("button",{name:"Crear contenido"}).click();
  await expect(form).toHaveCount(0);
  expect((await created).ok()).toBe(true);
  const copy=page.getByLabel("Copy del contenido",{exact:true});
  await expect(copy).toHaveValue("Deslizá para ver el proceso");
  await expect(page.getByText("Revisión inteligente",{exact:true})).toHaveCount(0);
  await expect(page.getByRole("button",{name:"Revisar contenido"})).toHaveCount(0);
  const preview=page.getByRole("region",{name:"Vista previa",exact:true});
  await expect(preview).toContainText("De la fibra al telar");
  await preview.getByRole("button",{name:"Lámina siguiente"}).click();
  await expect(preview).toContainText("Tejemos a mano");
  await page.setViewportSize({width:1440,height:970});
  await preview.screenshot({path:info.outputPath("borradores.png")});
  await preview.getByRole("button",{name:"LinkedIn · Publicación"}).click();
  await expect(copy).toHaveValue("Cómo elegimos las fibras para tu empresa");
  await expect(preview).toContainText("Producción textil local");
  await copy.fill("Versión corregida por Content");
  const edited=saved();
  await page.getByRole("button",{name:"Guardar cambios",exact:true}).click();
  expect((await edited).ok()).toBe(true);
  await preview.getByRole("button",{name:"Editar boceto"}).click();
  const sketch=page.getByRole("region",{name:"Boceto preliminar"});
  await sketch.getByLabel("Título",{exact:true}).fill("Una empresa con historia");
  const wire=saved();
  await sketch.getByRole("button",{name:"Guardar boceto"}).click();
  expect((await wire).ok()).toBe(true);
  await page.reload();
  await expect(copy).toHaveValue("Deslizá para ver el proceso");
  await preview.getByRole("button",{name:"LinkedIn · Publicación"}).click();
  await expect(copy).toHaveValue("Versión corregida por Content");
  await expect(preview).toContainText("Una empresa con historia");
  await page.setViewportSize({width:390,height:844});
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await preview.screenshot({path:info.outputPath("borrador-390.png")});
  const data=await (await page.request.get(api)).json();
  const piece=data.document[key][0];
  expect(piece.values).toMatchObject({estado:"Borrador",fecha:"2026-12-23"});
  expect(piece.values.contentTransitions).toBeUndefined();
  expect(data.document.workflow.tasks.filter((t:{workItem?:{id:string}})=>t.workItem?.id===piece.id)).toMatchObject([{title:"Validar copy y bocetos · "+input.title}]);
  expect(calls).toBe(1);
});

test("Si el proveedor falla conserva los campos y deja crear a mano sin repetir la llamada",async({page,context})=>{
  approvedDecember();
  await signIn(context,trialAdmin);
  const api=REQUIRED+"/api/content-workspace/"+account.slug;
  await page.route(api,async r=>{
    if(r.request().method()!=="GET")return r.continue();
    const response=await r.fetch();
    await r.fulfill({response,json:{...await response.json(),profileAi:true,draftAi:true,attempts:2}});
  });
  let calls=0;
  await page.route(api+"/draft",async r=>{
    calls++;
    expect(r.request().postDataJSON().guidelines).toBe(false);
    await r.fulfill({status:503,json:{message:"Sin respuesta",remaining:1}});
  });
  await page.goto(REQUIRED+"/v2/clientes/"+account.slug+"/contenido?mes=2026-12");
  await page.getByRole("button",{name:"Nuevo contenido",exact:true}).click();
  const form=page.getByRole("dialog",{name:"Nuevo contenido"});
  await form.getByLabel("Título *").fill("Propuesta conservada");
  await form.getByRole("checkbox",{name:"TikTok"}).check();
  await form.getByLabel("Incluir lineamientos del plan de marketing").uncheck();
  const submit=form.getByRole("button",{name:"Crear contenido"});
  await submit.click();
  await expect(form.getByRole("alert")).toContainText("Sin respuesta");
  await expect(form.getByLabel("Título *")).toHaveValue("Propuesta conservada");
  await expect(form.getByLabel(/Preparar copy y boceto/)).not.toBeChecked();
  await submit.click();
  await expect(page.getByLabel("Copy del contenido")).toHaveValue("");
  expect(calls).toBe(1);
});

test("Ejes con Claude simulado · ficha y plan, edición, aprobación individual, calendario y tarea del PM",async({page,context},info)=>{
  const {exampleState,exampleSlug,examplePiece}=await import("../lib/content-workspace/axis-example");
  const {axisDrafts,axisRequest}=await import("../lib/content-workspace/axis-proposals");
  const {axisSources,resolveAxisRefs}=await import("../app/v2/os/knowledge/axis-sources");
  const base=exampleState();
  const seed=JSON.parse(JSON.stringify(base).replaceAll(exampleSlug,account.slug)) as typeof base;
  const old={...tables};
  const api=REQUIRED+"/api/content-workspace/"+account.slug;
  const root=REQUIRED+"/v2/clientes/"+account.slug;
  const scope={organization_id:account.organization_id,client_id:account.id,revision:1};
  tables.client_discoveries=[{...scope,payload:{workspaceV1:{"knowledge:v1":seed.knowledge}}}];
  tables.content_workspaces=[{...scope,document:seed.document}];
  tables.knowledge_sources=[];
  try{
    await signIn(context,trialAdmin);
    const disabled=await page.request.post(api+"/axes",{headers:{origin:REQUIRED},data:{sources:[{id:"q:companyProfile.definition",version:"t"}],revision:0}});
    expect(disabled.status()).toBe(403);
    expect((await page.request.post(api+"/axes",{headers:{origin:"https://other.example"},data:{}})).status()).toBe(403);
    expect((await page.request.get(REQUIRED+"/api/content-workspace/"+exampleSlug)).status()).toBe(403);
    let calls=0;
    await page.route(api,async route=>{
      if(route.request().method()!=="GET")return route.continue();
      const response=await route.fetch();
      await route.fulfill({response,json:{...await response.json(),axisAi:true,attempts:2}});
    });
    await page.route(api+"/axes",async route=>{
      calls++;
      const req=axisRequest.parse(route.request().postDataJSON());
      const selected=resolveAxisRefs(axisSources(seed.knowledge,account.slug),req.sources);
      expect(selected.map(s=>s.group)).toEqual(["Ficha","Plan de marketing"]);
      const common={description:"Un chequeo antes de salir de casa. Listas con lo necesario para guardar.",formats:"Carrusel y post",insight:"Facilitar el primer tramo sin olvidos.",audience:"Familias que viajan",references:["F1","F2"],piecesPerMonth:3};
      const items=axisDrafts({axes:["Preparativos del viaje","Pausas y recorridos","Movilidad laboral"].map(name=>({...common,name}))},selected,[],{actor:"Ana Pérez",at:"2026-12-22T14:00:00.000Z"});
      await route.fulfill({json:{items,remaining:1}});
    });
    const plan=root+"?view=plan#plan-contenidos";
    const read=async()=> (await (await page.request.get(api)).json());
    const studio=page.locator("#ejes-propuestos");
    const first=studio.getByRole("article",{name:"Preparativos del viaje"});
    await page.goto(plan);
    await studio.getByRole("button",{name:"Proponer ejes con Claude"}).click();
    const dlg=page.getByRole("dialog",{name:"Proponer ejes con Claude"});
    await expect(dlg.getByRole("button",{name:"Generar propuestas"})).toBeDisabled();
    await dlg.getByRole("checkbox").nth(0).check();
    await dlg.getByRole("checkbox").nth(2).check();
    await dlg.getByRole("button",{name:"Generar propuestas"}).click();
    await expect(dlg).toHaveCount(0);
    await expect(first).toBeVisible();
    await page.reload();
    await expect(studio.getByRole("article")).toHaveCount(3);
    await studio.screenshot({path:info.outputPath("axes.png")});
    const pieceUrl=root+"/contenido?seccion=calendario&pieza="+examplePiece;
    await page.goto(pieceUrl);
    await page.getByRole("button",{name:"Editar datos"}).click();
    const editData=page.getByRole("dialog",{name:"Editar contenido"});
    await expect(editData.getByLabel("Eje temático").locator("option")).toHaveCount(1);
    await editData.getByRole("button",{name:"Cancelar"}).click();
    await page.goto(plan);
    await first.getByRole("button",{name:"Revisar propuesta"}).click();
    const editor=page.getByRole("dialog",{name:"Revisar eje temático"});
    const name="Preparación de viajes en auto";
    await editor.getByLabel("Nombre del eje").fill(name);
    await editor.getByRole("button",{name:"Guardar borrador"}).click();
    await expect(editor).toHaveCount(0);
    await page.reload();
    await page.setViewportSize({width:390,height:844});
    const edited=studio.getByRole("article",{name});
    await expect(edited).toBeVisible();
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await studio.screenshot({path:info.outputPath("axes-390.png")});
    await edited.getByRole("button",{name:"Revisar propuesta"}).click();
    await expect(editor.getByLabel("Nombre del eje")).toHaveValue(name);
    await editor.getByRole("button",{name:"Aprobar eje"}).click();
    await expect(editor).toHaveCount(0);
    await expect(edited.getByText("Aprobado",{exact:true})).toBeVisible();
    await page.setViewportSize({width:1440,height:900});
    await page.goto(pieceUrl);
    await page.getByRole("button",{name:"Editar datos"}).click();
    await expect(editData.getByLabel("Eje temático").locator("option")).toHaveCount(2);
    await editData.getByLabel("Eje temático").selectOption({label:name});
    const save=page.waitForResponse(r=>r.url()===api&&r.request().method()==="PUT");
    await editData.getByRole("button",{name:"Guardar cambios",exact:true}).click();
    expect((await save).status()).toBe(200);
    await page.reload();
    const timeline=page.getByRole("complementary",{name:"Validación"});
    await openCurrentStage(timeline);
    const audit=page.waitForResponse(r=>r.url().endsWith("/api/content-ai/audit"));
    await timeline.getByRole("button",{name:"Enviar a revisión interna"}).click();
    const answer=await audit;
    expect(answer.status()).toBe(200);
    const result=await answer.json();
    expect(result.rules.findings.filter((f:{severity:string})=>f.severity==="critical")).toEqual([]);
    if(result.rules.findings.length)await timeline.getByRole("button",{name:"Confirmar envío al gestor"}).click();
    await expect.poll(async()=>(await read()).document["module:contenidos:piezas"][0].values.estado).toBe("Revisión interna de producción");
    await page.reload();
    await expect(timeline.locator('li[aria-current="step"]')).toContainText("Revisión interna de producción");
    const data=await read();
    expect(data.document.workflow.tasks.filter((t:{status:string})=>t.status!=="Hecho")).toMatchObject([{title:"Revisar propuesta · Prueba IA · Antes de salir a la ruta",status:"En aprobación"}]);
    expect(data.profile.document["knowledge:v1"].plan.modules.contenidos.filter((item:{status:string})=>item.status==="Validado")).toHaveLength(1);
    expect(JSON.parse(data.document["module:contenidos:piezas"][0].values.contentTransitions)).toHaveLength(1);
    const notices=await (await page.request.get(REQUIRED+"/api/content-attention")).json();
    expect(notices.items.filter((i:{href:string})=>i.href.includes(examplePiece))).toHaveLength(1);
    expect(calls).toBe(1);
  }finally{Object.assign(tables,old);}
});

test("Bocetos · regeneración simulada sobre la edición actual, deshacer, error recuperable y persistencia por canal",async({page,context},info)=>{
  const {exampleState,exampleSlug,examplePiece}=await import("../lib/content-workspace/axis-example");
  const {sketchRequest,sketchResult,sketchPrompt}=await import("../lib/content-workspace/sketch");
  const {records,piecesKey}=await import("../lib/content-workspace/model");
  const base=exampleState();
  const seed=JSON.parse(JSON.stringify(base).replaceAll(exampleSlug,account.slug)) as typeof base;
  const piece=records(seed.document,piecesKey)[0];
  const old={...tables};
  const api=REQUIRED+"/api/content-workspace/"+account.slug;
  const scope={organization_id:account.organization_id,client_id:account.id,revision:1};
  tables.client_discoveries=[{...scope,payload:{workspaceV1:{"knowledge:v1":seed.knowledge}}}];
  tables.content_workspaces=[{...scope,document:seed.document}];
  tables.knowledge_sources=[];
  try{
    await signIn(context,trialAdmin);
    const data={channel:"Instagram",format:"Carrusel",revision:0,pieceId:piece.id,updatedAt:piece.updatedAt,guidelines:true,frames:[]};
    for(const origin of [REQUIRED,"https://other.example"])
      expect((await page.request.post(api+"/sketch",{headers:{origin},data})).status()).toBe(403);
    const title="Antes de viajar en auto";
    const body="Tres pasos para preparar tu próxima salida a la ruta.";
    const visual="Auto de frente sobre una ruta al amanecer. Dejar aire sobre el camino para el título.\nMostrar el vehículo y el paisaje en dos mitades. Usar un encuadre abierto, sin tapar las señales y sin agregar marcas en la escena.";
    let calls=0;
    await page.route(api,async route=>{
      if(route.request().method()!=="GET")return route.continue();
      const response=await route.fetch();
      await route.fulfill({response,json:{...await response.json(),sketchAi:true,attempts:3}});
    });
    await page.route(api+"/sketch",async route=>{
      const input=sketchRequest.parse(route.request().postDataJSON());
      expect(input.frames[0]).toMatchObject({title,text:body,visual,layout:"hero"});
      expect(input.frames).toHaveLength(4);
      expect(input.frames[2].text).toBe("Planificá dos descansos en el camino.");
      const prompt=sketchPrompt(input,seed.document,account.slug);
      expect(JSON.parse(prompt.user).cuadros[0].visual).toBe(visual);
      expect(prompt.user).not.toContain("LinkedIn");
      if(++calls===1)return route.fulfill({status:503,json:{message:"Servicio en pausa",remaining:2}});
      const frames=sketchResult({frames:input.frames.map((f,i)=>({
        index:i+1,layout:["poster","headline","badge","sequence"][i],motif:f.motif,
      }))},input);
      const meta={runId:"qa-"+calls,provider:"anthropic",model:"simulado",at:new Date().toISOString(),durationMs:10,loggedOnServer:true};
      return route.fulfill({json:{result:{frames,notes:""},meta,remaining:3-calls}});
    });
    await page.setViewportSize({width:1750,height:1300});
    await page.goto(REQUIRED+"/v2/clientes/"+account.slug+"/contenido?seccion=calendario&pieza="+examplePiece);
    const open=page.getByRole("button",{name:"Editar boceto"});
    await open.click();
    const card=page.getByRole("region",{name:"Boceto preliminar"});
    const channels=page.getByRole("group",{name:"Canales de publicación"});
    const linkedin=channels.getByRole("button",{name:/LinkedIn/});
    const tiles=card.getByRole("button",{name:/Ver lámina/});
    await expect(tiles).toHaveCount(4);
    const first=card.locator('[data-sketch="true"]');
    await expect(first.getByLabel("Título",{exact:true})).toBeFocused();
    await expect(card.locator("[data-layout]:not([data-small])")).toHaveCount(1);
    await expect(page.getByText(/Estructura del boceto|Historial completo y uso de IA|Materiales vinculados/)).toHaveCount(0);
    await expect(page.locator('[data-tool="wireframe"]')).toHaveCount(0);
    const titleField=first.getByLabel("Título",{exact:true});
    const textField=first.getByLabel("Texto",{exact:true});
    const indication=card.getByLabel("Indicación visual");
    const layout=card.getByRole("combobox");
    const generate=card.getByRole("button",{name:"Regenerar boceto con IA"});
    const noClipping=async()=>{
      await expect.poll(()=>card.locator("textarea").evaluateAll(fields=>fields.filter(
        f=>f.scrollHeight>f.clientHeight+1||f.scrollWidth>f.clientWidth+1
      ).map(f=>f.getAttribute("aria-label")))).toEqual([]);
    };
    await titleField.fill(title);
    await textField.fill(body);
    await indication.fill(visual);
    await expect(layout).toHaveValue("hero");
    await expect(linkedin).toBeDisabled();
    await expect(page.getByLabel("Formato de Instagram")).toBeDisabled();
    await tiles.nth(2).click();
    await expect(titleField).not.toHaveValue(title);
    await textField.fill("Planificá dos descansos en el camino.");
    await tiles.first().click();
    await expect(titleField).toHaveValue(title);
    await expect(indication).toHaveValue(visual);
    expect(calls).toBe(0);
    await noClipping();
    await expect(generate).toBeEnabled();
    await page.setViewportSize({width:1700,height:1270});
    await page.getByRole("region",{name:"Vista previa",exact:true}).screenshot({path:info.outputPath("edicion-en-carrusel.png")});
    await generate.click();
    await expect(card.getByRole("alert")).toHaveText("Servicio en pausa");
    await expect(indication).toHaveValue(visual);
    await generate.click();
    await expect(layout).toHaveValue("poster");
    await card.getByRole("button",{name:"Deshacer propuesta"}).click();
    await expect(layout).toHaveValue("hero");
    await expect(titleField).toHaveValue(title);
    await generate.click();
    await expect(layout).toHaveValue("poster");
    await expect(textField).toHaveValue(body);
    await noClipping();
    await card.screenshot({path:info.outputPath("boceto.png")});
    await page.setViewportSize({width:390,height:844});
    await noClipping();
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await card.screenshot({path:info.outputPath("boceto-390.png")});
    expect(calls).toBe(3);
    const saving=page.waitForResponse(r=>r.url()===api&&r.request().method()==="PUT");
    await card.getByRole("button",{name:"Guardar boceto"}).click();
    expect((await saving).status()).toBe(200);
    const latest=(await (await page.request.get(api)).json()).document;
    const savedPiece=records(latest,piecesKey).find(p=>p.id===piece.id)!;
    expect(JSON.parse(savedPiece.values.aiRuns)).toContainEqual(expect.objectContaining({id:"qa-3",action:"wireframe",applied:true}));
    await page.reload();
    await open.click();
    await expect(layout).toHaveValue("poster");
    await expect(indication).toHaveValue(visual);
    await expect(titleField).toHaveValue(title);
    await tiles.nth(2).click();
    await expect(textField).toHaveValue("Planificá dos descansos en el camino.");
    await linkedin.click();
    await expect(tiles).toHaveCount(0);
    await expect(titleField).toHaveValue("Preparativos para viajes de trabajo en auto");
    await noClipping();
  }finally{Object.assign(tables,old);}
});

test("Originales · selección privada por lámina, persistencia, otro usuario y bloqueo de escritura sin permiso",async({page,context,browser},info)=>{
  const {exampleState,exampleSlug,examplePiece}=await import("../lib/content-workspace/axis-example");
  const base=exampleState();
  const seed=JSON.parse(JSON.stringify(base).replaceAll(exampleSlug,account.slug)) as typeof base;
  const old={...tables};
  const url=REQUIRED+"/v2/clientes/"+account.slug+"/contenido?seccion=calendario&pieza="+examplePiece;
  const api=REQUIRED+"/api/content-workspace/"+account.slug+"/originals";
  const scope={organization_id:account.organization_id,client_id:account.id,revision:1};
  tables.client_discoveries=[{...scope,payload:{workspaceV1:{"knowledge:v1":seed.knowledge}}}];
  tables.content_workspaces=[{...scope,document:seed.document}];
  tables.knowledge_sources=[];
  const peer=await browser.newContext();
  try{
    await signIn(context,trialAdmin);
    const file={name:"prueba.png",mimeType:"image/png",buffer:Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aXcAAAAASUVORK5CYII=","base64")};
    const metadata={piece:examplePiece,channel:"Instagram",format:"Carrusel"};
    const data={action:"prepare",...metadata,start:1,revision:1,files:[{type:file.mimeType,size:file.buffer.length}]};
    const headers={origin:REQUIRED};
    expect((await page.request.post(api,{headers:{origin:"https://other.example"},data})).status()).toBe(403);
    expect((await page.request.post(api,{headers,data:{...data,piece:"ajena"}})).status()).toBe(404);
    expect((await page.request.post(api,{headers,data:{...data,revision:0}})).status()).toBe(409);
    expect((await page.request.post(api,{headers,data:{...data,start:10}})).status()).toBe(404);
    await page.setViewportSize({width:1470,height:1120});
    await page.goto(url);
    const gallery=page.getByRole("article",{name:"Vista previa en Instagram"});
    const original=gallery.getByRole("button",{name:"Original",exact:true});
    const timeline=page.getByRole("complementary",{name:"Validación"});
    await expect(timeline.locator("li[data-status]")).toHaveCount(8);
    await expect(original).toBeEnabled();
    await gallery.getByRole("button",{name:"Ver lámina 2"}).click();
    const pick=page.waitForEvent("filechooser");
    await original.click();
    await (await pick).setFiles([file,{...file,name:"tercera.png"}]);
    await expect(gallery.getByText(/Original guardado/)).toBeVisible();
    await expect(original).toHaveAttribute("aria-pressed","true");
    expect(tables.content_workspaces[0].revision).toBe(2);
    await gallery.getByRole("button",{name:"Boceto",exact:true}).click();
    await expect(original).toHaveAttribute("aria-pressed","false");
    await original.click();
    await expect(gallery.getByRole("img",{name:/· 2$/})).toBeVisible();
    await gallery.getByRole("button",{name:"Ver lámina 1"}).click();
    await expect(original).toHaveAttribute("aria-pressed","false");
    await gallery.getByRole("button",{name:"Ver lámina 3"}).click();
    await expect(original).toHaveAttribute("aria-pressed","true");
    await gallery.getByRole("button",{name:"Editar boceto"}).click();
    const editor=page.getByRole("region",{name:"Boceto preliminar"});
    await expect(editor.getByLabel("Título",{exact:true})).toBeFocused();
    await expect(editor.getByRole("button",{name:"Ver lámina 3"})).toHaveAttribute("aria-pressed","true");
    await editor.getByLabel("Indicación visual").fill("Resaltar un mapa y dos paradas.");
    await original.click();
    await expect(gallery.getByRole("img",{name:/· 3$/})).toBeVisible();
    await gallery.getByRole("button",{name:"Boceto",exact:true}).click();
    await expect(editor.getByLabel("Indicación visual")).toHaveValue("Resaltar un mapa y dos paradas.");
    await editor.getByRole("button",{name:"Guardar boceto"}).click();
    await expect.poll(()=>tables.content_workspaces[0].revision).toBe(3);
    await page.reload();
    await gallery.getByRole("button",{name:"Ver lámina 2"}).click();
    await expect(gallery.getByText(/Original guardado/)).toBeVisible();
    await gallery.screenshot({path:info.outputPath("original.png")});
    await timeline.screenshot({path:info.outputPath("validacion.png")});
    const other=await page.request.post(api,{headers,data:{...metadata,action:"list",channel:"LinkedIn",format:"Publicación"}});
    expect(await other.json()).toEqual({items:[]});
    await signIn(peer,reader);
    const coworker=await peer.newPage();
    expect((await coworker.request.post(api,{headers,data:{...data,revision:3}})).status()).toBe(403);
    await coworker.setViewportSize({width:390,height:844});
    await coworker.goto(url);
    const shared=coworker.getByRole("article",{name:"Vista previa en Instagram"});
    await shared.getByRole("button",{name:"Ver lámina 2"}).click();
    await expect(shared.getByRole("img",{name:/· 2$/})).toBeVisible();
    await expect.poll(()=>shared.locator("img[alt^='Pieza de']").evaluateAll(imgs=>imgs.map(x=>(x as HTMLImageElement).naturalWidth))).toEqual([1]);
    await expect(shared.locator("input[type=file]")).toHaveCount(0);
    await shared.getByRole("button",{name:"Boceto",exact:true}).click();
    await shared.getByRole("button",{name:"Ver lámina 3"}).click();
    await expect(shared).toContainText("Resaltar un mapa y dos paradas.");
    await expect(shared.locator("textarea")).toHaveCount(0);
    await expect(shared.getByRole("button",{name:/Editar boceto|boceto con IA/i})).toHaveCount(0);
    await expect(coworker.getByRole("complementary",{name:"Validación"}).locator("li[data-status]")).toHaveCount(8);
    await expect.poll(()=>coworker.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  }finally{await peer.close();Object.assign(tables,old);}
});

test("Producción mensual · PM, CM y Diseño operan el circuito completo y el cliente no recibe el brief",async({page,context},info)=>{
  test.setTimeout(135000);
  const backup=structuredClone(tables);
  const slug=account.slug, root=REQUIRED+"/v2/clientes/"+slug+"/contenido",api=REQUIRED+"/api/content-workspace/"+slug;
  const now="2026-12-28T14:00:00Z";
  const eje={id:"EJE-TELAR",module:"contenidos",client:slug,collection:"ejes",source:"manual",createdAt:now,updatedAt:now,user:"Ana Pérez",values:{estado:"Activo",nombre:"Textiles"},history:[]};
  tables.content_workspaces=[{client_id:account.id,organization_id:account.organization_id,revision:1,document:{"module:contenidos:ejes":[eje]}}];
  tables.client_discoveries=[];tables.knowledge_sources=[];
  const planning=root+"?mes=2027-02";
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  const login=async(token:string,url:string)=>{
    await signIn(context,token);
    await page.goto(url);
    await expect(page.getByRole("status").filter({hasText:"Sincronizado"}).first()).toBeVisible();
  };
  const get=async()=>await (await page.request.get(api)).json();
  const piece=async()=> (await get()).document["module:contenidos:piezas"]?.[0];
  const attention=async()=> (await (await page.request.get(REQUIRED+"/api/content-attention")).json()).items as {title:string;help:string}[];
  const change=async(label:string)=>{
    const response=page.waitForResponse(r=>r.url()===api&&r.request().method()==="PUT",{timeout:15000});
    await button(label).click();
    expect((await response).status(),label).toBe(200);
    await expect(page.getByRole("status").filter({hasText:"Sincronizado"}).first()).toBeVisible();
  };
  const put=async(key:string,value:unknown)=>page.request.put(api,{headers:{origin:REQUIRED},data:{revision:(await get()).revision,changes:{[key]:value}}});
  const calendar="module:contenidos:calendarios",key="module:contenidos:piezas";
  const stage=page.getByRole("region",{name:"Proceso de producción"});
  try{
    await login("pmTest",planning);
    await expect(button("Nuevo contenido")).toBeDisabled();
    await page.getByLabel("Vencimiento del calendario").fill("2027-01-25");
    await change("Crear calendario");
    expect(await attention()).toHaveLength(0);
    const initial=(await get()).document[calendar][0];
    expect((await put(calendar,[{...initial,values:{...initial.values,estado:"Aprobado"}}])).status()).toBe(422);
    await login("cmTest",planning);
    await expect(button("Crear calendario")).toHaveCount(0);
    await expect(button("Nuevo contenido")).toBeDisabled();
    expect(await attention()).toHaveLength(1);
    await page.getByLabel("Temas y descripción").fill("Textiles · El origen de la fibra.");
    await change("Listo para presentar");
    await button("Cliente pidió ajustes").click();
    await page.getByLabel("Ajustes del cliente").fill("Agregar una nota sobre el taller");
    await change("Volver a temas");
    await page.getByLabel("Temas y descripción").fill("Textiles · El origen de la fibra y el taller.");
    await change("Listo para presentar");
    await change("Cliente aprobó el mes");
    await page.setViewportSize({width:390,height:844});
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.getByRole("region",{name:"Calendario del mes"}).screenshot({path:info.outputPath("mes-movil.png")});
    await page.setViewportSize({width:1440,height:960});
    await button("Crear contenido el 2027-02-20").click();
    const modal=page.getByRole("dialog",{name:"Nuevo contenido"});
    await modal.getByLabel("Título *").fill("Tejidos del taller");
    await modal.getByLabel("Eje temático").selectOption({label:"Textiles"});
    await modal.getByLabel("Idea o concepto").fill("El proceso de tejido");
    await modal.getByRole("checkbox",{name:"LinkedIn"}).check();
    await modal.locator("#piece-format-LinkedIn").selectOption("Publicación");
    await change("Crear contenido");
    const original=await piece();
    expect(original.values.calendario).toBe("MES-2027-02");
    const workflow=(await get()).document.workflow;
    const linked=workflow.tasks.find((t:{id:string})=>t.id===original.values.tareaId);
    expect(linked.workflow.stage).toBe("Borrador");
    expect((await put("workflow",{...workflow,tasks:[]})).status()).toBe(422);
    expect((await put("workflow",{...workflow,tasks:[{...linked,status:"Hecho",completedAt:now}]})).status()).toBe(422);
    const url=root+"?pieza="+original.id;
    expect(await attention()).toHaveLength(0);
    await stage.getByLabel("Nota interna").fill("Confirmar el material.");
    await change("Falta información del cliente");
    expect((await piece()).values.infoHasta).toMatch(/^\d{4}-/);
    await stage.getByLabel("Información recibida").fill("El material es algodón.");
    await change("Registrar información recibida");
    await page.getByLabel("Copy del contenido").fill("Conocé cómo preparamos la fibra de algodón en nuestro taller.");
    await change("Guardar cambios");
    const receipt=page.waitForResponse(r=>r.url()===api&&r.request().method()==="PUT");
    await button("Enviar a revisión interna").click();
    expect((await receipt).status()).toBe(200);
    if((await piece()).values.estado==="Borrador")await change("Confirmar envío al gestor");
    expect((await piece()).values.estado).toBe("Revisión interna de producción");
    await login("pmTest",url);
    expect(await attention()).toHaveLength(1);
    await page.getByLabel("Inicio máximo").fill("2027-02-10");
    await page.getByLabel("Final máximo").fill("2027-02-15");
    await change("Guardar plazos");
    await change("Aprobar y pasar al CM");
    await login("cmTest",url);
    expect(await attention()).toHaveLength(1);
    await change("Cliente aprobó el borrador");
    await stage.getByLabel("Indicaciones internas").fill("PRIVADO · foto cenital");
    await stage.getByLabel("Referencias creativas").fill("Muestra del telar");
    await change("Guardar brief");
    await change("Pasar a producción");
    await login("designTest",url);
    expect(await attention()).toHaveLength(1);
    await expect(page.getByLabel("Copy del contenido")).toHaveCount(0);
    const production=await piece();
    expect((await put(key,[{...production,values:{...production.values,preIndicaciones:"falso"}}])).status()).toBe(422);
    expect((await page.request.post(api+"/assist",{headers:{origin:REQUIRED},data:{revision:(await get()).revision,id:production.id,task:"note",notes:"",guidelines:false}})).status()).toBe(403);
    await stage.getByLabel("Enlace a la pieza").fill("https://example.org/diseno-1");
    await change("Entregar a revisión interna");
    await login("pmTest",url);
    expect(await attention()).toHaveLength(1);
    await expect(button("Validar y pasar a revisión del cliente")).toHaveCount(0);
    await login("cmTest",url);
    expect(await attention()).toHaveLength(1);
    await stage.getByLabel("Nota interna").fill("Subir el contraste.");
    await change("Pedir ajustes");
    await login("designTest",url);
    await expect(stage).toContainText("Subir el contraste.");
    await stage.getByLabel("Enlace a la pieza").fill("https://example.org/diseno-2");
    await change("Reenviar a revisión");
    await login("cmTest",url);
    await expect(stage.getByRole("listitem")).toHaveCount(8);
    await page.setViewportSize({width:390,height:844});
    await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await stage.screenshot({path:info.outputPath("validacion.png")});
    await change("Validar y pasar a revisión del cliente");
    expect((await piece()).values.clientSnapshot).not.toContain("PRIVADO");
    expect(await attention()).toHaveLength(0);
    await change("Cliente aprobó en Metricool");
    await stage.getByLabel("Hora programada").fill("10:30");
    await change("Registrar como programado");
    await page.reload();
    await expect(stage).toContainText("Ciclo cerrado");
    expect((await piece()).values).toMatchObject({estado:"Programado",version:"v2",hora:"10:30"});
    expect(await attention()).toHaveLength(0);
    await signIn(context,"clientTest");
    expect((await page.request.get(api)).status()).toBe(403);
    expect((await page.request.get(REQUIRED+"/api/content-attention")).status()).toBe(200);
  }finally{Object.assign(tables,backup);}
});

test("Roles de producción · solo admin asigna editores y la propuesta de IA no pasa de etapa sola",async({page,context})=>{
  const backup=structuredClone(tables);
  tables.content_workspaces=[];tables.client_discoveries=[];tables.knowledge_sources=[];
  const root=REQUIRED+"/v2/clientes/"+account.slug+"/contenido?mes=2027-03";
  const api=REQUIRED+"/api/content-workspace/"+account.slug,url=api+"/team";
  const view=async()=>await (await page.request.get(api)).json();
  const assign=(revision:number,user:string,role:string|null)=>page.request.put(url,{headers:{origin:REQUIRED},data:{revision,user,role}});
  try{
    await signIn(context,"teamAdmin");
    await page.goto(root);
    await page.getByText("Roles y permisos",{exact:true}).click();
    await page.getByRole("button",{name:"Asignar roles de producción"}).click();
    await page.getByLabel("Rol de Clara").selectOption("pm");
    await page.getByRole("button",{name:"Guardar rol"}).click();
    await expect(page.getByText(/Rol actualizado/)).toBeVisible();
    expect((await assign(1,"61471a54-858a-4680-8471-97df6902e31e","pm")).status()).toBe(403);
    expect((await assign(0,productionEditor,null)).status()).toBe(409);
    expect((await assign(1,productionEditor,"admin")).status()).toBe(400);

    await signIn(context,"teamEditor");
    await page.goto(root);
    expect((await page.request.get(url)).status()).toBe(403);
    expect((await assign(1,productionEditor,"content")).status()).toBe(403);
    expect((await view()).productionRole).toBe("pm");
    await page.getByLabel("Vencimiento del calendario").fill("2027-02-22");
    const saved=page.waitForResponse(r=>r.url()===api&&r.request().method()==="PUT");
    await page.getByRole("button",{name:"Crear calendario"}).click();
    expect((await saved).status()).toBe(200);
    await signIn(context,"teamAdmin");
    expect((await assign((await view()).revision,productionEditor,null)).status()).toBe(200);

    await signIn(context,"teamEditor");
    const before=await view();
    expect(before.productionRole).toBe("content");
    await page.route(api,async r=>{
      if(r.request().method()!=="GET")return r.continue();
      const response=await r.fetch();
      await r.fulfill({response,json:{...await response.json(),productionAi:true,attempts:1}});
    });
    await page.route(api+"/assist",async r=>{
      expect(r.request().postDataJSON()).toMatchObject({id:"MES-2027-03",task:"topics",revision:before.revision});
      await r.fulfill({json:{remaining:0,result:{texto:"Una propuesta"}}});
    });
    await page.goto(root);
    await page.getByRole("button",{name:"Proponer temas con IA"}).click();
    await page.getByRole("button",{name:"Generar propuesta"}).click();
    await expect(page.getByLabel("Propuesta de IA")).toHaveValue("Una propuesta");
    await page.getByLabel("Propuesta de IA").fill("Mi edición");
    await page.getByRole("button",{name:"Usar propuesta"}).click();
    await expect(page.getByLabel("Temas y descripción")).toHaveValue("Mi edición");
    expect((await view()).revision).toBe(before.revision);
    await page.getByRole("button",{name:"Listo para presentar"}).click();
    await expect.poll(async()=>(await view()).document["module:contenidos:calendarios"][0].values.temas).toBe("Mi edición");
  }finally{Object.assign(tables,backup);}
});
