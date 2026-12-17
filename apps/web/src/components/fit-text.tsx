'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import clsx from 'clsx';

/**
 * A figure that keeps to one line: it is written at the size its classes ask for
 * and, when it has grown too long for its place, smaller until it fits.
 */
export function FitText({ children, className, min = 12 }: { children: ReactNode; className?: string; min?: number }) {
  const ref = useRef<HTMLSpanElement>(null);

  const fit = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.style.fontSize = '';
    let size = parseFloat(getComputedStyle(el).fontSize);
    while (el.scrollWidth > el.clientWidth && size > min) {
      size -= 1;
      el.style.fontSize = `${size}px`;
    }
  }, [min]);

  // after every render (the figure may have changed)…
  useLayoutEffect(fit);
  // …when its place changes width, and once the page's font has arrived
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    void document.fonts?.ready.then(fit);
    return () => observer.disconnect();
  }, [fit]);

  return (
    <span ref={ref} className={clsx('block min-w-0 max-w-full overflow-hidden whitespace-nowrap', className)}>
      {children}
    </span>
  );
}
