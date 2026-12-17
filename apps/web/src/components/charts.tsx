'use client';

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatCurrency, formatNumber } from '@edu-crm/shared';

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function monthLabel(key: string): string {
  const [year, month] = key.split('-');
  return MONTH_LABELS[Number(month) - 1] ?? key;
}

const BRAND = 'rgb(var(--c-brand-500))';
const GRID = 'rgb(var(--c-gray-100))';
const axisStyle = { fontSize: 11, fill: 'rgb(var(--c-gray-400))' } as const;
const tooltipStyle = {
  borderRadius: 10,
  border: '1px solid rgb(var(--c-gray-200))',
  background: 'rgb(var(--card))',
  color: 'rgb(var(--c-gray-900))',
  boxShadow: 'var(--shadow-popover)',
  fontSize: 12,
} as const;

export function RevenueAreaChart({ data }: { data: { month: string; value: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={260}>
      <AreaChart data={data} margin={{ top: 10, right: 12, bottom: 0, left: 8 }}>
        <defs>
          <linearGradient id="revenueFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={BRAND} stopOpacity={0.25} />
            <stop offset="100%" stopColor={BRAND} stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
        <XAxis dataKey="month" tickFormatter={monthLabel} tick={axisStyle} axisLine={false} tickLine={false} />
        <YAxis tickFormatter={(v: number) => `${Math.round(v / 1_000_000)}M`} tick={axisStyle} axisLine={false} tickLine={false} width={38} />
        <Tooltip
          contentStyle={tooltipStyle}
          formatter={(value) => [formatCurrency(Number(value)), 'Revenue']}
          labelFormatter={(label) => monthLabel(String(label))}
        />
        <Area type="monotone" dataKey="value" stroke={BRAND} strokeWidth={2} fill="url(#revenueFill)" />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function StudentsBarChart({ data }: { data: { month: string; value: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={260}>
      <BarChart data={data} margin={{ top: 10, right: 12, bottom: 0, left: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
        <XAxis dataKey="month" tickFormatter={monthLabel} tick={axisStyle} axisLine={false} tickLine={false} />
        <YAxis allowDecimals={false} tick={axisStyle} axisLine={false} tickLine={false} width={30} />
        <Tooltip
          contentStyle={tooltipStyle}
          formatter={(value) => [formatNumber(Number(value)), 'New students']}
          labelFormatter={(label) => monthLabel(String(label))}
        />
        <Bar dataKey="value" fill={BRAND} radius={[4, 4, 0, 0]} maxBarSize={28} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function FunnelBarChart({ data }: { data: { label: string; count: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={240}>
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 16, bottom: 0, left: 8 }}>
        <XAxis type="number" allowDecimals={false} tick={axisStyle} axisLine={false} tickLine={false} />
        <YAxis type="category" dataKey="label" width={90} tick={{ fontSize: 11, fill: 'rgb(var(--c-gray-500))' }} axisLine={false} tickLine={false} />
        <Tooltip contentStyle={tooltipStyle} formatter={(value) => [formatNumber(Number(value)), 'Leads']} />
        <Bar dataKey="count" fill={BRAND} radius={[0, 4, 4, 0]} maxBarSize={18} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export const PIE_COLORS = ['rgb(var(--c-brand-500))', '#d4686a', '#cf9a45', '#8b7cc8', '#4a9d7f', '#4f9eab', '#c9759f'];

export function MethodPieChart({ data, legend = true }: { data: { method: string; amount: number }[]; legend?: boolean }) {
  return (
    <ResponsiveContainer width="100%" height={240}>
      <PieChart>
        <Pie data={data} dataKey="amount" nameKey="method" innerRadius={55} outerRadius={85} paddingAngle={3}>
          {data.map((entry, index) => (
            <Cell key={entry.method} fill={PIE_COLORS[index % PIE_COLORS.length]} />
          ))}
        </Pie>
        <Tooltip contentStyle={tooltipStyle} formatter={(value) => formatCurrency(Number(value))} />
        {legend ? <Legend iconType="circle" formatter={(value) => <span className="text-xs text-gray-600">{String(value)}</span>} /> : null}
      </PieChart>
    </ResponsiveContainer>
  );
}

export function GroupAttendanceBars({ data }: { data: { name: string; percentage: number }[] }) {
  return (
    <ResponsiveContainer width="100%" height={Math.max(220, data.length * 44)}>
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 24, bottom: 0, left: 8 }}>
        <XAxis type="number" domain={[0, 100]} tick={axisStyle} axisLine={false} tickLine={false} unit="%" />
        <YAxis type="category" dataKey="name" width={140} tick={{ fontSize: 11, fill: 'rgb(var(--c-gray-500))' }} axisLine={false} tickLine={false} />
        <Tooltip contentStyle={tooltipStyle} formatter={(value) => [`${value}%`, 'Attendance']} />
        <Bar dataKey="percentage" fill={BRAND} radius={[0, 4, 4, 0]} maxBarSize={16} />
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Smooth area line without axes (payment methods card). */
export function Sparkline({ data, height = 110 }: { data: number[]; height?: number }) {
  const points = data.map((value, i) => ({ i, value }));
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={points} margin={{ top: 8, right: 0, bottom: 0, left: 0 }}>
        <defs>
          <linearGradient id="sparkFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={BRAND} stopOpacity={0.3} />
            <stop offset="100%" stopColor={BRAND} stopOpacity={0} />
          </linearGradient>
        </defs>
        <Area type="monotone" dataKey="value" stroke={BRAND} strokeWidth={2.5} fill="url(#sparkFill)" isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}
/** Smooth green activity line with a soft fill (dashboard "activity" card). */
const EXPENSE = 'rgb(var(--c-red-500))';
/** Income stays green whatever brand colour the centre picks (a red brand must not look like expenses). */
const INCOME = 'rgb(var(--c-emerald-500))';
const shortMoney = (v: number) =>
  v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1).replace(/\.0$/, '')}M` : v >= 1000 ? `${Math.round(v / 1000)}K` : String(v);

/** Income vs expenses as two smooth lines with soft fills (dashboard). */
export function IncomeExpenseChart({
  data,
  incomeLabel,
  expenseLabel,
  height = 260,
  formatValue = (v: number) => formatCurrency(v),
}: {
  data: { label: string; income: number; expense: number }[];
  incomeLabel: string;
  expenseLabel: string;
  height?: number | `${number}%`;
  formatValue?: (v: number) => string;
}) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 10, right: 8, bottom: 0, left: 0 }}>
        <defs>
          <linearGradient id="incomeFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={INCOME} stopOpacity={0.25} />
            <stop offset="100%" stopColor={INCOME} stopOpacity={0} />
          </linearGradient>
          <linearGradient id="expenseFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={EXPENSE} stopOpacity={0.18} />
            <stop offset="100%" stopColor={EXPENSE} stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke={GRID} vertical={false} />
        <XAxis dataKey="label" tick={axisStyle} axisLine={false} tickLine={false} dy={6} />
        <YAxis tick={axisStyle} axisLine={false} tickLine={false} width={44} tickFormatter={shortMoney} />
        <Tooltip
          contentStyle={tooltipStyle}
          formatter={(value, name) => [formatValue(Number(value)), name === 'income' ? incomeLabel : expenseLabel]}
        />
        <Area
          type="monotone"
          dataKey="income"
          name="income"
          stroke={INCOME}
          strokeWidth={2.5}
          fill="url(#incomeFill)"
          activeDot={{ r: 5, strokeWidth: 3, stroke: 'rgb(var(--card))', fill: INCOME }}
        />
        <Area
          type="monotone"
          dataKey="expense"
          name="expense"
          stroke={EXPENSE}
          strokeWidth={2.5}
          fill="url(#expenseFill)"
          activeDot={{ r: 5, strokeWidth: 3, stroke: 'rgb(var(--card))', fill: EXPENSE }}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function ActivityAreaChart({
  data,
  height = 250,
  formatValue = (v: number) => formatCurrency(v),
}: {
  data: { label: string; value: number }[];
  height?: number;
  formatValue?: (v: number) => string;
}) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 10, right: 8, bottom: 0, left: 0 }}>
        <defs>
          <linearGradient id="activityFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={BRAND} stopOpacity={0.28} />
            <stop offset="100%" stopColor={BRAND} stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke={GRID} vertical={false} />
        <XAxis dataKey="label" tick={axisStyle} axisLine={false} tickLine={false} dy={6} />
        <YAxis
          tick={axisStyle}
          axisLine={false}
          tickLine={false}
          width={44}
          tickFormatter={(v: number) => (v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1).replace(/\.0$/, '')}M` : v >= 1000 ? `${Math.round(v / 1000)}K` : String(v))}
        />
        <Tooltip contentStyle={tooltipStyle} formatter={(value) => [formatValue(Number(value)), '']} separator="" />
        <Area
          type="monotone"
          dataKey="value"
          stroke={BRAND}
          strokeWidth={2.5}
          fill="url(#activityFill)"
          activeDot={{ r: 5, strokeWidth: 3, stroke: 'rgb(var(--card))', fill: BRAND }}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}
