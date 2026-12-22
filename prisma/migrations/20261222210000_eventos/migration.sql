-- CreateEnum
CREATE TYPE "OperationKind" AS ENUM ('JOBS', 'EVENTS');

-- CreateEnum
CREATE TYPE "EventFormat" AS ENUM ('ONSITE', 'ONLINE', 'HYBRID');

-- CreateEnum
CREATE TYPE "EventStatus" AS ENUM ('SCHEDULED', 'POSTPONED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SavedEventStatus" AS ENUM ('SAVED', 'INTERESTED', 'REGISTERED', 'ATTENDED');

-- AlterEnum
ALTER TYPE "AiTaskType" ADD VALUE 'EVENT_EXTRACTION';

-- AlterTable
ALTER TABLE "SearchOperation" ADD COLUMN     "eventCategories" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "eventFormats" "EventFormat"[] DEFAULT ARRAY[]::"EventFormat"[],
ADD COLUMN     "excludedCountries" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "freeOnly" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "horizonDays" INTEGER,
ADD COLUMN     "intervalMinutes" INTEGER,
ADD COLUMN     "kind" "OperationKind" NOT NULL DEFAULT 'JOBS';

-- AlterTable
ALTER TABLE "SourceFeed" ADD COLUMN     "emptyPages" JSONB;

-- CreateTable
CREATE TABLE "Event" (
    "id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "feedKey" TEXT,
    "seriesKey" TEXT,
    "ownerProfileId" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "url" TEXT,
    "sourceUrl" TEXT,
    "registrationUrl" TEXT,
    "registrationDeadline" TIMESTAMP(3),
    "cfpUrl" TEXT,
    "cfpEndsAt" TIMESTAMP(3),
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3),
    "allDay" BOOLEAN NOT NULL DEFAULT false,
    "timeZone" TEXT,
    "lastsUntil" TIMESTAMP(3) NOT NULL,
    "format" "EventFormat",
    "venue" TEXT,
    "address" TEXT,
    "city" TEXT,
    "cityKey" TEXT,
    "region" TEXT,
    "countryCode" TEXT,
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "isFree" BOOLEAN,
    "priceMin" DOUBLE PRECISION,
    "priceMax" DOUBLE PRECISION,
    "priceCurrency" TEXT,
    "priceText" TEXT,
    "organizer" TEXT,
    "audience" TEXT,
    "requirements" TEXT,
    "minAge" INTEGER,
    "maxAge" INTEGER,
    "language" TEXT,
    "categories" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" "EventStatus" NOT NULL DEFAULT 'SCHEDULED',
    "soldOut" BOOLEAN NOT NULL DEFAULT false,
    "missing" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "searchText" TEXT NOT NULL DEFAULT '',
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "nextCheckAt" TIMESTAMP(3),
    "checkError" TEXT,
    "pageFacts" JSONB,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "missingSince" TIMESTAMP(3),
    "dedupKey" TEXT NOT NULL,
    "urlKey" TEXT,
    "contentHash" TEXT NOT NULL,
    "canonicalId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EventChange" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "before" TEXT,
    "after" TEXT,
    "detectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EventChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EventMatch" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "operationIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "firstMatchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastMatchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "seenAt" TIMESTAMP(3),
    "dismissedAt" TIMESTAMP(3),

    CONSTRAINT "EventMatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SavedEvent" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "status" "SavedEventStatus" NOT NULL DEFAULT 'SAVED',
    "statusChangedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notes" TEXT,
    "defaultReminders" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SavedEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CalendarReminder" (
    "id" TEXT NOT NULL,
    "savedEventId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "lead" INTEGER,
    "remindAt" TIMESTAMP(3) NOT NULL,
    "notifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CalendarReminder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CalendarSettings" (
    "profileId" TEXT NOT NULL,
    "leadDays" INTEGER[] DEFAULT ARRAY[7, 3, 1, 0]::INTEGER[],
    "deadlineLeadDays" INTEGER[] DEFAULT ARRAY[3, 1]::INTEGER[],
    "remindAtMinutes" INTEGER NOT NULL DEFAULT 540,
    "notifyChanges" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CalendarSettings_pkey" PRIMARY KEY ("profileId")
);

-- CreateTable
CREATE TABLE "CalendarFeed" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "tokenHint" TEXT NOT NULL,
    "includeApplications" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastReadAt" TIMESTAMP(3),
    "readCount" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "CalendarFeed_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EventAgenda" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "feedKey" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "urlEnc" TEXT,
    "urlHint" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EventAgenda_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EventWebPage" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "operationId" TEXT,
    "query" TEXT NOT NULL,
    "queryKey" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "snippet" TEXT,
    "content" TEXT,
    "status" TEXT NOT NULL DEFAULT 'FOUND',
    "eventIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "dismissedAt" TIMESTAMP(3),
    "foundAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EventWebPage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Event_lastsUntil_idx" ON "Event"("lastsUntil");

-- CreateIndex
CREATE INDEX "Event_feedKey_idx" ON "Event"("feedKey");

-- CreateIndex
CREATE INDEX "Event_seriesKey_idx" ON "Event"("seriesKey");

-- CreateIndex
CREATE INDEX "Event_ownerProfileId_idx" ON "Event"("ownerProfileId");

-- CreateIndex
CREATE INDEX "Event_dedupKey_idx" ON "Event"("dedupKey");

-- CreateIndex
CREATE INDEX "Event_urlKey_idx" ON "Event"("urlKey");

-- CreateIndex
CREATE INDEX "Event_canonicalId_idx" ON "Event"("canonicalId");

-- CreateIndex
CREATE INDEX "Event_nextCheckAt_idx" ON "Event"("nextCheckAt");

-- CreateIndex
CREATE UNIQUE INDEX "Event_source_externalId_key" ON "Event"("source", "externalId");

-- CreateIndex
CREATE INDEX "EventChange_eventId_detectedAt_idx" ON "EventChange"("eventId", "detectedAt");

-- CreateIndex
CREATE INDEX "EventMatch_profileId_dismissedAt_seenAt_idx" ON "EventMatch"("profileId", "dismissedAt", "seenAt");

-- CreateIndex
CREATE INDEX "EventMatch_eventId_idx" ON "EventMatch"("eventId");

-- CreateIndex
CREATE UNIQUE INDEX "EventMatch_profileId_eventId_key" ON "EventMatch"("profileId", "eventId");

-- CreateIndex
CREATE INDEX "SavedEvent_eventId_idx" ON "SavedEvent"("eventId");

-- CreateIndex
CREATE UNIQUE INDEX "SavedEvent_profileId_eventId_key" ON "SavedEvent"("profileId", "eventId");

-- CreateIndex
CREATE INDEX "CalendarReminder_savedEventId_idx" ON "CalendarReminder"("savedEventId");

-- CreateIndex
CREATE INDEX "CalendarReminder_notifiedAt_remindAt_idx" ON "CalendarReminder"("notifiedAt", "remindAt");

-- CreateIndex
CREATE UNIQUE INDEX "CalendarFeed_profileId_key" ON "CalendarFeed"("profileId");

-- CreateIndex
CREATE UNIQUE INDEX "CalendarFeed_tokenHash_key" ON "CalendarFeed"("tokenHash");

-- CreateIndex
CREATE INDEX "EventAgenda_feedKey_idx" ON "EventAgenda"("feedKey");

-- CreateIndex
CREATE UNIQUE INDEX "EventAgenda_profileId_feedKey_key" ON "EventAgenda"("profileId", "feedKey");

-- CreateIndex
CREATE INDEX "EventWebPage_profileId_queryKey_idx" ON "EventWebPage"("profileId", "queryKey");

-- CreateIndex
CREATE INDEX "EventWebPage_foundAt_idx" ON "EventWebPage"("foundAt");

-- CreateIndex
CREATE UNIQUE INDEX "EventWebPage_profileId_url_key" ON "EventWebPage"("profileId", "url");

-- AddForeignKey
ALTER TABLE "Event" ADD CONSTRAINT "Event_canonicalId_fkey" FOREIGN KEY ("canonicalId") REFERENCES "Event"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Event" ADD CONSTRAINT "Event_ownerProfileId_fkey" FOREIGN KEY ("ownerProfileId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventChange" ADD CONSTRAINT "EventChange_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventMatch" ADD CONSTRAINT "EventMatch_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventMatch" ADD CONSTRAINT "EventMatch_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SavedEvent" ADD CONSTRAINT "SavedEvent_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SavedEvent" ADD CONSTRAINT "SavedEvent_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CalendarReminder" ADD CONSTRAINT "CalendarReminder_savedEventId_fkey" FOREIGN KEY ("savedEventId") REFERENCES "SavedEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CalendarSettings" ADD CONSTRAINT "CalendarSettings_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CalendarFeed" ADD CONSTRAINT "CalendarFeed_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventAgenda" ADD CONSTRAINT "EventAgenda_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventWebPage" ADD CONSTRAINT "EventWebPage_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
