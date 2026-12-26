-- AlterTable
ALTER TABLE "Opportunity" ADD COLUMN     "schooling" TEXT[] DEFAULT ARRAY[]::TEXT[];
