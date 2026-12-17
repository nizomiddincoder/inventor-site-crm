import type { NextFunction, Request, RequestHandler, Response } from 'express';

/**
 * Minimal fixed-window in-memory rate limiter (per IP). No external
 * dependency — safe on any Node/Express version. For multi-instance
 * deployments swap the store for Redis.
 */
interface Bucket {
  count: number;
  resetAt: number;
}

export function rateLimit(options: {
  windowMs: number;
  limit: number;
  message?: { success: false; message: string };
}): RequestHandler {
  const buckets = new Map<string, Bucket>();

  // Periodic cleanup so long-running servers don't accumulate dead IPs.
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(key);
    }
  }, options.windowMs);
  timer.unref?.();

  return (req: Request, res: Response, next: NextFunction): void => {
    const key = req.ip ?? req.socket.remoteAddress ?? 'unknown';
    const now = Date.now();
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + options.windowMs };
      buckets.set(key, bucket);
    }
    bucket.count++;
    res.setHeader('RateLimit-Limit', String(options.limit));
    res.setHeader('RateLimit-Remaining', String(Math.max(0, options.limit - bucket.count)));
    res.setHeader('RateLimit-Reset', String(Math.ceil((bucket.resetAt - now) / 1000)));
    if (bucket.count > options.limit) {
      res.status(429).json(options.message ?? { success: false, message: 'Too many requests' });
      return;
    }
    next();
  };
}
