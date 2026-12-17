-- Working hours and average lesson length of the centre (capacity planning on the Rahbar dashboard)
ALTER TABLE "Organization"
  ADD COLUMN "workStart" TEXT NOT NULL DEFAULT '09:00',
  ADD COLUMN "workEnd" TEXT NOT NULL DEFAULT '21:00',
  ADD COLUMN "lessonMinutes" INTEGER NOT NULL DEFAULT 120;
