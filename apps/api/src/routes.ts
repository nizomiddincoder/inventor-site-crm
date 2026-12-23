import { Router } from 'express';
import { authenticate, requirePermission } from './middleware/auth';
import { metaAdminRouter, metaWebhookRouter } from './modules/meta/meta.routes';
import { systemSettingsRouter } from './modules/system-settings/system-settings.routes';
import { aiAssistantRouter } from './modules/ai-assistant/ai-assistant.routes';
import { feedbackRouter, publicSurveysRouter } from './modules/feedback/feedback.routes';
import { marketingRouter } from './modules/marketing/marketing.routes';
import { authRouter } from './modules/auth/auth.routes';
import { rateLimit } from './lib/rate-limit';
import { env } from './config/env';
import { NotFoundError } from './lib/errors';

// Strict per-IP limit for auth endpoints (brute-force protection).
const authLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  message: { success: false, message: 'Too many login attempts. Try again in a minute.' },
});
// Self-signup creates a whole organization — keep it rare per IP.
const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  message: { success: false, message: 'Too many sign-ups from this address. Try again later.' },
});
const telegramLoginStartLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 10,
  message: { success: false, message: 'Too many sign-in requests. Try again in a few minutes.' },
});
const telegramLoginPollLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  message: { success: false, message: 'Too many login attempts. Try again in a minute.' },
});
import { leadsRouter } from './modules/leads/leads.routes';
import { leadWebhookGate } from './modules/leads/lead-webhook';
import { studentsRouter, enrollmentsRouter } from './modules/students/students.routes';
import { coursesRouter } from './modules/courses/courses.routes';
import { groupsRouter } from './modules/groups/groups.routes';
import { teachersRouter } from './modules/teachers/teachers.routes';
import { roomsRouter } from './modules/rooms/rooms.routes';
import { branchesRouter } from './modules/branches/branches.routes';
import { portalRouter, portalAccessRouter } from './modules/portal/portal.routes';
import { guestRouter } from './modules/guest/guest.routes';
import { coinsRouter } from './modules/coins/coins.routes';
import { channelsRouter } from './modules/channels/channels.routes';
import { scheduleRouter } from './modules/schedule/schedule.routes';
import { attendanceRouter } from './modules/attendance/attendance.routes';
import { quizzesRouter } from './modules/quizzes/quizzes.routes';
import { lessonsRouter } from './modules/lessons/lessons.routes';
import { coursePlansRouter } from './modules/course-plans/course-plans.routes';
import { chatRouter } from './modules/chat/chat.routes';
import { teacherStatsRouter } from './modules/teacher-stats/teacher-stats.routes';
import { paymentsRouter } from './modules/payments/payments.routes';
import { paymentRequestsRouter } from './modules/payments/payment-requests.routes';
import { providerWebhooksRouter } from './modules/payments/providers/registry';
import { channelSubscriptionsWebhook } from './modules/channel-subscriptions/channel-subscriptions.routes';
import { debtsRouter } from './modules/debts/debts.routes';
import { expensesRouter, expenseCategoriesRouter } from './modules/expenses/expenses.routes';
import { incomesRouter } from './modules/incomes/incomes.routes';
import { reportsRouter } from './modules/reports/reports.routes';
import { dashboardRouter } from './modules/dashboard/dashboard.routes';
import { notificationsRouter } from './modules/notifications/notifications.routes';
import { searchRouter } from './modules/search/search.routes';
import { usersRouter } from './modules/users/users.routes';
import { organizationsRouter } from './modules/organizations/organizations.routes';
import { activityRouter } from './modules/activity/activity.routes';
import { uploadsRouter } from './modules/uploads/uploads.routes';
import { staffDocumentsRouter } from './modules/staff-documents/staff-documents.routes';
import { accountRouter } from './modules/account/account.routes';
import { billingRouter } from './modules/billing/billing.routes';
import { platformRouter } from './modules/platform/platform.routes';
import { siteRouter } from './modules/site/site.routes';
import { publicLeadsRouter } from './modules/site/public-leads';
import { inboxRouter } from './modules/inbox/inbox.routes';
import { studentTelegramLinkRouter } from './modules/students/telegram-link';
import { sitePublicRouter } from './modules/site/site-public';
import { requireFeature, assertFeature } from './lib/plan';
import { PLAN_FEATURES as F } from '@edu-crm/shared';

export function apiRouter(): Router {
  const router = Router();

  // Own account (name / login email / password). Lives under /auth so the
  // refresh cookie (path /api/auth) is sent and the current session can be
  // kept when other sessions are revoked after a password change.
  router.use('/auth/account', authLimiter, authenticate, accountRouter);
  // /auth/me needs the bearer token; the rest of /auth is public.
  router.get('/auth/me', authenticate);

  // Public auth endpoints (login/refresh/logout/forgot) — no bearer token,
  // but with a strict rate limit for brute-force protection.
  router.post('/auth/register', registerLimiter);
  // "Sign in with Telegram": starting sends a Telegram message — keep it rare per IP;
  // the browser then polls every 2-3 s while waiting (its own, looser limit).
  router.post('/auth/telegram-login/start', telegramLoginStartLimiter);
  router.use('/auth', (req, res, next) =>
    req.path === '/telegram-login/poll' ? telegramLoginPollLimiter(req, res, next) : authLimiter(req, res, next)
  );
  router.use('/auth', authRouter);

  // ManyChat lead webhook: POST /leads with X-Webhook-Secret is handled here;
  // without that header the request continues to the JWT-protected leadsRouter.
  router.post('/leads', leadWebhookGate);

  // Payment provider callbacks (Payme/Click later) — no JWT, providers verify
  // their own signatures. Empty until a provider with webhookRouter() is registered.
  router.use('/payments/providers', providerWebhooksRouter());

  // Paid Telegram channel: the website reports subscription payments (secret header, no JWT).
  router.use('/channel-subscriptions', channelSubscriptionsWebhook);

  // Public website data (no auth; only the SITE_ORG_SLUG centre's published content).
  router.use('/public/site', sitePublicRouter);
  router.use('/public/leads', publicLeadsRouter);
  // Instagram webhook (signed by Meta, no login)
  router.use('/meta', metaWebhookRouter);
  // Survey answers by the one-time link (no login)
  router.use('/public/surveys', publicSurveysRouter);

  // Everything below requires a valid access token.
  router.use(authenticate);
  // Every file download (`…/export`, `?format=csv`) additionally needs `data.export` — teachers never get it.
  const exportGate = requirePermission('data.export');
  router.use((req, res, next) =>
    /\/export\/?$/.test(req.path) || req.query.format === 'csv'
      ? exportGate(req, res, (err?: unknown) => (err ? next(err) : assertFeature(req.user?.organizationId, F.REPORTS).then(() => next(), next)))
      : next()
  );
  // Own subscription (works even when the centre is blocked — see middleware/auth.ts).
  router.use(
    '/billing',
    (_req, _res, next) => next(env.TARIFFS_ENABLED ? undefined : new NotFoundError('Billing is turned off')),
    requirePermission('billing.manage'),
    billingRouter
  );
  // Platform owner's admin panel.
  router.use('/platform', requirePermission('orgs.manage'), platformRouter);
  // Tariff features (lib/plan.ts). Base CRM is always available.
  router.use('/students/:id/portal-access', requireFeature(F.STUDENT_PORTAL));
  router.use('/portal/coins', requireFeature(F.COINS));
  router.use(['/portal/lessons', '/portal/quiz-attempts', '/lessons', '/course-plans', '/quizzes'], requireFeature(F.MATERIALS));
  router.use('/portal', requireFeature(F.STUDENT_PORTAL));
  router.use('/coins', requireFeature(F.COINS));
  router.use('/channels', requireFeature(F.BROADCASTS));
  router.use(['/expenses', '/expense-categories', '/incomes'], requireFeature(F.FINANCE));
  router.use('/teacher-stats', requireFeature(F.TEACHER_KPI));
  router.use('/reports', requireFeature(F.REPORTS));
  router.use('/leads', leadsRouter);
  router.use('/students/:id/portal-access', portalAccessRouter);
  router.use('/students/:id/telegram-link', studentTelegramLinkRouter);
  router.use('/students', studentsRouter);
  router.use('/portal', portalRouter);
  router.use('/guest', guestRouter);
  router.use('/coins', coinsRouter);
  router.use('/channels', channelsRouter);
  router.use('/enrollments', enrollmentsRouter);
  router.use('/courses', coursesRouter);
  router.use('/groups', groupsRouter);
  router.use('/teachers', teachersRouter);
  router.use('/rooms', roomsRouter);
  router.use('/branches', branchesRouter);
  router.use('/schedule', scheduleRouter);
  router.use('/attendance', attendanceRouter);
  router.use('/quizzes', quizzesRouter);
  router.use('/lessons', lessonsRouter);
  router.use('/course-plans', coursePlansRouter);
  router.use('/chat', chatRouter);
  router.use('/teacher-stats', teacherStatsRouter);
  router.use('/payments', paymentsRouter);
  router.use('/payment-requests', paymentRequestsRouter);
  router.use('/debts', debtsRouter);
  router.use('/expenses', expensesRouter);
  router.use('/expense-categories', expenseCategoriesRouter);
  router.use('/incomes', incomesRouter);
  router.use('/reports', reportsRouter);
  router.use('/dashboard', dashboardRouter);
  router.use('/notifications', notificationsRouter);
  router.use('/search', searchRouter);
  router.use('/users', usersRouter);
  router.use('/organizations', organizationsRouter);
  router.use('/activity', activityRouter);
  router.use('/uploads', uploadsRouter);
  router.use('/staff-documents', staffDocumentsRouter);
  router.use('/site', siteRouter());
  router.use('/inbox', inboxRouter);
  router.use('/integrations/meta', metaAdminRouter);
  router.use('/system-settings', systemSettingsRouter);
  router.use('/ai-assistant', aiAssistantRouter);
  router.use('/feedback', feedbackRouter);
  router.use('/marketing', marketingRouter);

  return router;
}
