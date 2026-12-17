-- AlterEnum
ALTER TYPE "ExperienceType" ADD VALUE 'EXTENSION';

-- AlterEnum
ALTER TYPE "ResumeTemplate" ADD VALUE 'PROFESSIONAL';

-- AlterTable
ALTER TABLE "Education" ADD COLUMN     "degree" TEXT,
ADD COLUMN     "state" TEXT;

-- AlterTable
ALTER TABLE "Experience" ADD COLUMN     "client" TEXT,
ADD COLUMN     "projectName" TEXT,
ADD COLUMN     "repositoryUrl" TEXT,
ADD COLUMN     "technologies" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "url" TEXT;

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "isLive" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "technologies" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "Resume" ALTER COLUMN "template" SET DEFAULT 'PROFESSIONAL';

-- AlterTable
ALTER TABLE "Skill" ADD COLUMN     "group" TEXT;
