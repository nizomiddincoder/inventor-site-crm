'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import clsx from 'clsx';

/** Where the top bar shows the current page's name (see Topbar). */
export const PAGE_TITLE_SLOT = 'page-title';

/**
 * The page's name and hint. On wide screens they sit in the top bar, next to the
 * search; on narrow ones there is no room there, so they stay on the page.
 */
export function PageTitle({ title, description }: { title: string; description?: string }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => setSlot(document.getElementById(PAGE_TITLE_SLOT)), []);

  return (
    <>
      <div className="md:hidden">
        <h1 className="text-xl font-semibold text-gray-900 sm:text-2xl">{title}</h1>
        {description ? <p className="mt-1 text-sm text-gray-600">{description}</p> : null}
      </div>
      {slot
        ? createPortal(
            <>
              <h1 title={title} className="truncate text-xl font-bold leading-tight tracking-tight text-gray-900 xl:text-[26px]">{title}</h1>
              {description ? <p title={description} className="truncate text-xs leading-tight text-gray-600">{description}</p> : null}
            </>,
            slot
          )
        : null}
    </>
  );
}

/**
 * A page's name (shown in the top bar) and, below it, one row: the page's filters
 * (`children`) on the left, its actions at the end. On wide screens the row never
 * wraps — the fields give way; on narrow ones it wraps as needed.
 */
export function PageHeader({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <>
      <PageTitle title={title} description={description} />
      {children || actions ? (
        <div className="mb-4 mt-3 flex flex-wrap items-center gap-2 md:mt-0 lg:flex-nowrap [&>*]:min-w-0">
          {children}
          {actions ? <div className="ml-auto flex shrink-0 items-center gap-2 whitespace-nowrap">{actions}</div> : null}
        </div>
      ) : null}
    </>
  );
}
