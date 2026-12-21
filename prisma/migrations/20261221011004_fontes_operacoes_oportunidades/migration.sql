-- CreateEnum
CREATE TYPE "MatchStatus" AS ENUM ('NEW', 'SAVED', 'DISCARDED');

-- CreateEnum
CREATE TYPE "OperationStatus" AS ENUM ('ACTIVE', 'PAUSED');

-- CreateEnum
CREATE TYPE "RunTrigger" AS ENUM ('SCHEDULE', 'MANUAL');

-- CreateEnum
CREATE TYPE "RunStatus" AS ENUM ('RUNNING', 'SUCCESS', 'PARTIAL', 'FAILED');

-- CreateTable
CREATE TABLE "SourceFeed" (
    "key" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "ref" TEXT,
    "label" TEXT,
    "lastAttemptAt" TIMESTAMP(3),
    "lastSuccessAt" TIMESTAMP(3),
    "nextFetchAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leaseUntil" TIMESTAMP(3),
    "lastStatus" TEXT,
    "lastError" TEXT,
    "consecutiveErrors" INTEGER NOT NULL DEFAULT 0,
    "itemCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SourceFeed_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "Opportunity" (
    "id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "feedKey" TEXT,
    "ownerProfileId" TEXT,
    "url" TEXT NOT NULL,
    "sourceUrl" TEXT,
    "title" TEXT NOT NULL,
    "company" TEXT,
    "locationText" TEXT,
    "countryCodes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "remoteScope" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "workMode" "WorkMode",
    "contractType" "ContractType",
    "employmentText" TEXT,
    "seniority" TEXT,
    "category" TEXT,
    "language" TEXT,
    "requiredLanguages" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "restrictions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "salaryMin" INTEGER,
    "salaryMax" INTEGER,
    "salaryCurrency" TEXT,
    "salaryPeriod" "SalaryPeriod",
    "salaryText" TEXT,
    "description" TEXT,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "visaSponsorship" BOOLEAN,
    "postedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),
    "dedupKey" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "canonicalId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Opportunity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OpportunityMatch" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "opportunityId" TEXT NOT NULL,
    "status" "MatchStatus" NOT NULL DEFAULT 'NEW',
    "operationIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "foundVia" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "eligibilityStatus" TEXT,
    "eligibility" JSONB,
    "eligibilityKey" TEXT,
    "firstMatchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastMatchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "seenAt" TIMESTAMP(3),
    "statusChangedAt" TIMESTAMP(3),

    CONSTRAINT "OpportunityMatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SearchOperation" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" "OperationStatus" NOT NULL DEFAULT 'ACTIVE',
    "autoRun" BOOLEAN NOT NULL DEFAULT true,
    "notify" BOOLEAN NOT NULL DEFAULT true,
    "keywords" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "excludedKeywords" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "searchDescription" BOOLEAN NOT NULL DEFAULT false,
    "countries" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "cities" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "workModes" "WorkMode"[] DEFAULT ARRAY[]::"WorkMode"[],
    "contractTypes" "ContractType"[] DEFAULT ARRAY[]::"ContractType"[],
    "seniorities" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "languages" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "salaryMin" INTEGER,
    "salaryCurrency" TEXT,
    "salaryPeriod" "SalaryPeriod",
    "maxAgeDays" INTEGER DEFAULT 30,
    "sources" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "boards" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sourceState" JSONB,
    "lastRunAt" TIMESTAMP(3),
    "lastRunStatus" TEXT,
    "nextRunAt" TIMESTAMP(3),
    "leaseUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SearchOperation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SearchRun" (
    "id" TEXT NOT NULL,
    "operationId" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "trigger" "RunTrigger" NOT NULL,
    "status" "RunStatus" NOT NULL DEFAULT 'RUNNING',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "sources" JSONB NOT NULL DEFAULT '[]',
    "matched" INTEGER NOT NULL DEFAULT 0,
    "created" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "SearchRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SourceCredential" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "secretEnc" TEXT NOT NULL,
    "settings" JSONB,
    "lastCheckedAt" TIMESTAMP(3),
    "lastStatus" TEXT,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SourceCredential_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SourceUsage" (
    "scope" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "requests" INTEGER NOT NULL DEFAULT 0,
    "userId" TEXT,

    CONSTRAINT "SourceUsage_pkey" PRIMARY KEY ("scope","day")
);

-- CreateTable
CREATE TABLE "EmailAlertInbox" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "tokenHint" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastReceivedAt" TIMESTAMP(3),
    "emailsReceived" INTEGER NOT NULL DEFAULT 0,
    "jobsFound" INTEGER NOT NULL DEFAULT 0,
    "emailsWithoutJobs" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "EmailAlertInbox_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SourceFeed_nextFetchAt_idx" ON "SourceFeed"("nextFetchAt");

-- CreateIndex
CREATE INDEX "Opportunity_feedKey_closedAt_idx" ON "Opportunity"("feedKey", "closedAt");

-- CreateIndex
CREATE INDEX "Opportunity_dedupKey_idx" ON "Opportunity"("dedupKey");

-- CreateIndex
CREATE INDEX "Opportunity_canonicalId_idx" ON "Opportunity"("canonicalId");

-- CreateIndex
CREATE INDEX "Opportunity_closedAt_lastSeenAt_idx" ON "Opportunity"("closedAt", "lastSeenAt");

-- CreateIndex
CREATE UNIQUE INDEX "Opportunity_source_externalId_key" ON "Opportunity"("source", "externalId");

-- CreateIndex
CREATE INDEX "OpportunityMatch_profileId_status_firstMatchedAt_idx" ON "OpportunityMatch"("profileId", "status", "firstMatchedAt");

-- CreateIndex
CREATE INDEX "OpportunityMatch_profileId_eligibilityStatus_idx" ON "OpportunityMatch"("profileId", "eligibilityStatus");

-- CreateIndex
CREATE UNIQUE INDEX "OpportunityMatch_profileId_opportunityId_key" ON "OpportunityMatch"("profileId", "opportunityId");

-- CreateIndex
CREATE INDEX "SearchOperation_profileId_idx" ON "SearchOperation"("profileId");

-- CreateIndex
CREATE INDEX "SearchOperation_status_autoRun_nextRunAt_idx" ON "SearchOperation"("status", "autoRun", "nextRunAt");

-- CreateIndex
CREATE INDEX "SearchRun_operationId_startedAt_idx" ON "SearchRun"("operationId", "startedAt");

-- CreateIndex
CREATE INDEX "SearchRun_profileId_startedAt_idx" ON "SearchRun"("profileId", "startedAt");

-- CreateIndex
CREATE UNIQUE INDEX "SourceCredential_userId_source_key" ON "SourceCredential"("userId", "source");

-- CreateIndex
CREATE INDEX "SourceUsage_userId_idx" ON "SourceUsage"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "EmailAlertInbox_profileId_key" ON "EmailAlertInbox"("profileId");

-- CreateIndex
CREATE UNIQUE INDEX "EmailAlertInbox_tokenHash_key" ON "EmailAlertInbox"("tokenHash");

-- AddForeignKey
ALTER TABLE "Opportunity" ADD CONSTRAINT "Opportunity_canonicalId_fkey" FOREIGN KEY ("canonicalId") REFERENCES "Opportunity"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Opportunity" ADD CONSTRAINT "Opportunity_ownerProfileId_fkey" FOREIGN KEY ("ownerProfileId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpportunityMatch" ADD CONSTRAINT "OpportunityMatch_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpportunityMatch" ADD CONSTRAINT "OpportunityMatch_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "Opportunity"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SearchOperation" ADD CONSTRAINT "SearchOperation_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SearchRun" ADD CONSTRAINT "SearchRun_operationId_fkey" FOREIGN KEY ("operationId") REFERENCES "SearchOperation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SourceCredential" ADD CONSTRAINT "SourceCredential_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SourceUsage" ADD CONSTRAINT "SourceUsage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailAlertInbox" ADD CONSTRAINT "EmailAlertInbox_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
