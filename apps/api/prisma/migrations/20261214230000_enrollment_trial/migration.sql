-- A trial enrollment owes nothing until the group's trial lessons are over.
ALTER TABLE "Enrollment" ADD COLUMN "trial" BOOLEAN NOT NULL DEFAULT false;
