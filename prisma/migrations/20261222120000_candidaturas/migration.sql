-- CreateEnum
CREATE TYPE "ApplicationStage" AS ENUM ('SELECTED', 'RESUME_READY', 'AWAITING_APPROVAL', 'SENT', 'CONFIRMED', 'UNDER_REVIEW', 'INTERVIEW', 'APPROVED', 'REJECTED', 'CLOSED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "ApplicationChannel" AS ENUM ('FORM', 'PORTAL', 'EMAIL');

-- CreateEnum
CREATE TYPE "SubmissionMethod" AS ENUM ('EXTENSION', 'EMAIL', 'MANUAL');

-- CreateEnum
CREATE TYPE "SubmissionStatus" AS ENUM ('QUEUED', 'SENDING', 'SENT', 'UNCERTAIN', 'FAILED', 'CANCELED');

-- AlterEnum
ALTER TYPE "AiTaskType" ADD VALUE 'FORM_ANSWERS';

-- AlterTable
ALTER TABLE "AnswerBankEntry" ADD COLUMN     "reviewedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "Application" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "matchId" TEXT,
    "stage" "ApplicationStage" NOT NULL DEFAULT 'SELECTED',
    "stageChangedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "origin" TEXT NOT NULL DEFAULT 'MANUAL',
    "title" TEXT NOT NULL,
    "company" TEXT,
    "source" TEXT NOT NULL,
    "locationText" TEXT,
    "jobUrl" TEXT NOT NULL,
    "applyUrl" TEXT,
    "description" TEXT,
    "language" TEXT,
    "operationIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "channel" "ApplicationChannel" NOT NULL DEFAULT 'FORM',
    "platform" TEXT,
    "resumeId" TEXT,
    "coverLetterId" TEXT,
    "emailDraftEnc" TEXT,
    "notes" TEXT,
    "sentAt" TIMESTAMP(3),
    "respondedAt" TIMESTAMP(3),
    "interviewedAt" TIMESTAMP(3),
    "questionsAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Application_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApplicationAnswer" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "fieldType" TEXT NOT NULL,
    "options" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "required" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL DEFAULT 0,
    "answerEnc" TEXT,
    "origin" TEXT,
    "status" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ApplicationAnswer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApplicationFile" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "sourceKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ApplicationFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApplicationSubmission" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "method" "SubmissionMethod" NOT NULL,
    "status" "SubmissionStatus" NOT NULL,
    "approvedBy" TEXT NOT NULL DEFAULT 'PERSON',
    "approvedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notBefore" TIMESTAMP(3),
    "leaseUntil" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "sentAt" TIMESTAMP(3),
    "url" TEXT,
    "evidence" TEXT,
    "resumeTitle" TEXT,
    "resumeLanguage" TEXT,
    "resumeVersion" INTEGER,
    "resumeFileId" TEXT,
    "letterText" TEXT,
    "letterFileId" TEXT,
    "screenshotFileId" TEXT,
    "emailEnc" TEXT,
    "answersEnc" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ApplicationSubmission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApplicationEvent" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "actor" TEXT NOT NULL DEFAULT 'PERSON',
    "fromStage" "ApplicationStage",
    "toStage" "ApplicationStage",
    "summary" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ApplicationEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApplicationReminder" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "remindAt" TIMESTAMP(3) NOT NULL,
    "place" TEXT,
    "notes" TEXT,
    "notifiedAt" TIMESTAMP(3),
    "doneAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ApplicationReminder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApplicationSettings" (
    "profileId" TEXT NOT NULL,
    "dailyLimit" INTEGER NOT NULL DEFAULT 10,
    "weeklyLimit" INTEGER NOT NULL DEFAULT 40,
    "sourceDailyLimit" INTEGER NOT NULL DEFAULT 5,
    "operationDailyLimit" INTEGER NOT NULL DEFAULT 5,
    "minIntervalMinutes" INTEGER NOT NULL DEFAULT 2,
    "weekdays" INTEGER[] DEFAULT ARRAY[1, 2, 3, 4, 5, 6, 7]::INTEGER[],
    "windowStart" INTEGER NOT NULL DEFAULT 480,
    "windowEnd" INTEGER NOT NULL DEFAULT 1200,
    "timeZone" TEXT NOT NULL DEFAULT 'America/Sao_Paulo',
    "maxErrors" INTEGER NOT NULL DEFAULT 3,
    "consecutiveErrors" INTEGER NOT NULL DEFAULT 0,
    "pausedAt" TIMESTAMP(3),
    "pausedReason" TEXT,
    "formAutoSubmit" BOOLEAN NOT NULL DEFAULT false,
    "autoEnabled" BOOLEAN NOT NULL DEFAULT false,
    "autoCriteria" JSONB,
    "autoDailyMax" INTEGER NOT NULL DEFAULT 5,
    "autoOperationMax" INTEGER NOT NULL DEFAULT 3,
    "autoCoverLetter" BOOLEAN NOT NULL DEFAULT true,
    "autoSendEmail" BOOLEAN NOT NULL DEFAULT false,
    "autoLastRunAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ApplicationSettings_pkey" PRIMARY KEY ("profileId")
);

-- CreateTable
CREATE TABLE "ExtensionConnection" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "tokenHint" TEXT NOT NULL,
    "version" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3),

    CONSTRAINT "ExtensionConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmailSender" (
    "profileId" TEXT NOT NULL,
    "url" TEXT,
    "secretEnc" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "lastError" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "remainingQuota" INTEGER,
    "sentCount" INTEGER NOT NULL DEFAULT 0,
    "lastSentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmailSender_pkey" PRIMARY KEY ("profileId")
);

-- CreateIndex
CREATE UNIQUE INDEX "Application_matchId_key" ON "Application"("matchId");

-- CreateIndex
CREATE INDEX "Application_profileId_stage_idx" ON "Application"("profileId", "stage");

-- CreateIndex
CREATE INDEX "Application_profileId_sentAt_idx" ON "Application"("profileId", "sentAt");

-- CreateIndex
CREATE INDEX "Application_resumeId_idx" ON "Application"("resumeId");

-- CreateIndex
CREATE INDEX "Application_coverLetterId_idx" ON "Application"("coverLetterId");

-- CreateIndex
CREATE UNIQUE INDEX "ApplicationAnswer_applicationId_key_key" ON "ApplicationAnswer"("applicationId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "ApplicationFile_storageKey_key" ON "ApplicationFile"("storageKey");

-- CreateIndex
CREATE INDEX "ApplicationFile_profileId_createdAt_idx" ON "ApplicationFile"("profileId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ApplicationFile_profileId_sourceKey_key" ON "ApplicationFile"("profileId", "sourceKey");

-- CreateIndex
CREATE INDEX "ApplicationSubmission_applicationId_createdAt_idx" ON "ApplicationSubmission"("applicationId", "createdAt");

-- CreateIndex
CREATE INDEX "ApplicationSubmission_profileId_status_notBefore_idx" ON "ApplicationSubmission"("profileId", "status", "notBefore");

-- CreateIndex
CREATE INDEX "ApplicationSubmission_profileId_sentAt_idx" ON "ApplicationSubmission"("profileId", "sentAt");

-- CreateIndex
CREATE INDEX "ApplicationSubmission_method_status_notBefore_idx" ON "ApplicationSubmission"("method", "status", "notBefore");

-- CreateIndex
CREATE INDEX "ApplicationEvent_applicationId_createdAt_idx" ON "ApplicationEvent"("applicationId", "createdAt");

-- CreateIndex
CREATE INDEX "ApplicationReminder_applicationId_dueAt_idx" ON "ApplicationReminder"("applicationId", "dueAt");

-- CreateIndex
CREATE INDEX "ApplicationReminder_notifiedAt_doneAt_remindAt_idx" ON "ApplicationReminder"("notifiedAt", "doneAt", "remindAt");

-- CreateIndex
CREATE UNIQUE INDEX "ExtensionConnection_tokenHash_key" ON "ExtensionConnection"("tokenHash");

-- CreateIndex
CREATE INDEX "ExtensionConnection_profileId_idx" ON "ExtensionConnection"("profileId");

-- AddForeignKey
ALTER TABLE "Application" ADD CONSTRAINT "Application_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Application" ADD CONSTRAINT "Application_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "OpportunityMatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Application" ADD CONSTRAINT "Application_resumeId_fkey" FOREIGN KEY ("resumeId") REFERENCES "Resume"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Application" ADD CONSTRAINT "Application_coverLetterId_fkey" FOREIGN KEY ("coverLetterId") REFERENCES "CoverLetter"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApplicationAnswer" ADD CONSTRAINT "ApplicationAnswer_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "Application"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApplicationFile" ADD CONSTRAINT "ApplicationFile_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApplicationSubmission" ADD CONSTRAINT "ApplicationSubmission_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "Application"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApplicationSubmission" ADD CONSTRAINT "ApplicationSubmission_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApplicationSubmission" ADD CONSTRAINT "ApplicationSubmission_resumeFileId_fkey" FOREIGN KEY ("resumeFileId") REFERENCES "ApplicationFile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApplicationSubmission" ADD CONSTRAINT "ApplicationSubmission_letterFileId_fkey" FOREIGN KEY ("letterFileId") REFERENCES "ApplicationFile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApplicationSubmission" ADD CONSTRAINT "ApplicationSubmission_screenshotFileId_fkey" FOREIGN KEY ("screenshotFileId") REFERENCES "ApplicationFile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApplicationEvent" ADD CONSTRAINT "ApplicationEvent_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "Application"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApplicationReminder" ADD CONSTRAINT "ApplicationReminder_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "Application"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ApplicationSettings" ADD CONSTRAINT "ApplicationSettings_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExtensionConnection" ADD CONSTRAINT "ExtensionConnection_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailSender" ADD CONSTRAINT "EmailSender_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Respostas escritas ou editadas pela pessoa já foram conferidas; rascunhos da IA intocados, não.
UPDATE "AnswerBankEntry" SET "reviewedAt" = "updatedAt" WHERE "origin" <> 'AI' OR "updatedAt" > "createdAt" + INTERVAL '2 seconds';
