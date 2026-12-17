'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { GripVertical } from 'lucide-react';

/** How wide the fade at an edge is. */
const FADE = 96;
/** Room kept under the columns: for the scroll bar, or just a margin without it. */
const BAR = 38;
const GAP = 4;
const MIN_HEIGHT = 320;

/**
 * A sideways-scrolling board with its own scroll bar in the app's style, thick enough
 * to grab and drag; whatever runs past an edge fades away.
 * The board bleeds into the page padding so the fade reaches the screen edge.
 */
export function BoardScroller({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; scroll: number } | null>(null);
  // start / size: which part of the board is on screen, in percent
  const [view, setView] = useState({ left: false, right: false, start: 0, size: 100 });

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    // the columns take the rest of the screen, so the bar ends up at its bottom edge
    const top = el.getBoundingClientRect().top + window.scrollY;
    const reserve = (el.scrollWidth > el.clientWidth + 4 ? BAR : 0) + GAP;
    el.style.height = `${Math.max(MIN_HEIGHT, Math.floor(window.innerHeight - top - reserve))}px`;
    const next = {
      left: el.scrollLeft > 4,
      right: el.scrollWidth - el.clientWidth - el.scrollLeft > 4,
      start: (el.scrollLeft / el.scrollWidth) * 100,
      size: (el.clientWidth / el.scrollWidth) * 100,
    };
    setView((cur) =>
      cur.left === next.left && cur.right === next.right && Math.abs(cur.start - next.start) < 0.05 && Math.abs(cur.size - next.size) < 0.05 ? cur : next,
    );
  }, []);

  // columns come and go with the filters, so measure after every render too
  useEffect(measure);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    // a change of the window's height alone does not resize the board by itself
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [measure]);

  /** Pixels of board for one pixel of the bar. */
  const ratio = () => (ref.current && trackRef.current ? ref.current.scrollWidth / trackRef.current.clientWidth : 1);

  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = ref.current;
    const track = trackRef.current;
    if (!el || !track || e.button !== 0) return;
    e.preventDefault();
    // a press beside the handle brings the handle there first
    if (e.target === track) {
      el.scrollLeft = (e.clientX - track.getBoundingClientRect().left) * ratio() - el.clientWidth / 2;
    }
    drag.current = { x: e.clientX, scroll: el.scrollLeft };
    track.setPointerCapture(e.pointerId);
  };
  const onDrag = (e: React.PointerEvent) => {
    if (drag.current && ref.current) ref.current.scrollLeft = drag.current.scroll + (e.clientX - drag.current.x) * ratio();
  };
  const endDrag = () => {
    drag.current = null;
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    ref.current?.scrollBy({ left: e.key === 'ArrowLeft' ? -360 : 360, behavior: 'smooth' });
  };

  const scrollable = view.left || view.right;
  // alpha only: fully visible inside the board, melting to nothing at a side that hides more
  const fade = `linear-gradient(to right, ${view.left ? `transparent 0, rgb(0 0 0 / 0.25) ${FADE / 3}px, black ${FADE}px` : 'black 0'}, ${
    view.right ? `black calc(100% - ${FADE}px), rgb(0 0 0 / 0.25) calc(100% - ${FADE / 3}px), transparent 100%` : 'black 100%'
  })`;

  return (
    <div className="-mx-4 -mb-8 lg:-mx-8">
      <div
        ref={ref}
        id="board-columns"
        onScroll={measure}
        style={scrollable ? { maskImage: fade, WebkitMaskImage: fade } : undefined}
        className="flex gap-4 overflow-x-auto px-4 pb-1 [scrollbar-width:none] lg:px-8 [&::-webkit-scrollbar]:hidden"
      >
        {children}
      </div>

      {scrollable ? (
        <div className="px-4 pt-2 lg:px-8">
          {/* a glass capsule with a black handle */}
          <div className="rounded-xl border border-white/70 bg-card/60 p-1 shadow-card backdrop-blur-xl dark:border-white/10">
            <div
              ref={trackRef}
              role="scrollbar"
              aria-controls="board-columns"
              aria-orientation="horizontal"
              aria-valuenow={Math.round((view.start / Math.max(1, 100 - view.size)) * 100)}
              tabIndex={0}
              onKeyDown={onKey}
              onPointerDown={startDrag}
              onPointerMove={onDrag}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              className="relative h-5 cursor-pointer touch-none select-none rounded-lg bg-primary/10"
            >
              <div
                style={{
                  left: `${view.start}%`,
                  width: `${view.size}%`,
                }}
                className="absolute inset-y-0 flex cursor-grab items-center justify-center rounded-lg bg-primary text-primary-fg transition-[filter] hover:brightness-110 active:cursor-grabbing"
              >
                <span className="pointer-events-none flex opacity-90">
                  <GripVertical className="-mr-2 h-4 w-4" />
                  <GripVertical className="h-4 w-4" />
                </span>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
