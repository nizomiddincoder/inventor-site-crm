'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Building2, Check, ChevronDown, LogOut, MapPin, Menu, Plus, Search, Settings2, UserRound } from 'lucide-react';
import { api } from '@/lib/api';
import { useToast } from '@/components/toast';
import { useAuth } from '@/lib/auth';
import { useApiQuery, useDebounce } from '@/lib/hooks';
import { useI18n } from '@/lib/i18n';
import { useBranch } from '@/lib/branch';
import { Avatar } from '@/components/ui';
import { PAGE_TITLE_SLOT } from '@/components/layout/page-header';

interface SearchResults {
  students: { id: string; fullName: string; phone: string }[];
  leads: { id: string; fullName: string; phone: string }[];
  courses: { id: string; name: string }[];
  groups: { id: string; name: string }[];
  teachers: { id: string; fullName: string }[];
}

const iconBtn =
  'relative flex h-10 w-10 items-center justify-center rounded-full border border-gray-300/80 bg-card/40 text-gray-700 transition-colors hover:bg-card hover:text-gray-900';

export function Topbar({ onOpenSidebar }: { onOpenSidebar: () => void }) {
  const { user, logout, can } = useAuth();
  const { t, tEnum } = useI18n();
  const [query, setQuery] = useState('');
  const debounced = useDebounce(query, 300);
  const [searchOpen, setSearchOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const pathname = usePathname();

  const enabled = debounced.trim().length >= 2;
  const { data: results } = useApiQuery<SearchResults>(
    enabled ? `/search?q=${encodeURIComponent(debounced.trim())}` : null,
    [debounced]
  );

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) setSearchOpen(false);
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  useEffect(() => {
    setSearchOpen(false);
    setMenuOpen(false);
  }, [pathname]);

  const hasResults =
    results &&
    (results.students.length ||
      results.leads.length ||
      results.courses.length ||
      results.groups.length ||
      results.teachers.length);

  const greet = false; // the Rahbar's greeting is gone with the Rahbar
  // the branch Admin has no global search: their dashboard puts its action row in this space
  const admin = user?.role === 'MANAGER' || user?.role === 'ORG_ADMIN';

  return (
    <header
      className={`sticky top-0 z-20 flex h-[72px] items-center gap-3 px-4 backdrop-blur-md md:grid lg:px-8 ${
        // equal side columns keep the search in the middle; a long page hint is cut off instead
        admin ? 'md:grid-cols-[minmax(0,1fr)_max-content]' : greet ? 'md:grid-cols-[minmax(max-content,1fr)_minmax(0,28rem)_minmax(max-content,1fr)]' : 'md:grid-cols-[minmax(11rem,1fr)_minmax(0,28rem)_minmax(max-content,1fr)]'
      }`}
    >
      <div className="flex min-w-0 items-center gap-3">
        <button onClick={onOpenSidebar} className={`${iconBtn} lg:hidden`} aria-label="Open menu">
          <Menu className="h-5 w-5" />
        </button>

        {/* The Rahbar's greeting lives here, so the dashboard starts straight with the cards */}
        {greet ? (
          <div className="hidden md:block">
            <h1 className="whitespace-nowrap text-xl font-bold leading-tight tracking-tight text-gray-900 xl:text-[26px]">{t('dash.welcome', { name: user?.fullName.split(' ')[0] ?? '' })}</h1>
            <p className="text-xs leading-tight text-gray-600">{t('nav.dashboard')}</p>
          </div>
        ) : null}

        {/* Every other page puts its name here (PageTitle) */}
        <div id={PAGE_TITLE_SLOT} className="hidden min-w-0 flex-1 md:block" />
      </div>

      {/* Global search (staff only) */}
      {admin ? null : (
        <div ref={searchRef} className={`relative w-full min-w-0 max-w-md flex-1 ${can('portal.self') || can('portal.guest') ? 'invisible' : ''}`}>
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSearchOpen(true);
            }}
            onFocus={() => setSearchOpen(true)}
            placeholder={t('topbar.searchPlaceholder')}
            className="h-10 w-full rounded-xl border border-white/70 bg-card pl-10 pr-4 text-[13px] text-gray-900 shadow-card placeholder:text-gray-400 focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
            aria-label={t('topbar.searchPlaceholder')}
          />
          {searchOpen && enabled ? (
            <div className="absolute inset-x-0 top-full mt-2 max-h-96 overflow-y-auto rounded-2xl border border-gray-100 bg-card p-2 shadow-popover">
              {!hasResults ? (
                <p className="px-3 py-4 text-center text-sm text-gray-400">No matches found</p>
              ) : (
                <div className="space-y-2">
                  <SearchGroup title={t('nav.students')} results={results.students.map((s) => ({ id: s.id, label: s.fullName, sub: s.phone, href: `/students/${s.id}` }))} />
                  <SearchGroup title={t('nav.leads')} results={results.leads.map((l) => ({ id: l.id, label: l.fullName, sub: l.phone, href: `/leads/${l.id}` }))} />
                  <SearchGroup title={t('nav.courses')} results={results.courses.map((c) => ({ id: c.id, label: c.name, href: `/courses/${c.id}` }))} />
                  <SearchGroup title={t('nav.groups')} results={results.groups.map((g) => ({ id: g.id, label: g.name, href: `/groups/${g.id}` }))} />
                  <SearchGroup title={t('nav.teachers')} results={results.teachers.map((tt) => ({ id: tt.id, label: tt.fullName, href: `/teachers/${tt.id}` }))} />
                </div>
              )}
            </div>
          ) : null}
        </div>
      )}

      <div className="ml-auto flex items-center gap-2 justify-self-end">
        <OrgBadge />

        {/* User menu */}
        <div ref={menuRef} className="relative">
          {/* Compact: avatar only — name, role and email live in the menu */}
          <button
            onClick={() => setMenuOpen((v) => !v)}
            className="relative flex h-11 w-11 items-center justify-center rounded-full border border-gray-300/80 bg-card/40 transition-all hover:ring-2 hover:ring-gray-300"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label={user?.fullName ?? 'Account'}
            title={user ? `${user.fullName} · ${tEnum('role', user.role)}` : undefined}
          >
            <Avatar name={user?.fullName ?? '?'} src={user?.avatarUrl} className="h-10 w-10" />
            <span className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full border border-gray-100 bg-card text-gray-500">
              <ChevronDown className="h-3 w-3" />
            </span>
          </button>

          {menuOpen ? (
            <div className="absolute right-0 top-full mt-2 w-64 rounded-2xl border border-gray-100 bg-card p-1.5 shadow-popover" role="menu">
              <div className="flex items-center gap-3 border-b border-gray-100 px-3 py-2.5">
                <Avatar name={user?.fullName ?? '?'} src={user?.avatarUrl} className="h-10 w-10" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-gray-900">{user?.fullName}</p>
                  <p className="truncate text-xs text-brand-600">{user ? tEnum('role', user.role) : ''}</p>
                </div>
              </div>
              <Link href="/settings/account" className="mt-1 flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm text-gray-700 hover:bg-gray-50" role="menuitem">
                <UserRound className="h-4 w-4 text-gray-400" /> {t('topbar.myAccount')}
              </Link>
              <button
                onClick={() => void logout()}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm text-red-600 hover:bg-red-50"
                role="menuitem"
              >
                <LogOut className="h-4 w-4" /> {t('topbar.signOut')}
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}

/**
 * The education center (name + logo) with the branch (filial) picker inside it.
 * The small line under the name shows the branch in use; clicking opens the
 * branch list, and admins can add a new branch right there.
 */
function OrgBadge() {
  const { user, can } = useAuth();
  const { branches, branch, branchId, setBranchId, reload } = useBranch();
  const { t, tMsg } = useI18n();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [newAddress, setNewAddress] = useState('');
  const [saving, setSaving] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const pathname = usePathname();

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);
  useEffect(() => setOpen(false), [pathname]);
  // A teacher always works inside one of their own branches (no "all branches" view).
  const isTeacher = user?.role === 'TEACHER';
  const teacherBranches = isTeacher && user?.branchIds?.length ? branches : [];
  useEffect(() => {
    if (teacherBranches.length && !teacherBranches.some((b) => b.id === branchId)) setBranchId(teacherBranches[0]!.id);
  }, [teacherBranches, branchId, setBranchId]);
  useEffect(() => {
    if (!open) {
      setAdding(false);
      setNewName('');
      setNewAddress('');
    }
  }, [open]);

  const org = user?.organization;
  const name = org?.name ?? (user?.role === 'SUPER_ADMIN' ? 'Platform' : null);
  if (!name) return null;

  const isStudent = can('portal.self') || can('portal.guest');
  const canManage = can('settings.manage');
  // Staff tied to one branch have nothing to pick; admins can always open it (to add branches).
  // Teachers pick only between their own branches; one without branches sees no branch at all.
  const canPick = isTeacher ? teacherBranches.length > 1 : !isStudent && (canManage || branches.length > 1);
  const subtitle = isStudent || (isTeacher && !teacherBranches.length)
    ? null
    : branch
      ? branch.name
      : branches.length === 1 && !canManage
        ? branches[0].name
        : t('branch.all');

  const pick = (id: string | null) => {
    setOpen(false);
    if (id !== branchId) setBranchId(id);
  };

  const addBranch = async () => {
    if (newName.trim().length < 2 || saving) return;
    setSaving(true);
    try {
      const res = await api.post<{ id: string }>('/branches', { name: newName.trim(), address: newAddress.trim() || null });
      toast.success(tMsg(res.message) || t('branch.created'));
      await reload();
      setAdding(false);
      setNewName('');
      setNewAddress('');
    } catch (err) {
      toast.error(t('common.tryAgain'), tMsg(err instanceof Error ? err.message : null));
    } finally {
      setSaving(false);
    }
  };

  const logo = org?.logoUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={org.logoUrl} alt="" className="h-9 w-9 shrink-0 rounded-full border border-gray-200 bg-card object-contain p-0.5" />
  ) : (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-base font-bold text-primary-fg">
      {name.charAt(0).toUpperCase()}
    </span>
  );

  const label = (
    <span className="min-w-0 text-left">
      <span className="block max-w-[140px] xl:max-w-[220px] truncate text-[15px] font-bold leading-tight tracking-tight text-gray-900">{name}</span>
      {subtitle ? (
        <span className={`flex max-w-[140px] xl:max-w-[220px] items-center gap-1 truncate text-[11px] leading-tight ${branch ? 'text-brand-600' : 'text-gray-400'}`}>
          <Building2 className="h-3 w-3 shrink-0" />
          <span className="truncate">{subtitle}</span>
        </span>
      ) : null}
    </span>
  );

  const cls = 'hidden h-12 items-center gap-2.5 rounded-xl border bg-card/60 pl-1.5 pr-3 sm:flex';
  if (!canPick) {
    return (
      <div className={`${cls} border-gray-100 pr-4`} title={name}>
        {logo}
        {label}
      </div>
    );
  }

  const item = 'flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-50';

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        className={`${cls} transition-colors hover:bg-gray-50 ${branch ? 'border-brand-200' : 'border-gray-100'}`}
        aria-haspopup="menu"
        aria-expanded={open}
        title={t('branch.switcher')}
      >
        {logo}
        {label}
        <ChevronDown className={`h-4 w-4 shrink-0 text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open ? (
        <div className="absolute right-0 top-full z-30 mt-2 w-72 rounded-2xl border border-gray-100 bg-card p-1.5 shadow-popover" role="menu">
          <div className="flex items-center gap-2.5 border-b border-gray-100 px-3 pb-2.5 pt-1.5">
            {logo}
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-gray-900">{name}</p>
              <p className="text-[11px] text-gray-400">{t('branch.count', { count: branches.length })}</p>
            </div>
          </div>

          <p className="px-3 pb-1 pt-2.5 text-[11px] font-semibold uppercase tracking-wide text-gray-400">{t('branch.switcher')}</p>
          {isTeacher ? null : (
            <button className={item} onClick={() => pick(null)} role="menuitemradio" aria-checked={!branchId}>
              <Building2 className="h-4 w-4 shrink-0 text-gray-400" />
              <span className="flex-1 truncate">{t('branch.all')}</span>
              {!branchId ? <Check className="h-4 w-4 text-brand-500" /> : null}
            </button>
          )}
          <div className="max-h-64 overflow-y-auto">
            {branches.map((b) => (
              <button key={b.id} className={item} onClick={() => pick(b.id)} role="menuitemradio" aria-checked={b.id === branchId}>
                <MapPin className={`h-4 w-4 shrink-0 ${b.id === branchId ? 'text-brand-500' : 'text-gray-400'}`} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{b.name}</span>
                  {b.address ? <span className="block truncate text-xs text-gray-400">{b.address}</span> : null}
                </span>
                {b.id === branchId ? <Check className="h-4 w-4 shrink-0 text-brand-500" /> : null}
              </button>
            ))}
          </div>

          {canManage ? (
            <div className="mt-1 border-t border-gray-100 pt-1.5">
              {adding ? (
                <form
                  className="space-y-2 p-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void addBranch();
                  }}
                >
                  <input
                    autoFocus
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder={t('branch.namePh')}
                    className="h-9 w-full rounded-lg border border-gray-200 bg-card px-3 text-[13px] text-gray-900 placeholder:text-gray-400 focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                  />
                  <input
                    value={newAddress}
                    onChange={(e) => setNewAddress(e.target.value)}
                    placeholder={t('branch.addressPh')}
                    className="h-9 w-full rounded-lg border border-gray-200 bg-card px-3 text-[13px] text-gray-900 placeholder:text-gray-400 focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
                  />
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setAdding(false)} className="rounded-lg px-3 py-1.5 text-xs font-medium text-gray-500 hover:bg-gray-50">
                      {t('common.cancel')}
                    </button>
                    <button
                      type="submit"
                      disabled={newName.trim().length < 2 || saving}
                      className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-fg hover:bg-primary/90 disabled:opacity-50"
                    >
                      {t('common.add')}
                    </button>
                  </div>
                </form>
              ) : (
                <button className={`${item} font-medium text-brand-600 hover:bg-brand-50`} onClick={() => setAdding(true)}>
                  <Plus className="h-4 w-4" /> {t('branch.addNew')}
                </button>
              )}
              <Link href="/settings/branches" className={`${item} text-gray-500`} role="menuitem">
                <Settings2 className="h-4 w-4" /> {t('branch.manage')}
              </Link>
              <Link href="/settings/organization" className={`${item} text-gray-500`} role="menuitem">
                <Building2 className="h-4 w-4" /> {t('branch.centerSettings')}
              </Link>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function SearchGroup({
  title,
  results,
}: {
  title: string;
  results: { id: string; label: string; sub?: string; href: string }[];
}) {
  if (!results.length) return null;
  return (
    <div>
      <p className="px-3 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-gray-400">{title}</p>
      {results.map((r) => (
        <Link
          key={r.id}
          href={r.href}
          className="flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-sm text-gray-700 hover:bg-gray-50"
        >
          <span className="truncate font-medium">{r.label}</span>
          {r.sub ? <span className="shrink-0 text-xs text-gray-400">{r.sub}</span> : null}
        </Link>
      ))}
    </div>
  );
}
