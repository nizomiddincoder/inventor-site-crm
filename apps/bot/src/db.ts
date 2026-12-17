import { PrismaClient } from '@prisma/client';
import pino from 'pino';
import { env } from './config';

export const prisma = new PrismaClient({
  log: env.isProd ? ['error'] : ['warn', 'error'],
});

export const logger = pino({
  level: env.LOG_LEVEL,
  redact: ['token', 'BOT_TOKEN'],
});
