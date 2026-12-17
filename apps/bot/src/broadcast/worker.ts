import type { Broadcast } from '@prisma/client';
import { prisma, logger } from '../db';
import { classifySendError, type BroadcastContentData } from './content';
import { parseAudience, resolveAudience } from './audience';
import type { RateLimiter } from './rate-limit';

/**
 * Broadcast queue (persistent in BroadcastRecipient):
 *   DRAFT/SCHEDULED --startBroadcast--> SENDING --processBroadcast--> COMPLETED
 *                                         └── admin cancel ──> CANCELLED (stops at next batch)
 * One worker per bot process sends all PENDING rows through a shared
 * RateLimiter (≤25 msg/s). Telegram 429 → wait retry_after and retry the
 * same chat; 403/400 → FAILED with a reason. After a restart, SENDING
 * broadcasts simply continue with their remaining PENDING rows.
 */

export interface DeliveryStats {
  total: number;
  sent: number;
  failed: number;
  failedByReason: Record<string, number>;
  durationSec: number;
}

export interface WorkerDeps {
  send: (content: BroadcastContentData, chatId: string) => Promise<void>;
  report: (broadcast: Broadcast, stats: DeliveryStats) => Promise<void>;
  limiter: RateLimiter;
  maxAttempts?: number;
  batchSize?: number;
}

export function contentOf(b: Broadcast): BroadcastContentData {
  return {
    type: b.contentType,
    text: b.text,
    entities: (b.entities as BroadcastContentData['entities']) ?? null,
    fileId: b.fileId,
  };
}

/** Resolve the audience NOW, enqueue one row per chat, mark SENDING. Returns recipient count (0 → nothing queued). */
export async function startBroadcast(broadcastId: string, now = new Date()): Promise<number> {
  const b = await prisma.broadcast.findUnique({ where: { id: broadcastId } });
  if (!b || (b.status !== 'DRAFT' && b.status !== 'SCHEDULED')) return 0;
  const targets = await resolveAudience(b.organizationId, parseAudience(b.audience));
  if (targets.length === 0) return 0;

  return prisma.$transaction(async (tx) => {
    // Claim: only one caller may move it out of DRAFT/SCHEDULED.
    const claimed = await tx.broadcast.updateMany({
      where: { id: b.id, status: { in: ['DRAFT', 'SCHEDULED'] } },
      data: { status: 'SENDING', startedAt: now, totalCount: targets.length, sentCount: 0, failedCount: 0 },
    });
    if (claimed.count !== 1) return 0;
    await tx.broadcastRecipient.createMany({
      data: targets.map((t) => ({ broadcastId: b.id, chatId: t.chatId, kind: t.kind })),
      skipDuplicates: true,
    });
    return targets.length;
  });
}

/** Start every SCHEDULED broadcast whose time has come. */
export async function startDueBroadcasts(organizationId: string, now = new Date()): Promise<string[]> {
  const due = await prisma.broadcast.findMany({
    where: { organizationId, status: 'SCHEDULED', scheduledAt: { lte: now } },
    select: { id: true, adminChatId: true },
    orderBy: { scheduledAt: 'asc' },
  });
  const started: string[] = [];
  for (const b of due) {
    const n = await startBroadcast(b.id, now);
    if (n > 0) started.push(b.id);
    else {
      // Audience became empty (e.g. channel removed) — close it so it is not retried forever.
      await prisma.broadcast.updateMany({
        where: { id: b.id, status: 'SCHEDULED' },
        data: { status: 'COMPLETED', startedAt: now, finishedAt: now },
      });
    }
  }
  return started;
}

async function finalize(b: Broadcast): Promise<DeliveryStats> {
  const rows = await prisma.broadcastRecipient.groupBy({
    by: ['status', 'error'],
    where: { broadcastId: b.id },
    _count: { _all: true },
  });
  const sent = rows.filter((r) => r.status === 'SENT').reduce((s, r) => s + r._count._all, 0);
  const failedRows = rows.filter((r) => r.status === 'FAILED');
  const failed = failedRows.reduce((s, r) => s + r._count._all, 0);
  const failedByReason: Record<string, number> = {};
  for (const r of failedRows) {
    const reason = (r.error ?? 'error').split(':')[0]!;
    failedByReason[reason] = (failedByReason[reason] ?? 0) + r._count._all;
  }
  const finishedAt = new Date();
  await prisma.broadcast.updateMany({
    where: { id: b.id, status: 'SENDING' },
    data: { status: 'COMPLETED', finishedAt, sentCount: sent, failedCount: failed },
  });
  const durationSec = b.startedAt ? Math.max(0, Math.round((finishedAt.getTime() - b.startedAt.getTime()) / 1000)) : 0;
  return { total: b.totalCount, sent, failed, failedByReason, durationSec };
}

/**
 * Send all PENDING recipients of one SENDING broadcast. Returns the final
 * stats, or null if it was cancelled meanwhile.
 */
export async function processBroadcast(broadcastId: string, deps: WorkerDeps): Promise<DeliveryStats | null> {
  const maxAttempts = deps.maxAttempts ?? 3;
  const batchSize = deps.batchSize ?? 50;

  for (;;) {
    const b = await prisma.broadcast.findUnique({ where: { id: broadcastId } });
    if (!b || b.status !== 'SENDING') return null; // cancelled / already finished
    const content = contentOf(b);

    const batch = await prisma.broadcastRecipient.findMany({
      where: { broadcastId, status: 'PENDING' },
      orderBy: { id: 'asc' },
      take: batchSize,
    });
    if (batch.length === 0) {
      const stats = await finalize(b);
      await deps.report(b, stats).catch((err) => logger.warn({ err }, 'broadcast report failed'));
      return stats;
    }

    for (const r of batch) {
      await deps.limiter.take();
      try {
        await deps.send(content, r.chatId.toString());
        await prisma.broadcastRecipient.update({
          where: { id: r.id },
          data: { status: 'SENT', sentAt: new Date(), attempts: { increment: 1 }, error: null },
        });
      } catch (err) {
        const f = classifySendError(err);
        const attempts = r.attempts + 1;
        if (!f.permanent && attempts < maxAttempts) {
          // 429: Telegram's retry_after; network hiccup: back off 1 s.
          deps.limiter.pause((f.retryAfterSec ?? 1) * 1000);
          await prisma.broadcastRecipient.update({
            where: { id: r.id },
            data: { attempts, error: `${f.reason}: ${f.description}`.slice(0, 300) },
          });
          continue; // stays PENDING → picked up again in the next batch
        }
        await prisma.broadcastRecipient.update({
          where: { id: r.id },
          data: { status: 'FAILED', attempts, error: `${f.reason}: ${f.description}`.slice(0, 300) },
        });
      }
    }
    // Keep live counters for the admin's list (/elonlar).
    const [sent, failed] = await Promise.all([
      prisma.broadcastRecipient.count({ where: { broadcastId, status: 'SENT' } }),
      prisma.broadcastRecipient.count({ where: { broadcastId, status: 'FAILED' } }),
    ]);
    await prisma.broadcast.updateMany({ where: { id: broadcastId, status: 'SENDING' }, data: { sentCount: sent, failedCount: failed } });
  }
}

/** Long-running loop: picks the oldest SENDING broadcast of the org, one at a time. */
export class BroadcastWorker {
  private running = false;
  private wake: (() => void) | null = null;

  constructor(
    private readonly organizationId: () => Promise<string>,
    private readonly deps: WorkerDeps,
    private readonly idleMs = 3000
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    void this.loop();
  }

  stop(): void {
    this.running = false;
    this.wake?.();
  }

  /** Call after queueing a broadcast so it starts without waiting for the idle timer. */
  poke(): void {
    this.wake?.();
  }

  private async loop(): Promise<void> {
    while (this.running) {
      try {
        const next = await prisma.broadcast.findFirst({
          where: { organizationId: await this.organizationId(), status: 'SENDING' },
          orderBy: { startedAt: 'asc' },
          select: { id: true },
        });
        if (next) {
          await processBroadcast(next.id, this.deps);
          continue;
        }
      } catch (err) {
        logger.error({ err }, 'broadcast worker error');
      }
      await new Promise<void>((resolve) => {
        const t = setTimeout(resolve, this.idleMs);
        this.wake = () => {
          clearTimeout(t);
          resolve();
        };
      });
      this.wake = null;
    }
  }
}
