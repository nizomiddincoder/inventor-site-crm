// Test environment defaults — must be set before any src module is imported.
process.env.NODE_ENV = process.env.NODE_ENV ?? 'test';
process.env.BOT_TOKEN = process.env.BOT_TOKEN ?? '123456789:TEST_token_not_real_0123456789abcdef';
process.env.BOT_ORG_SLUG = process.env.BOT_ORG_SLUG ?? 'e2e-bot-org';
process.env.DATABASE_URL =
  process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5432/edu_crm?schema=public';
process.env.LOG_LEVEL = 'warn';
delete process.env.TELEGRAM_LEADS_CHAT_ID;
