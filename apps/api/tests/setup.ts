// Test environment defaults — must be set before any src module is imported.
process.env.NODE_ENV = process.env.NODE_ENV ?? 'test';
process.env.DATABASE_URL =
  process.env.DATABASE_URL ?? 'postgresql://postgres:postgres@localhost:5432/edu_crm?schema=public';
process.env.JWT_SECRET = process.env.JWT_SECRET ?? 'test-secret-value-at-least-16-chars';
process.env.JWT_ACCESS_TTL = process.env.JWT_ACCESS_TTL ?? '15m';
process.env.FRONTEND_URL = process.env.FRONTEND_URL ?? 'http://localhost:3000';
// Lead webhook (tests/integration/lead-webhook.test.ts creates an org with this slug).
process.env.LEAD_WEBHOOK_SECRET = 'test-webhook-secret-0123456789abcdef0123';
process.env.LEAD_WEBHOOK_ORG_SLUG = 'e2e-webhook-org';
delete process.env.TELEGRAM_BOT_TOKEN;
// Paid channel webhook (tests/integration/channel-subscriptions.test.ts)
process.env.PAID_CHANNEL_WEBHOOK_SECRET = 'test-paid-channel-secret-0123456789abcdef';
process.env.TELEGRAM_BOT_USERNAME = 'edu_test_bot';
