'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { RequireAuth, homePathFor, useAuth } from '@/lib/auth';
import { requiredPermission, requiredFeature, isHiddenPage } from '@/lib/constants';
import { UpgradeNotice } from '@/components/billing/upgrade-notice';
import { BranchProvider, useBranch } from '@/lib/branch';
import { Sidebar } from '@/components/layout/sidebar';
import { Topbar } from '@/components/layout/topbar';
import { TrialBanner } from '@/components/layout/trial-banner';

/** Pages the role may not open (e.g. typed URL) send the user to their home page. */
function RouteGuard({ children }: { children: ReactNode }) {
  const { user, can, hasFeature } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const needed = requiredPermission(pathname);
  // Demo / subscription ended: the owner may only open Billing and own account.
  const blocked = Boolean(user?.organization?.accessBlocked) && !/^\/(billing|settings\/account)(\/|$)/.test(pathname);
  // Tariffs switched off on the server: no Billing page.
  const billingOff = user?.tariffsEnabled === false && /^\/billing(\/|$)/.test(pathname);
  const allowed = (!needed || can(needed)) && !isHiddenPage(user?.role, pathname) && !blocked && !billingOff;
  const feature = requiredFeature(pathname);
  useEffect(() => {
    if (!allowed) router.replace(homePathFor(user));
  }, [allowed, router, user]);
  if (!allowed) return null;
  if (feature && !hasFeature(feature)) return <UpgradeNotice feature={feature} />;
  return <>{children}</>;
}

/** Re-mounts the page when the branch changes so every list refetches with the new X-Branch-Id. */
function BranchScopedMain({ children }: { children: ReactNode }) {
  const { branchId } = useBranch();
  return (
    <main key={branchId ?? 'all'} className="flex-1 px-4 pb-8 pt-2 lg:px-8">
      <RouteGuard>{children}</RouteGuard>
    </main>
  );
}

function AppShell({ children }: { children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <RequireAuth>
      <BranchProvider>
        <div className="flex min-h-screen">
          <Sidebar
            collapsed={collapsed}
            onToggle={() => setCollapsed((v) => !v)}
            mobileOpen={mobileOpen}
            onMobileClose={() => setMobileOpen(false)}
          />
          <div className="flex min-w-0 flex-1 flex-col">
            <Topbar onOpenSidebar={() => setMobileOpen(true)} />
            <TrialBanner />
            <BranchScopedMain>{children}</BranchScopedMain>
          </div>
        </div>
      </BranchProvider>
    </RequireAuth>
  );
}

/** AuthProvider lives in the root layout so /login shares the same context. */
export default function AppLayout({ children }: { children: ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
