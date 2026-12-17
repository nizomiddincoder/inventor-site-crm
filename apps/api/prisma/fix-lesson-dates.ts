/* eslint-disable no-console */
/**
 * One-off repair for lessons generated BEFORE the calendar-day fix
 * (2026-10-14). The old generator wrote server-local midnight into the DATE
 * column, so on a UTC+5 server (Tashkent) every generated lesson landed one
 * day EARLY. Lessons created from the web form were stored correctly.
 *
 * Decision is made per group, using only lessons whose times equal the
 * group's weekly times (i.e. generated ones):
 *   - all on the group's weekdays            → correct, untouched
 *   - all on the weekday BEFORE them          → shifted, moved +1 day
 *   - mixed                                   → reported, fix by hand
 *
 * Usage (take a backup first — scripts/backup-db.*):
 *   npx tsx prisma/fix-lesson-dates.ts           # dry run: only prints
 *   npx tsx prisma/fix-lesson-dates.ts --apply   # writes changes
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const APPLY = process.argv.includes('--apply');

const iso = (d: Date) => d.toISOString().slice(0, 10);
const plusDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1));

async function main() {
  const groups = await prisma.group.findMany({
    select: {
      id: true, name: true, days: true, startTime: true, endTime: true,
      lessons: { select: { id: true, date: true, startTime: true, endTime: true } },
    },
  });

  let moved = 0;
  const ambiguous: string[] = [];
  const conflicts: string[] = [];

  for (const g of groups) {
    const generated = g.lessons.filter((l) => l.startTime === g.startTime && l.endTime === g.endTime);
    if (generated.length === 0 || g.days.length === 0) continue;

    const onDays = generated.every((l) => g.days.includes(l.date.getUTCDay()));
    if (onDays) continue;
    const shiftedDays = g.days.map((d) => (d + 6) % 7);
    const allShifted = generated.every((l) => shiftedDays.includes(l.date.getUTCDay()));
    if (!allShifted) {
      ambiguous.push(`${g.name} (${g.id}): ${generated.length} lessons, mixed weekdays`);
      continue;
    }

    const movingIds = new Set(generated.map((l) => l.id));
    const staying = new Set(g.lessons.filter((l) => !movingIds.has(l.id)).map((l) => `${iso(l.date)} ${l.startTime}`));
    const plan = generated
      .map((l) => ({ id: l.id, from: l.date, to: plusDay(l.date), time: l.startTime }))
      .filter((p) => {
        if (staying.has(`${iso(p.to)} ${p.time}`)) {
          conflicts.push(`${g.name}: ${iso(p.from)} → ${iso(p.to)} ${p.time} already has a lesson`);
          return false;
        }
        return true;
      });

    console.log(`${APPLY ? 'MOVE' : 'would move'}  ${g.name}: ${plan.length} lessons (+1 day), e.g. ${plan.slice(0, 3).map((p) => `${iso(p.from)}→${iso(p.to)}`).join(', ')}`);
    if (APPLY && plan.length) {
      // Move latest first so consecutive lessons never pass through each other's slot.
      await prisma.$transaction(
        [...plan].sort((a, b) => b.from.getTime() - a.from.getTime()).map((p) =>
          prisma.lesson.update({ where: { id: p.id }, data: { date: p.to } })
        )
      );
    }
    moved += plan.length;
  }

  console.log('');
  console.log(`${APPLY ? 'Moved' : 'Would move'}: ${moved} lessons`);
  if (ambiguous.length) console.log(`Ambiguous groups (check by hand):\n  ${ambiguous.join('\n  ')}`);
  if (conflicts.length) console.log(`Skipped (target day taken):\n  ${conflicts.join('\n  ')}`);
  if (!APPLY && moved) console.log('\nDry run only. Re-run with --apply after taking a backup.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
