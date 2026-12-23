-- CreateEnum
CREATE TYPE "MarketReportKind" AS ENUM ('COUNTRIES', 'OCCUPATION');

-- AlterEnum
ALTER TYPE "AiTaskType" ADD VALUE 'MARKET_REPORT';

-- CreateTable
CREATE TABLE "MarketDataset" (
    "key" TEXT NOT NULL,
    "releasedAt" DATE,
    "contentHash" TEXT NOT NULL,
    "rowCount" INTEGER NOT NULL,
    "readAt" TIMESTAMP(3) NOT NULL,
    "changedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MarketDataset_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "MarketObservation" (
    "dataset" TEXT NOT NULL,
    "indicator" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "occupation" TEXT NOT NULL DEFAULT '',
    "segment" TEXT NOT NULL DEFAULT '',
    "period" TEXT NOT NULL,
    "value" DOUBLE PRECISION NOT NULL,
    "currency" TEXT,
    "sample" INTEGER,
    "flag" TEXT,

    CONSTRAINT "MarketObservation_pkey" PRIMARY KEY ("dataset","indicator","country","occupation","segment","period")
);

-- CreateTable
CREATE TABLE "MarketPreference" (
    "profileId" TEXT NOT NULL,
    "occupation" TEXT,
    "weights" JSONB,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MarketPreference_pkey" PRIMARY KEY ("profileId")
);

-- CreateTable
CREATE TABLE "MarketReport" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "kind" "MarketReportKind" NOT NULL,
    "title" TEXT NOT NULL,
    "params" JSONB NOT NULL,
    "data" JSONB NOT NULL,
    "analysis" JSONB,
    "analyzedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MarketReport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MarketObservation_indicator_country_idx" ON "MarketObservation"("indicator", "country");

-- CreateIndex
CREATE INDEX "MarketObservation_indicator_occupation_idx" ON "MarketObservation"("indicator", "occupation");

-- CreateIndex
CREATE INDEX "MarketReport_profileId_createdAt_idx" ON "MarketReport"("profileId", "createdAt");

-- AddForeignKey
ALTER TABLE "MarketPreference" ADD CONSTRAINT "MarketPreference_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketReport" ADD CONSTRAINT "MarketReport_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

