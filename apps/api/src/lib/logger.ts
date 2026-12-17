import pino from 'pino';
import { env } from '../config/env';

export const logger = pino({
  level: env.isProd ? 'info' : env.isDev ? 'debug' : 'warn',
  // Pretty transport (worker thread) only for interactive development;
  // in tests/prod the JSON stream is used to avoid worker hangs.
  transport: env.isDev
    ? {
        target: 'pino-pretty',
        options: { colorize: true, translateTime: 'HH:MM:ss', ignore: 'pid,hostname' },
      }
    : undefined,
  redact: ['req.headers.authorization', 'req.headers.cookie'],
});
