'use client';

import { useMemo } from 'react';
import clsx from 'clsx';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export const L = {
  uz: {
    weekShort: ['Ya', 'Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh'],
    monthsShort: ['Yan', 'Fev', 'Mar', 'Apr', 'May', 'Iyn', 'Iyl', 'Avg', 'Sen', 'Okt', 'Noy', 'Dek'],
    months: ['Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun', 'Iyul', 'Avgust', 'Sentabr', 'Oktabr', 'Noyabr', 'Dekabr'],
  },
  en: {
    weekShort: ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'],
    monthsShort: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
    months: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  },
  ru: {
    weekShort: ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'],
    monthsShort: ['Янв', 'Фев', 'Мар', 'Апр', 'Май', 'Июн', 'Июл', 'Авг', 'Сен', 'Окт', 'Ноя', 'Дек'],
    months: ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'],
  },
};

export const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Month calendar (Monday first); highlights today, the picked day and days that have lessons. */
export function MiniCalendar({
  marked,
  lang,
  cursor,
  onCursor,
  selected,
  onSelect,
}: {
  marked: Map<string, number>;
  lang: 'uz' | 'ru' | 'en';
  cursor: Date;
  onCursor: (d: Date) => void;
  selected: string;
  onSelect: (key: string, d: Date, el: HTMLElement) => void;
}) {
  const today = new Date();
  const loc = L[lang];

  const cells = useMemo(() => {
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const offset = (first.getDay() + 6) % 7; // Monday = 0
    const start = new Date(first);
    start.setDate(first.getDate() - offset);
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return d;
    });
  }, [cursor]);

  const weekHeader = [...loc.weekShort.slice(1), loc.weekShort[0]];
  const todayKey = dayKey(today);
  const shift = (n: number) => onCursor(new Date(cursor.getFullYear(), cursor.getMonth() + n, 1));

  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between">
        <p className="text-[13px] font-semibold text-gray-900">
          {loc.months[cursor.getMonth()]} {cursor.getFullYear()}
        </p>
        <div className="flex gap-1">
          <button onClick={() => shift(-1)} className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700" aria-label="Previous month">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button onClick={() => shift(1)} className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700" aria-label="Next month">
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>
      <div className="grid grid-cols-7 gap-y-0.5 text-center">
        {weekHeader.map((w) => (
          <span key={w} className="pb-0.5 text-[10.5px] font-medium text-gray-400">
            {w}
          </span>
        ))}
        {cells.map((d) => {
          const key = dayKey(d);
          const inMonth = d.getMonth() === cursor.getMonth();
          const isToday = key === todayKey;
          const isSelected = key === selected;
          const count = marked.get(key) ?? 0;
          return (
            <button
              key={key}
              type="button"
              onClick={(e) => onSelect(key, d, e.currentTarget)}
              data-cal-day
              aria-pressed={isSelected}
              aria-label={`${d.getDate()} ${loc.months[d.getMonth()]}${count ? ` · ${count}` : ''}`}
              className="group flex flex-col items-center focus:outline-none"
            >
              <span
                className={clsx(
                  'flex h-[26px] w-[26px] items-center justify-center rounded-lg text-[11.5px] font-medium transition-all',
                  isSelected
                    ? 'bg-primary font-semibold text-primary-fg shadow-md'
                    : isToday
                      ? 'font-semibold text-brand-600 ring-1 ring-inset ring-brand-400'
                      : inMonth
                        ? 'text-gray-700 group-hover:bg-brand-50 group-hover:text-brand-600'
                        : 'text-gray-300 group-hover:bg-gray-50',
                  'group-focus-visible:ring-2 group-focus-visible:ring-brand-400'
                )}
              >
                {d.getDate()}
              </span>
              <span className={clsx('h-1 w-1 rounded-full', count && !isSelected ? 'bg-brand-500' : 'bg-transparent')} />
            </button>
          );
        })}
      </div>
    </div>
  );
}
