-- Stage 7 (feedback): additive columns. The SurveyResponse unique key gains moduleKey
-- (table added in this release, no data is changed or removed).
ALTER TABLE "Lead" ADD COLUMN "nextContactRemindedAt" TIMESTAMP(3);
ALTER TABLE "Attendance" ADD COLUMN "absenceNotifiedAt" TIMESTAMP(3);
ALTER TABLE "SurveyResponse" ADD COLUMN "moduleKey" TEXT NOT NULL DEFAULT '';
DROP INDEX "SurveyResponse_surveyId_studentId_groupId_key";
CREATE UNIQUE INDEX "SurveyResponse_surveyId_studentId_groupId_moduleKey_key" ON "SurveyResponse"("surveyId", "studentId", "groupId", "moduleKey");
