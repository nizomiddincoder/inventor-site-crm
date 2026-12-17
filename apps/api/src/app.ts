import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import { ZodError } from 'zod';
import { Prisma } from '@prisma/client';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import { apiRouter } from './routes';
import { env } from './config/env';
import { logger } from './lib/logger';
import { AppError, NotFoundError, UnauthorizedError } from './lib/errors';
import { rateLimit } from './lib/rate-limit';
import { staticUploadsDir } from './modules/uploads/uploads.routes';

export function createApp(): express.Express {
  const app = express();

  app.set('trust proxy', 1);
  // Serialize BigInt (raw queries) as numbers in all JSON responses.
  app.set('json replacer', (_key: string, value: unknown) => {
    if (typeof value === 'bigint') return Number(value);
    return value;
  });

  // Prisma Decimal.toJSON() returns strings (toJSON runs before any replacer),
  // so walk response payloads and convert Decimals to real numbers.
  const decimalsToNumbers = (value: unknown): unknown => {
    if (value instanceof Prisma.Decimal) return value.toNumber();
    if (Array.isArray(value)) return value.map(decimalsToNumbers);
    if (value !== null && typeof value === 'object' && !(value instanceof Date) && !Buffer.isBuffer(value)) {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value)) out[k] = decimalsToNumbers(v);
      return out;
    }
    return value;
  };
  app.use((req, res, next) => {
    const originalJson = res.json.bind(res);
    res.json = ((data?: unknown) => originalJson(decimalsToNumbers(data))) as typeof res.json;
    next();
  });

  // Security headers
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));

  // CORS — the Next.js server proxies /api server-side, so browser clients are
  // same-origin; CORS is only needed for external API consumers (e.g. scripts).
  const origins = env.FRONTEND_URL.split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  app.use(
    cors({
      origin: origins.length === 1 ? origins[0] : origins,
      credentials: true,
    })
  );

  app.use(
    express.json({
      limit: '2mb',
      // Meta signs the raw request body (X-Hub-Signature-256): keep it for the webhook only.
      verify: (req, _res, buf) => {
        if (req.url?.startsWith('/api/meta/')) (req as typeof req & { rawBody?: Buffer }).rawBody = Buffer.from(buf);
      },
    })
  );
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());

  // Request logging
  app.use((req, _res, next) => {
    if (req.path !== '/health') {
      logger.debug({ method: req.method, path: req.path }, 'request');
    }
    next();
  });

  // Global API rate limit
  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 300,
    message: { success: false, message: 'Too many requests, please slow down' },
  });

  app.use('/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  // User uploads: never executable as a page (old SVGs may still be on disk).
  app.use(
    '/uploads',
    (_req, res, next) => {
      res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
      res.setHeader('X-Content-Type-Options', 'nosniff');
      next();
    },
    express.static(staticUploadsDir(), { maxAge: '1d', fallthrough: true })
  );

  app.use('/api', apiLimiter, apiRouter());

  app.use((_req, _res, next) => {
    next(new NotFoundError('Endpoint not found'));
  });

  // Central error handler
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ZodError) {
      res.status(422).json({
        success: false,
        message: 'Validation failed',
        errors: err.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
      });
      return;
    }
    if (err instanceof multer.MulterError) {
      res.status(413).json({
        success: false,
        message: err.code === 'LIMIT_FILE_SIZE' ? `File exceeds ${env.UPLOAD_MAX_MB}MB limit` : err.message,
      });
      return;
    }
    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      if (err.code === 'P2002') {
        res.status(409).json({ success: false, message: 'A record with this value already exists' });
        return;
      }
      if (err.code === 'P2025') {
        res.status(404).json({ success: false, message: 'Record not found' });
        return;
      }
    }
    if (err instanceof jwt.TokenExpiredError) {
      res.status(401).json({ success: false, message: 'Session expired' });
      return;
    }
    if (err instanceof UnauthorizedError) {
      res.status(401).json({ success: false, message: err.message });
      return;
    }
    if (err instanceof AppError) {
      res.status(err.status).json({
        success: false,
        message: err.message,
        ...(err.code ? { code: err.code } : {}),
        ...(err.errors ? { errors: err.errors } : {}),
      });
      return;
    }

    logger.error({ err, path: req.path }, 'Unhandled error');
    res.status(500).json({
      success: false,
      message: env.isProd ? 'Internal server error' : String((err as Error)?.message ?? err),
    });
  });

  return app;
}
