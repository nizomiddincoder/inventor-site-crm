-- Web-uploaded lesson material file (served from /uploads/materials, sent to students by the bot)
ALTER TABLE "LessonMaterial" ADD COLUMN "storagePath" TEXT;
