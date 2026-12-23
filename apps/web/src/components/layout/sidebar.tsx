'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import clsx from 'clsx';
import { Bell, ChevronsLeft, ChevronsRight, Moon, Settings, Sun, X } from 'lucide-react';
import { BrandMark, useBrand } from '@/components/brand';
import { useBranch } from '@/lib/branch';
import { NAV_ITEMS, NAV_SECTIONS, isHiddenPage, navSectionFor } from '@/lib/constants';
import { useAuth } from '@/lib/auth';
import { useI18n } from '@/lib/i18n';
import { useChatUnread } from '@/lib/chat';
import { useTheme } from '@/lib/theme';
import { useApiQuery } from '@/lib/hooks';

/** href → i18n key for the sidebar labels. */
const NAV_LABEL_KEYS: Record<string, string> = {
  '/me': 'nav.me',
  '/guest': 'nav.guest',
  '/me/lessons': 'nav.meLessons',
  '/me/coins': 'nav.meCoins',
  '/coins': 'nav.coins',
  '/channels': 'nav.channels',
  '/chat': 'nav.chat',
  '/my-stats': 'nav.myStats',
  '/lessons': 'nav.lessons',
  '/course-plans': 'nav.coursePlans',
  '/inbox': 'nav.inbox',
  '/ai-training': 'nav.aiTraining',
  '/site': 'nav.site',
  '/site/my': 'nav.siteMy',
  '/feedback': 'nav.feedback',
  '/marketing': 'nav.marketing',
  '/dashboard': 'nav.dashboard',
  '/leads': 'nav.leads',
  '/students': 'nav.students',
  '/courses': 'nav.courses',
  '/groups': 'nav.groups',
  '/teachers': 'nav.teachers',
  '/schedule': 'nav.schedule',
  '/attendance': 'nav.attendance',
  '/quizzes': 'nav.quizzes',
  '/payments': 'nav.payments',
  '/debts': 'nav.debts',
  '/expenses': 'nav.expenses',
  '/reports': 'nav.reports',
  '/platform': 'nav.platform',
  '/billing': 'nav.billing',
  '/notifications': 'nav.notifications',
  '/settings/organization': 'nav.settings',
};

export function Sidebar({
  collapsed,
  onToggle,
  mobileOpen,
  onMobileClose,
}: {
  collapsed: boolean;
  onToggle: () => void;
  mobileOpen: boolean;
  onMobileClose: () => void;
}) {
  const pathname = usePathname();
  const { can, user, hasFeature } = useAuth();
  const brand = useBrand();
  const { branch } = useBranch();
  useEffect(() => {
    if (brand.name) document.title = brand.name;
  }, [brand.name]);
  const { theme, toggleTheme } = useTheme();
  // Demo / subscription ended: the owner sees only Billing.
  const blocked = Boolean(user?.organization?.accessBlocked);
  // Platform owner has no centre of its own: only the platform pages.
  const platformOnly = user?.role === 'SUPER_ADMIN';
  const { t, lang, setLang } = useI18n();
  const { data: unread } = useApiQuery<{ count: number }>(can('notifications.read') ? '/notifications/unread-count' : null);
  const unreadCount = unread?.count ?? 0;

  const [tip, setTip] = useState<{ top: number; left: number; label: string; section: string } | null>(null);

  const items = NAV_ITEMS.filter(
    (item) =>
      can(item.permission) &&
      !isHiddenPage(user?.role, item.href) &&
      item.href !== '/settings/organization' &&
      item.href !== '/notifications' &&
      (!platformOnly || item.href === '/platform') &&
      (!item.feature || hasFeature(item.feature)) &&
      (item.href !== '/billing' || user?.tariffsEnabled !== false) &&
      (!blocked || item.href === '/billing')
  ).map((item) => ({ ...item, section: navSectionFor(user?.role, item) }));
  const chatUnread = useChatUnread(can('chat.use'));
  const sections = NAV_SECTIONS.map((id) => ({ id, items: items.filter((item) => item.section === id) })).filter(
    (s) => s.items.length > 0
  );
  // On mobile the drawer is always full width.
  const mini = collapsed && !mobileOpen;

  // The nav scrolls, so the hint is positioned on the viewport rather than inside it.
  const showTip = (el: HTMLElement, label: string, section: string) => {
    const r = el.getBoundingClientRect();
    setTip({ top: r.top + r.height / 2, left: r.right + 12, label, section });
  };

  const isActive = (href: string) => {
    if (href === '/settings/organization') return pathname.startsWith('/settings');
    if (href === '/me') return pathname === '/me';
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  const iconRow = (
          <div className={clsx('flex', mini ? 'flex-col items-center gap-0.5' : 'flex-wrap justify-between gap-1.5')}>
            <FooterBtn onClick={() => setLang(lang === 'uz' ? 'ru' : lang === 'ru' ? 'en' : 'uz')} label={t('topbar.language')}>
              <span className="text-[11px] font-bold uppercase">{lang}</span>
            </FooterBtn>
            <FooterBtn onClick={toggleTheme} label={theme === 'dark' ? t('topbar.themeLight') : t('topbar.themeDark')}>
              {theme === 'dark' ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
            </FooterBtn>
            {can('notifications.read') ? (
              <FooterBtn href="/notifications" active={pathname.startsWith('/notifications')} label={t('topbar.notifications')} onNavigate={onMobileClose}>
                <Bell className="h-[18px] w-[18px]" />
                {unreadCount > 0 ? (
                  <span className="absolute -right-1 -top-1 flex h-[16px] min-w-[16px] items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-semibold text-white">
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                ) : null}
              </FooterBtn>
            ) : null}
            <FooterBtn
              href={can('settings.manage') ? '/settings/organization' : '/settings/account'}
              active={pathname.startsWith('/settings')}
              label={t('nav.settings')}
              onNavigate={onMobileClose}
            >
              <Settings className="h-[18px] w-[18px]" />
            </FooterBtn>
          </div>
  );

  return (
    <>
      {/* Mobile backdrop */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-30 bg-black/40 lg:hidden" onClick={onMobileClose} aria-hidden />
      ) : null}

      <aside
        className={clsx(
          'fixed inset-y-0 left-0 z-40 flex shrink-0 border-r border-white/60 bg-card/90 backdrop-blur-2xl lg:bg-card/35 dark:border-white/10 transition-all duration-200 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0',
          collapsed ? 'lg:w-[84px]' : 'lg:w-[240px]',
          'w-[240px]',
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        )}
      >
        <div className="relative flex min-h-0 w-full flex-col">
        {/* Logo */}
        <div className={clsx('flex items-center gap-3', mini ? 'flex-col justify-center py-4' : 'h-[72px] pl-5 pr-3')}>
          <BrandMark {...brand} className="h-10 w-10 rounded-xl" />
          {!mini ? (
            <p className="min-w-0 flex-1 truncate text-base font-extrabold leading-tight text-gray-900" title={brand.name ?? undefined}>
              {brand.name ?? ''}
              {branch?.name ? <span className="block truncate text-[11px] font-medium leading-tight tracking-wide text-gray-500">{branch.name}</span> : null}
            </p>
          ) : null}
          {/* Collapse (desktop) */}
          <button
            onClick={onToggle}
            className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-full border border-gray-300/70 text-gray-500 transition-colors hover:bg-card hover:text-gray-900 lg:flex"
            aria-label={collapsed ? t('nav.expand') : t('nav.collapse')}
            title={collapsed ? t('nav.expand') : t('nav.collapse')}
          >
            {collapsed ? <ChevronsRight className="h-[18px] w-[18px]" /> : <ChevronsLeft className="h-[18px] w-[18px]" />}
          </button>
          <button
            onClick={onMobileClose}
            className="rounded-full p-1.5 text-gray-500 hover:bg-card lg:hidden"
            aria-label="Close menu"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Nav, grouped into sections */}
        <nav
          className={clsx('flex-1 overflow-y-auto px-3 pt-2', mini ? 'pb-4' : 'pb-24')}
          aria-label="Main navigation"
          onScroll={() => setTip(null)}
        >
          {sections.map(({ id, items: sectionItems }, index) => {
            const sectionLabel = t(`nav.section.${id}`);
            const sectionActive = sectionItems.some((item) => isActive(item.href));
            return (
              <div
                key={id}
                role="group"
                aria-label={sectionLabel}
                className={clsx(
                  'group/section',
                  index > 0 && 'mt-2.5',
                  // Flat tinted card: everything inside belongs to this section
                  !mini && 'rounded-2xl bg-card/45 p-1.5 shadow-[var(--box-shadow)]'
                )}
              >
                {mini ? null : (
                  <div className="mb-1 flex items-center justify-center gap-2.5 px-2 py-1">
                    <span aria-hidden className={clsx('h-px flex-1 transition-colors', sectionActive ? 'bg-gray-400' : 'bg-gray-300 group-hover/section:bg-gray-400')} />
                    <span
                      className={clsx(
                        'shrink-0 text-center text-[12px] font-bold uppercase tracking-[0.12em] transition-colors',
                        sectionActive ? 'text-gray-900' : 'text-gray-500 group-hover/section:text-gray-900'
                      )}
                    >
                      {sectionLabel}
                    </span>
                    <span aria-hidden className={clsx('h-px flex-1 transition-colors', sectionActive ? 'bg-gray-400' : 'bg-gray-300 group-hover/section:bg-gray-400')} />
                  </div>
                )}
                <div className="space-y-0.5">
                  {sectionItems.map((item) => {
                    const Icon = item.icon;
                    const active = isActive(item.href);
                    // the Admin's page is a to-do board, so it is called Dashboard; for the others it stays Analytics
                    const label = t(item.href === '/dashboard' && (user?.role === 'MANAGER' || user?.role === 'ORG_ADMIN') ? 'nav.dashboardAdmin' : NAV_LABEL_KEYS[item.href] ?? item.label);
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={onMobileClose}
                        aria-label={mini ? label : undefined}
                        aria-current={active ? 'page' : undefined}
                        onMouseEnter={(e) => showTip(e.currentTarget, label, sectionLabel)}
                        onMouseLeave={() => setTip(null)}
                        onFocus={(e) => showTip(e.currentTarget, label, sectionLabel)}
                        onBlur={() => setTip(null)}
                        className={clsx(
                          'group relative flex items-center gap-3 px-3 py-2.5 text-[13.5px] font-medium transition-all duration-150',
                          mini ? 'mx-auto h-10 w-10 justify-center rounded-full border px-0 py-0' : 'rounded-xl',
                          mini && (isActive(item.href) ? 'border-primary' : 'border-gray-300/70 hover:border-gray-400'),
                          active
                            ? 'nav-active bg-primary font-semibold text-primary-fg'
                            : 'text-gray-700 hover:bg-card hover:text-gray-900',
                          !active && !mini && 'hover:translate-x-0.5'
                        )}
                      >
                        <Icon
                          className={clsx(
                            'h-[18px] w-[18px] shrink-0 transition-colors',
                            active ? 'text-primary-fg' : 'text-gray-500 group-hover:text-gray-900'
                          )}
                        />
                        {!mini ? <span className="truncate">{label}</span> : null}
                        {item.href === '/chat' && chatUnread > 0 ? (
                          <span
                            className={clsx(
                              'rounded-full bg-red-500 px-1.5 text-[11px] font-semibold leading-[18px] text-white',
                              mini ? 'absolute right-2 top-1' : 'ml-auto'
                            )}
                          >
                            {chatUnread > 99 ? '99+' : chatUnread}
                          </span>
                        ) : null}
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })}
          {mini ? <div className="mt-2.5 pb-1">{iconRow}</div> : null}
        </nav>

        {/* Expanded: icon buttons (language, theme, notifications, settings, sign out) pinned at the bottom */}
        {!mini ? (
        <div className="side-foot absolute inset-x-0 bottom-0 isolate px-3 pb-3 pt-7">
          {iconRow}
        </div>
        ) : null}
        </div>
      </aside>

      {/* Hover hint: in the mini sidebar shows the page and its section */}
      {tip && mini ? (
        <div
          role="tooltip"
          className="pointer-events-none fixed z-50 -translate-y-1/2 rounded-xl bg-[#101116] px-3 py-2 text-white shadow-popover ring-1 ring-white/10"
          style={{ top: tip.top, left: tip.left }}
        >
          <span className="absolute -left-1 top-1/2 h-2 w-2 -translate-y-1/2 rotate-45 bg-[#101116]" />
          <p className="text-[10px] font-medium uppercase tracking-wider opacity-60">{tip.section}</p>
          <p className="whitespace-nowrap text-xs font-semibold">{tip.label}</p>
        </div>
      ) : null}
    </>
  );
}

/** Round icon button of the sidebar footer (link or action). */
function FooterBtn({
  children,
  label,
  href,
  onClick,
  onNavigate,
  active,
}: {
  children: React.ReactNode;
  label: string;
  href?: string;
  onClick?: () => void;
  onNavigate?: () => void;
  active?: boolean;
}) {
  const cls = clsx(
    'relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full border transition-colors',
    active
      ? 'border-primary bg-primary text-primary-fg'
      : 'border-gray-300/80 text-gray-700 hover:bg-card hover:text-gray-900'
  );
  return href ? (
    <Link href={href} onClick={onNavigate} className={cls} aria-label={label} title={label}>
      {children}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={cls} aria-label={label} title={label}>
      {children}
    </button>
  );
}
