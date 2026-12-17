'use client';

import clsx from 'clsx';

/** A page's sections as one frosted bar of buttons; the open one is a black pill. */
export function TabsList({
  tabs,
  active,
  onChange,
  className,
}: {
  tabs: { key: string; label: string }[];
  active: string;
  onChange: (key: string) => void;
  className?: string;
}) {
  return (
    <div
      className={clsx(
        'flex w-fit max-w-full gap-1 overflow-x-auto overflow-y-hidden rounded-2xl border border-white/70 bg-card/50 p-1.5 shadow-card backdrop-blur-xl dark:border-white/10 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        className
      )}
      role="tablist"
    >
      {tabs.map((tab) => (
        <button
          key={tab.key}
          type="button"
          role="tab"
          aria-selected={active === tab.key}
          onClick={() => onChange(tab.key)}
          className={clsx(
            'h-10 whitespace-nowrap rounded-xl px-5 text-sm font-semibold transition-all',
            active === tab.key ? 'bg-primary text-primary-fg' : 'text-gray-700 hover:bg-card hover:text-gray-900'
          )}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}
