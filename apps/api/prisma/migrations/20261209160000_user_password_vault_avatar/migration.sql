-- Admin-issued password, encrypted (AES-256-GCM) so the Super admin can look it up; NULL once the user changes it.
ALTER TABLE "User" ADD COLUMN "passwordEnc" TEXT;
-- Staff profile photo
ALTER TABLE "User" ADD COLUMN "avatarUrl" TEXT;
