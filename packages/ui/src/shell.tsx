'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createApiClient } from '@marketplace/api-client';
import { BrandLogo } from './brand';
import { Button } from './primitives';

export interface NavItem {
  href: string;
  label: string;
  /** Módulo de una fase posterior: se muestra como "Pronto" y su ruta explica el estado. */
  pending?: boolean;
}
export interface NavGroup {
  label: string;
  items: NavItem[];
}
export interface UserMenuItem {
  href: string;
  label: string;
  /** Enlace a otra aplicación (se abre en una pestaña nueva). */
  external?: boolean;
}

function BellIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      aria-hidden="true"
    >
      <path d="M6 9a6 6 0 1 1 12 0c0 4.5 1.5 6 2 6.5H4c.5-.5 2-2 2-6.5Z" strokeLinejoin="round" />
      <path d="M10 19a2 2 0 0 0 4 0" strokeLinecap="round" />
    </svg>
  );
}

/** Icono de panel lateral; la flecha indica hacia dónde se moverá el borde al pulsar. */
function SidebarToggleIcon({ collapsed }: { collapsed: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      aria-hidden="true"
    >
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <path d="M9.5 4.5v15" />
      <path
        d={collapsed ? 'm13.5 9.5 2.5 2.5-2.5 2.5' : 'm16 9.5-2.5 2.5 2.5 2.5'}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Campana de notificaciones: botón de icono con contador de no leídas. */
function NotificationsBell({ href, unread }: { href: string; unread: number }) {
  const label = unread > 0 ? `Notificaciones: ${unread} sin leer` : 'Notificaciones';
  return (
    <Link
      href={href}
      aria-label={label}
      title="Notificaciones"
      className="relative inline-flex size-10 shrink-0 items-center justify-center rounded-button border border-cloud bg-snow text-iron hover:bg-paper"
    >
      <BellIcon />
      {unread > 0 ? (
        <span
          aria-hidden="true"
          className="absolute -right-1 -top-1 inline-flex min-w-5 items-center justify-center rounded-pill bg-lime px-1.5 text-[11px] font-semibold leading-5 text-obsidian"
        >
          {unread > 99 ? '99+' : unread}
        </span>
      ) : null}
    </Link>
  );
}

/** Menú de la persona: nombre y rol, accesos a su cuenta y cerrar sesión, en un popover. */
function UserMenu({
  user,
  items,
  onLogout,
  loggingOut,
}: {
  user: { name: string; detail: string };
  items: UserMenuItem[];
  onLogout: () => void;
  loggingOut: boolean;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const initials =
    user.name
      .replace(/\(.*?\)/g, '')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join('') || '?';

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const itemClass =
    'flex min-h-10 w-full items-center rounded-button px-3 py-2 text-left text-[14px] text-iron hover:bg-paper';
  return (
    <div
      ref={root}
      className="relative"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <button
        ref={trigger}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex min-h-10 items-center gap-2 rounded-button border border-cloud bg-snow py-1 pl-1 pr-2.5 hover:bg-paper"
      >
        <span className="flex size-8 items-center justify-center rounded-pill bg-obsidian text-[12px] font-semibold text-snow">
          {initials}
        </span>
        <span className="hidden max-w-[160px] truncate text-[14px] font-medium sm:block">
          {user.name}
        </span>
        <svg
          viewBox="0 0 16 16"
          className="size-4 text-fog"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          aria-hidden="true"
        >
          <path d="M3 6l5 5 5-5" />
        </svg>
      </button>
      {open ? (
        <div
          role="menu"
          aria-label="Menú de la cuenta"
          className="absolute right-0 top-full z-40 mt-2 w-[260px] rounded-card border border-cloud bg-snow p-2"
        >
          <div className="border-b border-cloud px-3 pb-3 pt-2">
            <p className="truncate text-[14px] font-medium">{user.name}</p>
            <p className="truncate text-[12px] text-fog">{user.detail}</p>
          </div>
          {items.length > 0 ? (
            <ul className="border-b border-cloud py-1">
              {items.map((it) => (
                <li key={it.href}>
                  {it.external ? (
                    <a
                      role="menuitem"
                      href={it.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={itemClass}
                    >
                      {it.label}
                    </a>
                  ) : (
                    <Link
                      role="menuitem"
                      href={it.href}
                      onClick={() => setOpen(false)}
                      className={itemClass}
                    >
                      {it.label}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          ) : null}
          <div className="pt-1">
            <button
              type="button"
              role="menuitem"
              onClick={onLogout}
              disabled={loggingOut}
              className={`${itemClass} text-err-fg disabled:opacity-60`}
            >
              {loggingOut ? 'Cerrando sesión…' : 'Cerrar sesión'}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Shell compartido de admin y seller: sidebar 248px (colapsable a 72px en escritorio),
 * header 64px, drawer en móvil, navegación por teclado y landmarks.
 */
export function AppShell({
  app,
  brand,
  badge,
  nav,
  user,
  headerSlot,
  notifications,
  userMenu = [],
  loginPath = '/ingresar',
  children,
}: {
  app: 'seller' | 'admin';
  /** Nombre de la plataforma (texto alternativo del logo). */
  brand: string;
  /** Etiqueta junto al logo que indica el panel («Admin», «Mi negocio»). */
  badge?: string;
  nav: NavGroup[];
  user: { name: string; detail: string };
  headerSlot?: ReactNode;
  /** Campana de notificaciones (omitir si la app no las tiene). */
  notifications?: { href: string; unread: number };
  /** Accesos del popover de la persona, sobre «Cerrar sesión». */
  userMenu?: UserMenuItem[];
  loginPath?: string;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  // El drawer se cierra solo al cambiar de ruta: se guarda en qué ruta se abrió (sin setState en efectos).
  const [drawerPath, setDrawerPath] = useState<string | null>(null);
  const drawer = drawerPath === pathname;
  const setDrawer = (open: boolean) => setDrawerPath(open ? pathname : null);
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    if (!drawer) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setDrawer(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawer]);

  async function logout() {
    setLoggingOut(true);
    try {
      await createApiClient({ app }).auth.logout();
    } finally {
      router.replace(loginPath);
      router.refresh();
    }
  }

  const sidebar = (compact: boolean) => (
    <nav
      aria-label="Navegación principal"
      className="flex h-full flex-col gap-5 overflow-y-auto px-3 py-4"
    >
      {nav.map((group) => (
        <div key={group.label}>
          {!compact ? (
            <p className="px-3 pb-1 text-[11px] font-medium uppercase tracking-wide text-fog">
              {group.label}
            </p>
          ) : null}
          <ul className="space-y-0.5">
            {group.items.map((item) => {
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    aria-current={active ? 'page' : undefined}
                    title={compact ? item.label : undefined}
                    className={clsx(
                      'flex min-h-10 items-center justify-between gap-2 rounded-button px-3 py-2 text-[14px]',
                      active
                        ? 'bg-lime-wash font-medium text-obsidian'
                        : 'text-steel hover:bg-subtle hover:text-obsidian',
                    )}
                  >
                    <span className={clsx(compact && 'sr-only md:not-sr-only md:truncate')}>
                      {compact ? item.label.slice(0, 2) : item.label}
                    </span>
                    {item.pending && !compact ? (
                      <span className="rounded-badge border border-cloud px-1.5 py-0.5 text-[11px] text-fog">
                        Pronto
                      </span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );

  return (
    <div className="min-h-dvh bg-paper">
      <a
        href="#contenido"
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-button focus:bg-snow focus:px-4 focus:py-2"
      >
        Saltar al contenido
      </a>
      <aside
        className={clsx(
          'fixed inset-y-0 left-0 z-30 hidden border-r border-cloud bg-snow lg:block',
          collapsed ? 'w-[72px]' : 'w-[248px]',
        )}
      >
        <div className="flex h-16 items-center justify-between border-b border-cloud px-4">
          {!collapsed ? (
            <span className="flex min-w-0 items-center gap-2">
              <BrandLogo name={brand} className="h-6 shrink-0" />
              {badge ? (
                <span className="whitespace-nowrap rounded-badge border border-cloud px-1.5 py-0.5 text-[11px] font-medium text-steel">
                  {badge}
                </span>
              ) : null}
            </span>
          ) : (
            <BrandLogo variant="isotipo" name={brand} className="mx-auto h-9" />
          )}
        </div>
        <div className="h-[calc(100%-4rem)]">{sidebar(collapsed)}</div>
      </aside>

      {drawer ? (
        <div
          className="fixed inset-0 z-40 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menú"
        >
          <button
            type="button"
            aria-label="Cerrar menú"
            className="absolute inset-0 bg-obsidian/40"
            onClick={() => setDrawer(false)}
          />
          <aside className="absolute inset-y-0 left-0 w-[280px] max-w-[85vw] border-r border-cloud bg-snow">
            <div className="flex h-16 items-center justify-between border-b border-cloud px-4">
              <span className="flex min-w-0 items-center gap-2">
                <BrandLogo name={brand} className="h-6 shrink-0" />
                {badge ? (
                  <span className="whitespace-nowrap rounded-badge border border-cloud px-1.5 py-0.5 text-[11px] font-medium text-steel">
                    {badge}
                  </span>
                ) : null}
              </span>
              <Button variant="ghost" size="sm" onClick={() => setDrawer(false)}>
                Cerrar
              </Button>
            </div>
            {sidebar(false)}
          </aside>
        </div>
      ) : null}

      <div
        className={clsx(
          'transition-[padding] duration-150',
          collapsed ? 'lg:pl-[72px]' : 'lg:pl-[248px]',
        )}
      >
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-cloud bg-snow px-4 lg:px-6">
          <Button
            variant="secondary"
            size="sm"
            className="lg:hidden"
            onClick={() => setDrawer(true)}
            aria-expanded={drawer}
          >
            Menú
          </Button>
          <button
            type="button"
            className="hidden size-10 shrink-0 items-center justify-center rounded-button border border-cloud bg-snow text-iron hover:bg-paper lg:inline-flex"
            onClick={() => setCollapsed((c) => !c)}
            aria-pressed={collapsed}
            aria-label={collapsed ? 'Expandir menú lateral' : 'Contraer menú lateral'}
            title={collapsed ? 'Expandir menú' : 'Contraer menú'}
          >
            <SidebarToggleIcon collapsed={collapsed} />
          </button>
          <div className="min-w-0 flex-1">{headerSlot}</div>
          {notifications ? (
            <NotificationsBell href={notifications.href} unread={notifications.unread} />
          ) : null}
          <UserMenu user={user} items={userMenu} onLogout={logout} loggingOut={loggingOut} />
        </header>
        <main id="contenido" className="mx-auto w-full max-w-[1400px] px-4 py-6 lg:px-8 lg:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}
