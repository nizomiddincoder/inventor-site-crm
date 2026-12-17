import type { ReactNode } from 'react';
import { SiteNav } from '@/components/site/site-ui';

export default function SiteSectionLayout({ children }: { children: ReactNode }) {
  return (
    <div>
      <SiteNav />
      {children}
    </div>
  );
}
