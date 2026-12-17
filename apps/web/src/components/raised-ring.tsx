'use client';

export interface RingSlice {
  key: string;
  label: string;
  value: number;
  /** The amount as written beside the slice. */
  text: string;
  color: string;
}

const W = 540;
const H = 290;
const CX = W / 2;
const CY = 141;
const R = 88;
const BAND = 40;
const LENGTH = 2 * Math.PI * R;

/**
 * The dashboard's flat ring for a few parts of a whole: a white disc sits in the middle and every slice is
 * named beside it.
 */
export function RaisedRing({ slices, total, caption, className = 'h-auto w-full' }: { slices: RingSlice[]; total: string; caption: string; className?: string }) {
  const sum = slices.reduce((s, x) => s + Math.max(0, x.value), 0);
  const used = slices.filter((x) => x.value > 0);
  const gap = used.length > 1 ? 4 : 0;
  let offset = 0;
  const parts = used.map((x) => {
    const length = (x.value / sum) * LENGTH;
    const middle = ((offset + length / 2) / LENGTH) * 2 * Math.PI - Math.PI / 2;
    const part = {
      ...x,
      percent: Math.round((x.value / sum) * 100),
      dash: `${Math.max(1, length - gap)} ${LENGTH}`,
      start: offset + gap / 2,
      right: Math.cos(middle) >= 0,
      x: CX + Math.cos(middle) * (R + BAND / 2 + 2),
      y: CY + Math.sin(middle) * (R + BAND / 2 + 2),
      labelY: CY + Math.sin(middle) * (R + 34),
    };
    offset += length;
    return part;
  });
  // labels on one side keep two lines' distance and stay inside the drawing
  for (const right of [true, false]) {
    const side = parts.filter((p) => p.right === right).sort((a, b) => a.labelY - b.labelY);
    side.forEach((p, i) => (p.labelY = Math.max(p.labelY, i === 0 ? 30 : side[i - 1]!.labelY + 50)));
    for (let i = side.length - 1; i >= 0; i--) side[i]!.labelY = Math.min(side[i]!.labelY, i === side.length - 1 ? H - 30 : side[i + 1]!.labelY - 50);
  }
  const rotate = `rotate(-90 ${CX} ${CY})`;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={`${className} overflow-visible`} role="img" aria-label={`${caption}: ${total}`}>
      {parts.map((p) => (
        <g key={p.key}>
          <title>{`${p.label}: ${p.text} (${p.percent}%)`}</title>
          <circle
            cx={CX}
            cy={CY}
            r={R}
            fill="none"
            stroke={p.color}
            strokeWidth={BAND}
            strokeDasharray={p.dash}
            strokeDashoffset={-p.start}
            transform={rotate}
          />
          <polyline points={`${p.x},${p.y} ${CX + (p.right ? 124 : -124)},${p.labelY} ${CX + (p.right ? 134 : -134)},${p.labelY}`} fill="none" stroke={p.color} strokeWidth="2" />
          <text x={CX + (p.right ? 140 : -140)} y={p.labelY - 5} textAnchor={p.right ? 'start' : 'end'} className="fill-gray-900 text-[15px] font-bold">
            {p.label} · {p.percent}%
          </text>
          <text x={CX + (p.right ? 140 : -140)} y={p.labelY + 14} textAnchor={p.right ? 'start' : 'end'} className="fill-gray-700 text-[14px] font-semibold tabular-nums">
            {p.text}
          </text>
        </g>
      ))}
      <circle cx={CX} cy={CY} r={R - BAND / 2 - 7} className="fill-white dark:fill-gray-100" />
      <text x={CX} y={CY + 4} textAnchor="middle" className="fill-gray-900 text-[24px] font-bold tabular-nums">
        {total}
      </text>
      <text x={CX} y={CY + 22} textAnchor="middle" className="fill-gray-600 text-[12px] font-medium">
        {caption}
      </text>
    </svg>
  );
}
