/* Flat decorative illustrations (original SVG, no external assets). */

/** Student at a stack of books with a graduation cap — dashboard hero banner. */
export function StudyIllustration({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 220 160" className={className} fill="none" aria-hidden>
      <ellipse cx="118" cy="150" rx="92" ry="8" fill="#000" opacity=".08" />
      {/* books */}
      <rect x="40" y="118" width="96" height="16" rx="4" fill="#FFD27A" />
      <rect x="40" y="118" width="96" height="4" rx="2" fill="#F5B840" />
      <rect x="48" y="102" width="84" height="16" rx="4" fill="#FF8FA3" />
      <rect x="48" y="102" width="84" height="4" rx="2" fill="#F06C86" />
      <rect x="36" y="134" width="104" height="16" rx="4" fill="#8EC5FF" />
      <rect x="36" y="134" width="104" height="4" rx="2" fill="#5EA8F5" />
      {/* cap */}
      <path d="M90 74 120 62l30 12-30 12-30-12Z" fill="#2B3445" />
      <path d="M104 80v12c0 4 7.2 8 16 8s16-4 16-8V80l-16 6-16-6Z" fill="#3A4558" />
      <path d="M150 74v16" stroke="#FFD27A" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="150" cy="92" r="3.5" fill="#FFD27A" />
      {/* plant */}
      <rect x="168" y="124" width="22" height="26" rx="5" fill="#fff" opacity=".9" />
      <path d="M179 124c0-14-10-22-18-24 2 10 8 18 18 24Z" fill="#fff" opacity=".75" />
      <path d="M179 124c0-16 8-26 18-28-2 12-8 22-18 28Z" fill="#fff" opacity=".95" />
      {/* sparkles */}
      <path d="M58 52l3 7 7 3-7 3-3 7-3-7-7-3 7-3 3-7Z" fill="#fff" opacity=".9" />
      <path d="M182 34l2 5 5 2-5 2-2 5-2-5-5-2 5-2 2-5Z" fill="#fff" opacity=".8" />
      <circle cx="30" cy="96" r="4" fill="#fff" opacity=".5" />
      <circle cx="200" cy="70" r="3" fill="#fff" opacity=".6" />
    </svg>
  );
}
