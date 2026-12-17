-- AlterTable
ALTER TABLE "Lesson" ADD COLUMN     "contentSentAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "QuizAttempt" ADD COLUMN     "optionOrder" JSONB;

-- CreateTable
CREATE TABLE "TeacherBranch" (
    "teacherId" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TeacherBranch_pkey" PRIMARY KEY ("teacherId","branchId")
);

-- CreateTable
CREATE TABLE "CoursePlanItem" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "courseId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "passPercent" INTEGER NOT NULL DEFAULT 60,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CoursePlanItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CoursePlanMaterial" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "kind" "MaterialKind" NOT NULL,
    "text" TEXT,
    "storagePath" TEXT,
    "fileName" TEXT,
    "fileSize" INTEGER,
    "mimeType" TEXT,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CoursePlanMaterial_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CoursePlanQuestion" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "options" TEXT[],
    "correctIndex" INTEGER NOT NULL,

    CONSTRAINT "CoursePlanQuestion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TeacherBranch_branchId_idx" ON "TeacherBranch"("branchId");

-- CreateIndex
CREATE INDEX "CoursePlanItem_organizationId_idx" ON "CoursePlanItem"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "CoursePlanItem_courseId_position_key" ON "CoursePlanItem"("courseId", "position");

-- CreateIndex
CREATE INDEX "CoursePlanMaterial_itemId_position_idx" ON "CoursePlanMaterial"("itemId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "CoursePlanQuestion_itemId_position_key" ON "CoursePlanQuestion"("itemId", "position");

-- AddForeignKey
ALTER TABLE "TeacherBranch" ADD CONSTRAINT "TeacherBranch_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "Teacher"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeacherBranch" ADD CONSTRAINT "TeacherBranch_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoursePlanItem" ADD CONSTRAINT "CoursePlanItem_courseId_fkey" FOREIGN KEY ("courseId") REFERENCES "Course"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoursePlanMaterial" ADD CONSTRAINT "CoursePlanMaterial_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "CoursePlanItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoursePlanQuestion" ADD CONSTRAINT "CoursePlanQuestion_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "CoursePlanItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Existing teacher logins limited to branches: copy them to the teacher profile.
INSERT INTO "TeacherBranch" ("teacherId", "branchId")
SELECT t."id", ub."branchId" FROM "Teacher" t JOIN "UserBranch" ub ON ub."userId" = t."userId"
ON CONFLICT DO NOTHING;
