"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Suspense, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { ContentAttention,useContentAttention } from "./content-attention";
import { PlatformIdeaCapture } from "./modules/idea-capture";
import { ScrollRestorer } from "./navigation/back";
import { ThemeSync, ThemeToggle } from "../components/theme-toggle";
import { osAreas, osSettingsItems, type OsNavArea } from "../navigation";
import { AvansIcon, AvansIsotipo, AvansWordmark } from "./brand";
import { Glyph } from "./glyphs";
import { CURRENT_USER, osClients, osProjects, serviceLabel } from "./os-data";
import { useOsStore } from "./os-store";
import { PREVIEW_ROLES, previewActor } from "./preview-roles";
import { REMINDERS_NOTE, upcomingNotifications } from "./workflow-tasks";
import { OSToastViewport } from "./overlays";
import { myApprovals, pendingApprovals } from "./selectors";
import { cx, OSRestricted, buttonClass } from "./ui";
import s from "./os.module.css";

export type Crumb = { label: string; href?: string };
const RESTRICTED_FOR_OPERATIVE = new Set(["finanzas", "gerencia"]);

function useOutsideClose(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    function onPointer(event: PointerEvent) { if (ref.current && !ref.current.contains(event.target as Node)) close(); }
    function onKey(event: KeyboardEvent) { if (event.key === "Escape") close(); }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onPointer); document.removeEventListener("keydown", onKey); };
  }, [open, close]);
  return ref;
}

function SidebarArea({ area, active, root, approvals, onNavigate }: { area: OsNavArea; active: string; root: string; approvals: number; onNavigate: () => void }) {
  const isActiveArea = root === area.slug;
  const [open, setOpen] = useState(isActiveArea || area.slug === "operaciones");
  const listId = useId();
  // Áreas sin «Vista general» (Operaciones): el encabezado navega directo a su vista y la lista queda abierta.
  const direct = area.overview === false;
  return (
    <div className={cx(s.group, isActiveArea && s.groupActive)}>
      {direct ? (
        <Link href={area.href} className={s.groupBtn} title={area.label} onClick={onNavigate}>
          <AvansIcon name={area.icon} size={20} />
          <span className={s.groupLabel}>{area.label}</span>
        </Link>
      ) : (
        <button type="button" className={s.groupBtn} aria-expanded={open} aria-controls={listId} onClick={() => setOpen(value => !value)} title={area.label}>
          <AvansIcon name={area.icon} size={20} />
          <span className={s.groupLabel}>{area.label}</span>
          {area.restricted ? <span className={s.lockIcon}><Glyph name="lock" size={14} label="Acceso según rol" /></span> : null}
          <span className={cx(s.chev, open && s.chevOpen)}><Glyph name="chevron-right" size={14} /></span>
        </button>
      )}
      {open || direct ? (
        <ul className={s.subList} id={listId}>
          {direct ? null : <li><Link href={area.href} className={cx(s.subLink, active === area.slug && s.subActive)} aria-current={active === area.slug ? "page" : undefined} onClick={onNavigate}><span className={s.subLabel}>Vista general</span></Link></li>}
          {area.items.map(item => {
            const current = item.slug !== undefined && item.slug !== area.slug && item.slug === active;
            const badge = item.badge === "approvals" && approvals > 0 ? approvals : null;
            return (
              <li key={item.href}>
                <Link href={item.href} className={cx(s.subLink, current && s.subActive)} aria-current={current ? "page" : undefined} onClick={onNavigate}>
                  <span className={s.subLabel}>{item.label}</span>
                  {badge ? <span className={s.countBadge} aria-label={`${badge} pendientes`}>{badge}</span> : null}
                </Link>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

function GlobalSearch() {
  const { tasks } = useOsStore();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const wrapRef = useOutsideClose(open, () => setOpen(false));
  const listId = useId();

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") { event.preventDefault(); inputRef.current?.focus(); setOpen(true); }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const results = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("es");
    if (!q) return [];
    const match = (text: string) => text.toLocaleLowerCase("es").includes(q);
    const modules = [...osAreas.flatMap(area => [{ label: area.label, href: area.href, type: "Área" }, ...area.items.map(item => ({ label: item.label, href: item.href, type: area.label }))]), ...osSettingsItems.map(item => ({ label: item.label, href: item.href, type: "Configuración" }))];
    return [
      ...osClients.filter(client => match(`${client.name} ${client.owner} ${client.services.map(serviceLabel).join(" ")}`)).map(client => ({ label: client.name, href: `/v2/clientes/${client.slug}`, type: "Cliente" })),
      ...osProjects.filter(project => match(project.name)).map(project => ({ label: project.name, href: `/v2/proyectos/${project.slug}`, type: "Proyecto" })),
      ...tasks.filter(item => match(`${item.id} ${item.title} ${item.owner}`)).map(item => ({ label: `${item.id} ${item.title}`, href: `/v2/proyectos/${item.projectSlug}?task=${item.id}`, type: "Tarea" })),
      ...modules.filter(item => match(item.label)),
    ].slice(0, 8);
  }, [query, tasks]);

  function go(href: string) { setOpen(false); setQuery(""); router.push(href); }

  return (
    <div className={s.search} ref={wrapRef}>
      <form role="search" className={s.searchBox} onSubmit={event => { event.preventDefault(); if (results[cursor]) go(results[cursor].href); }}>
        <Glyph name="search" size={16} />
        <label htmlFor="os-global-search" className={s.srOnly}>Buscar en Avans OS</label>
        <input
          ref={inputRef}
          id="os-global-search"
          type="search"
          autoComplete="off"
          placeholder="Buscar clientes, proyectos, tareas, módulos…"
          value={query}
          role="combobox"
          aria-expanded={open && query.trim().length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          onFocus={() => setOpen(true)}
          onChange={event => { setQuery(event.target.value); setCursor(0); setOpen(true); }}
          onKeyDown={event => {
            if (event.key === "ArrowDown") { event.preventDefault(); setCursor(value => Math.min(value + 1, Math.max(results.length - 1, 0))); }
            if (event.key === "ArrowUp") { event.preventDefault(); setCursor(value => Math.max(value - 1, 0)); }
          }}
        />
        <span className={s.kbd} aria-hidden="true">Ctrl K</span>
      </form>
      {open && query.trim() ? (
        <ul className={s.searchResults} id={listId} role="listbox" aria-label="Resultados">
          {results.length ? results.map((result, index) => (
            <li key={result.href + result.label} role="option" aria-selected={index === cursor}>
              <a href={result.href} onClick={event => { event.preventDefault(); go(result.href); }}>
                <span>{result.label}</span><small>{result.type}</small>
              </a>
            </li>
          )) : <li className={s.searchEmpty}>Sin resultados para «{query.trim()}». Probá con un cliente, proyecto o ID de tarea.</li>}
        </ul>
      ) : null}
    </div>
  );
}

function Notifications() {
  const { notifications: saved, role, tasks, localHydrated, markNotificationRead } = useOsStore();
  const [now, setNow] = useState(() => new Date().toISOString());
  useEffect(() => { const timer = setInterval(() => setNow(new Date().toISOString()), 60000); return () => clearInterval(timer); }, []);
  // Avisos guardados (asignaciones y cambios) + recordatorios de vencimiento calculados ahora. Un id = un aviso: recargar no duplica.
  const generated = localHydrated ? [...saved, ...upcomingNotifications(tasks, now).filter((item) => !saved.some((other) => other.id === item.id))]
    .filter((item, index, list) => list.findIndex((other) => other.id === item.id) === index)
    .filter((item) => role === "admin" || item.recipient === previewActor(role))
    .sort((a, b) => Number(Boolean(a.readAt)) - Number(Boolean(b.readAt)) || b.at.localeCompare(a.at)) : [];
  const unread = generated.filter((item) => !item.readAt).length;
  const notifications = generated.length ? generated.map((item) => ({ id: item.id, text: item.title, href: item.href, when: new Date(item.at).toLocaleString("es-AR"), strong: item.readAt ? "Leída ·" : "", read: Boolean(item.readAt) })) : [];
  const [open, setOpen] = useState(false);
  const ref = useOutsideClose(open, () => setOpen(false));
  return (
    <div className={s.popWrap} ref={ref}>
      <button type="button" className={s.iconBtn} aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(value => !value)} aria-label={`Notificaciones, ${unread} sin leer`}>
        <Glyph name="bell" size={18} strokeWidth={2} />
        <span className={s.bellCount} aria-hidden="true">{unread}</span>
      </button>
      {open ? (
        <div className={s.popover} role="dialog" aria-label="Notificaciones">
          <div className={s.popHead}><span>Notificaciones</span><button type="button" className={buttonClass("ghost")} onClick={() => setOpen(false)}>Cerrar</button></div>
          <ul className={s.popList}>
            {!notifications.length ? <li>Sin notificaciones para tu perfil.</li> : null}
            {notifications.map(item => (
              <li key={item.id}><Link href={item.href} onClick={() => { markNotificationRead(item.id); setOpen(false); }}>{item.strong ? <strong>{item.strong} </strong> : null}{item.text}<small>{item.when}</small></Link></li>
            ))}
          </ul>
          <p className={s.popNote}>{REMINDERS_NOTE}</p>
          <Link className={s.popFoot} href="/v2/mis-tareas" onClick={() => setOpen(false)}>Ver mis tareas</Link>
          <Link className={s.popFoot} href="/v2/inbox" onClick={() => setOpen(false)}>Abrir bandeja de excepciones</Link>
        </div>
      ) : null}
    </div>
  );
}

/** Sesión real: identidad y rol del servidor, sin selector de rol simulado. */
function SessionMenu({ identity }: { identity: NonNullable<ReturnType<typeof useOsStore>["identity"]> }) {
  const [open, setOpen] = useState(false);
  const ref = useOutsideClose(open, () => setOpen(false));
  return (
    <div className={s.popWrap} ref={ref}>
      <button type="button" className={s.profileBtn} aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(value => !value)} aria-label={`Perfil: ${identity.name}, ${identity.roleLabel}`}>
        <span className={cx(s.avatar, s.avatarMd, s.avatarDark)} aria-hidden="true">{identity.initials}</span>
        <span className={s.profileText}><strong>{identity.name}</strong><span>{identity.roleLabel}</span></span>
      </button>
      {open ? (
        <div className={s.popover} role="dialog" aria-label="Perfil y sesión">
          <div className={s.menuSection}>
            <strong>{identity.email}</strong>
            <p>Rol: {identity.roleLabel}. Los permisos los aplica el servidor según tus asignaciones por cliente y módulo.</p>
          </div>
          <div className={s.menuSection}>
            <ThemeToggle className={s.themeBtn} />
          </div>
          <div className={s.menuSection}>
            <form method="post" action="/auth/signout">
              <button type="submit" className={buttonClass("secondary", true)}>Cerrar sesión</button>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ProfileMenu() {
  const { identity } = useOsStore();
  if (identity) return <SessionMenu identity={identity} />;
  return <PreviewProfileMenu />;
}

function PreviewProfileMenu() {
  const { role, setRole } = useOsStore();
  const [open, setOpen] = useState(false);
  const ref = useOutsideClose(open, () => setOpen(false));
  const roleLabel = PREVIEW_ROLES.find((item) => item.id === role)?.label || "Vista previa";
  return (
    <div className={s.popWrap} ref={ref}>
      <button type="button" className={s.profileBtn} aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(value => !value)} aria-label={`Perfil: ${CURRENT_USER.name}, ${roleLabel}`}>
        <span className={cx(s.avatar, s.avatarMd, s.avatarDark)} aria-hidden="true">{CURRENT_USER.initials}</span>
        <span className={s.profileText}><strong>{CURRENT_USER.name}</strong><span>{roleLabel}</span></span>
      </button>
      {open ? (
        <div className={s.popover} role="dialog" aria-label="Perfil y preferencias">
          <div className={s.menuSection}>
            <strong>Vista previa de rol</strong>
            <div className={s.segmented} style={{ flexWrap: "wrap" }} role="group" aria-label="Rol simulado">
              {PREVIEW_ROLES.map((item) => <button key={item.id} type="button" aria-pressed={role === item.id} onClick={() => setRole(item.id)}>{item.label}</button>)}
            </div>
            <p>Simulación visual de permisos. El control real se resolverá en el servidor cuando exista autenticación.</p>
          </div>
          <div className={s.menuSection}>
            <ThemeToggle className={s.themeBtn} />
          </div>
          <div className={s.menuSection}>
            <p>Acceso previsto con Google @avans.agency. El inicio de sesión todavía no está implementado.</p>
            <Link className={s.link} href="/v2/configuracion" onClick={() => setOpen(false)}>Configuración</Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}

const liveAreas:OsNavArea[]=osAreas.map(a=>a.slug!=="operaciones"?{...a,label:a.label+" · Demo"}:({...a,items:[
   ...a.items,{label:"Mis tareas",slug:"mis-tareas",href:"/v2/mis-tareas"},{label:"Aprobaciones",slug:"aprobaciones",href:"/v2/aprobaciones"}
]}));
function MobileSheet({ onClose, active }: { onClose: () => void; active: string }) {
  const {identity}=useOsStore();
  useEffect(() => {
    function onKey(event: KeyboardEvent) { if (event.key === "Escape") onClose(); }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <>
      <div className={s.sheetVeil} onClick={onClose} aria-hidden="true" />
      <div className={s.sheet} role="dialog" aria-modal="true" aria-label="Menú">
        <div className={s.sheetHead}><span>Menú</span><button type="button" className={s.closeBtn} onClick={onClose} aria-label="Cerrar menú" autoFocus><Glyph name="close" size={16} /></button></div>
        {(identity?liveAreas:osAreas).map(area => (
          <details key={area.slug}>
            <summary><AvansIcon name={area.icon} size={20} /><span>{area.label}</span>{area.restricted ? <Glyph name="lock" size={14} label="Acceso según rol" /> : null}<span className={s.chev} style={{ flex: "none" }}><Glyph name="chevron-right" size={14} /></span></summary>
            <ul>
              {area.overview === false ? null : <li><Link href={area.href} onClick={onClose}>Vista general</Link></li>}
              {area.items.map(item => <li key={item.href}><Link href={item.href} onClick={onClose} aria-current={item.slug === active ? "page" : undefined}>{item.label}</Link></li>)}
            </ul>
          </details>
        ))}
        <Link className={s.sheetLink} href="/v2/configuracion" onClick={onClose}><AvansIcon name="ajuste" size={20} />Configuración</Link>
      </div>
    </>
  );
}

export function OsShell({ active, root, title, crumbs, children }: { active: string; root: string; title: string; crumbs: Crumb[]; children: ReactNode }) {
  const desktopHeaderRef = useRef<HTMLElement>(null);
  const mobileHeaderRef = useRef<HTMLElement>(null);
  // Sticky elements below the header (document indexes) read --os-header-h,
  // because the desktop header wraps to two rows on narrower screens.
  useEffect(() => {
    const nodes = [desktopHeaderRef.current, mobileHeaderRef.current].filter((node): node is HTMLElement => !!node);
    const update = () => {
      const height = Math.max(0, ...nodes.map((node) => node.getBoundingClientRect().height));
      document.documentElement.style.setProperty("--os-header-h", `${Math.round(height)}px`);
    };
    update();
    const observer = new ResizeObserver(update);
    nodes.forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, []);

  const { tasks, role, notify, setRole, identity } = useOsStore();
  const pathname = usePathname();
  const [expanded, setExpanded] = useState(false);
  const [sheet, setSheet] = useState(false);
  const approvals = pendingApprovals(tasks).length;
  const mine = myApprovals(tasks, previewActor(role)).length;
  const attention=useContentAttention(identity?.internal ? identity.email : undefined);
  const demoArea=!!identity&&liveAreas.some(a=>a.slug===root&&a.slug!=="operaciones");
  const restricted = role !== "admin" && RESTRICTED_FOR_OPERATIVE.has(root);
  const restrictedArea = osAreas.find(area => area.slug === root)?.label ?? title;
  const bottom = [
    { href: "/v2", label: "Inicio", icon: "nucleo" as const, current: pathname === "/v2" },
    { href: "/v2/mis-tareas", label: "Mis tareas", icon: "registro" as const, current: pathname === "/v2/mis-tareas" },
    { href: "/v2/aprobaciones", label: "Aprobaciones", icon: "falla" as const, current: pathname === "/v2/aprobaciones" },
  ];

  if (role === "client" || role === "provider") {
    const clientSlug = pathname.match(/^\/v2\/clientes\/([^/]+)/)?.[1];
    return <div className={s.page}><PageRoleBoundary role={role} clientSlug={clientSlug} onReset={identity ? undefined : () => setRole("admin")} /></div>;
  }
  return (
    <div className={cx(s.shell, expanded && s.shellExpanded)}>
      <Suspense fallback={null}><ScrollRestorer /></Suspense>
      <a href="#contenido" className={s.skip}>Saltar al contenido</a>
      <nav className={s.sidebar} aria-label="Navegación principal">
        <div className={s.brand}>
          <Link href="/v2" aria-label="Avans OS — Inicio"><AvansWordmark width={104} variant="light" /></Link>
          <span className={s.brandOs}>OS</span>
          <Link href="/v2" className={s.brandIso} aria-label="Avans OS — Inicio"><AvansIsotipo size={28} /></Link>
        </div>
        <button type="button" className={s.railToggle} aria-expanded={expanded} onClick={() => setExpanded(value => !value)} aria-label={expanded ? "Contraer menú" : "Expandir menú"}>
          <Glyph name={expanded ? "chevron-left" : "menu"} size={20} />
        </button>
        <Link href="/v2" className={cx(s.navTop, root === "command-center" && s.navTopActive)} aria-current={active === "command-center" ? "page" : undefined} title="Inicio">
          <AvansIcon name="nucleo" size={20} /><span>Inicio</span>
        </Link>
        <div className={s.divider} />
        {(identity?liveAreas:osAreas).map(area => <SidebarArea key={area.slug} area={area} active={active} root={root} approvals={approvals} onNavigate={() => setExpanded(false)} />)}
        <div className={s.sidebarFoot}>
          <div className={s.divider} />
          <Link href="/v2/configuracion" className={cx(s.settingsLink, root === "configuracion" && s.settingsActive)} aria-current={active === "configuracion" ? "page" : undefined} title="Configuración">
            <AvansIcon name="ajuste" size={20} /><span>Configuración</span>
          </Link>

        </div>
      </nav>

      <div className={s.main}>
        <header className={s.header} ref={desktopHeaderRef}>
          <nav className={s.crumbs} aria-label="Ubicación">
            <ol>
              {crumbs.map((crumb, index) => {
                const last = index === crumbs.length - 1;
                return (
                  <li key={`${crumb.label}-${index}`}>
                    {last ? <span className={s.crumbCurrent} aria-current="page">{crumb.label}</span> : crumb.href ? <Link href={crumb.href}>{crumb.label}</Link> : <span className={s.cellSub}>{crumb.label}</span>}
                    {last ? null : <span className={s.crumbSep} aria-hidden="true">/</span>}
                  </li>
                );
              })}
            </ol>
          </nav>
          {identity?<form action="/v2/clientes"><input type="search" name="q" className={s.input} placeholder="Buscar cliente" aria-label="Buscar en clientes"/></form>:<GlobalSearch />}
          <div className={s.headerTools}>
            {(!identity||demoArea)&&<details className={s.mode}><summary className={s.demoBadge}>Datos de demostración</summary><p>Los ejemplos están identificados como Demo. Cada módulo indica dónde se conservan los cambios.</p></details>}
            {identity?<ContentAttention feed={attention}/>:<Notifications />}
            <ProfileMenu />
          </div>
        </header>
        <header className={s.mobileHeader} ref={mobileHeaderRef}>
          <Link href="/v2" aria-label="Avans OS — Inicio"><AvansIsotipo size={28} /></Link>
          <p className={s.mobileTitle}>{title}</p>
          {(!identity||demoArea)&&<details className={s.mode}><summary className={s.demoBadge}>Demo</summary><p>Los ejemplos están identificados como Demo. Cada módulo indica dónde se conservan los cambios.</p></details>}
          {identity?<><ContentAttention feed={attention}/><ProfileMenu/></>:<Notifications />}
        </header>

        <main id="contenido" className={s.content} tabIndex={-1}>
          {restricted ? (
            <div className={s.page}>
              <OSRestricted
                title={`No tenés acceso a ${restrictedArea}`}
                actions={<><button type="button" className={buttonClass("secondary", true)} onClick={() => notify("Pedir acceso: pendiente de implementación (requiere roles reales)")}>Pedir acceso</button><Link className={s.link} href="/v2">Volver a Inicio</Link></>}
              >
                {identity ? `Tu rol (${identity.roleLabel}) no incluye ${restrictedArea}. Pedile acceso a un administrador.` : <>Tu rol (Ejecutiva de cuentas) ve Clientes y Proyectos. {restrictedArea} es visible para Administración y Gerencia. Vista previa simulada: cambiá el rol desde tu perfil.</>}
              </OSRestricted>
            </div>
          ) : children}
        </main>
      </div>

      {!/^\/v2\/clientes\/[^/]+/.test(pathname) &&
        <PlatformIdeaCapture key={identity?.email ?? role} clients={attention.ideaClients}
          projectsUnavailable={attention.projectsUnavailable} projectSlug={pathname.match(/^\/v2\/proyectos\/([^/]+)/)?.[1]} />}
      <nav className={s.bottomNav} aria-label="Navegación móvil">
        {bottom.map(item => (
          <Link key={item.href} href={item.href} className={s.bottomItem} aria-current={item.current ? "page" : undefined}>
            <AvansIcon name={item.icon} size={22} />
            {item.label}
            {item.href === "/v2/aprobaciones" && mine ? <span className={s.srOnly}>, {mine} esperan tu aprobación</span> : null}
          </Link>
        ))}
        <button type="button" className={s.bottomItem} aria-expanded={sheet} onClick={() => setSheet(true)}><Glyph name="menu" size={22} />Menú</button>
      </nav>
      {sheet ? <MobileSheet active={active} onClose={() => setSheet(false)} /> : null}
      <OSToastViewport />
      <ThemeSync />
    </div>
  );
}

function PageRoleBoundary({ role, clientSlug, onReset }: { role: string; clientSlug?: string; onReset?: () => void }) {
  return <OSRestricted title={role === "client" ? "Espacio del cliente" : "Espacio del proveedor"} actions={<>{role === "client" && clientSlug && osClients.some((c) => c.slug === clientSlug) ? <Link className={buttonClass("primary")} href={`/v2/portal/${clientSlug}`}>Abrir portal del cliente</Link> : null}{role === "provider" ? <Link className={buttonClass("primary")} href="/v2/proveedor">Abrir mis jornadas</Link> : null}{onReset ? <button type="button" className={buttonClass("secondary")} onClick={onReset}>Volver a la vista del equipo</button> : null}</>}>{onReset ? "La gestión interna no se muestra en este perfil. Esta es una vista previa local: el rol es simulado." : "La gestión interna no se muestra con tu rol."}</OSRestricted>;
}
