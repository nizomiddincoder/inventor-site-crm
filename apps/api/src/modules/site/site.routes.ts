import { Router } from 'express';
import { PLAN_FEATURES } from '@edu-crm/shared';
import { requirePermission } from '../../middleware/auth';
import { requireFeature } from '../../lib/plan';
import { requireAny } from './common';
import { siteAdminRouter } from './site-admin';
import { siteContentRouter } from './site-content';
import { siteCoursesRouter } from './site-courses';
import { siteRevisionsRouter } from './site-revisions';

/**
 * CRM side of the public website: /api/site/*
 *   Admin (MANAGER): site.read / site.write / site.settings / content.publish
 *   Teacher:         mentor.self — own mentor profile + curriculum proposals (/site/me)
 *   Rahbar:          none of these (sees the marketing reports only)
 */
export function siteRouter(): Router {
  const router = Router();
  router.use(requireFeature(PLAN_FEATURES.WEBSITE));
  router.use(requireAny('site.read', 'mentor.self'));
  // Teacher self-service and the approvals queue (own permission checks).
  router.use(siteRevisionsRouter);
  // Image upload is shared by Admin and teachers.
  router.use(siteAdminRouter);
  router.use(requirePermission('site.read'));
  router.use('/courses', siteCoursesRouter);
  router.use(siteContentRouter);
  return router;
}
