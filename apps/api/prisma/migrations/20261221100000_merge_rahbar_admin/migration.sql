-- The Rahbar and the branch Admin are one role now: the Admin, stored as ORG_ADMIN.
-- A former branch Admin keeps the branch assigned to them (UserBranch), so they still see only that branch.
UPDATE "User" SET "role" = 'ORG_ADMIN' WHERE "role" = 'MANAGER';
