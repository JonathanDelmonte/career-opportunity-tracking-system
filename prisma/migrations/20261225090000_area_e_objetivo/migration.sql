-- AlterTable
ALTER TABLE "Opportunity" ADD COLUMN     "area" TEXT,
ADD COLUMN     "descriptionWords" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "placeWords" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "tagWords" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "titleWords" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "SearchOperation" ADD COLUMN     "areas" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "objective" TEXT;

-- CreateIndex
CREATE INDEX "Opportunity_area_idx" ON "Opportunity"("area");
