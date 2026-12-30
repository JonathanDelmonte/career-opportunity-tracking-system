-- Quando a pessoa baixou cada versão do currículo pela última vez. A origem não basta: uma versão pode
-- nascer guardada à mão ou usada numa candidatura e só depois ser baixada.
ALTER TABLE "ResumeVersion" ADD COLUMN "downloadedAt" TIMESTAMP(3);

UPDATE "ResumeVersion" SET "downloadedAt" = "createdAt" WHERE "origin" = 'EXPORT' AND "label" IS DISTINCT FROM 'Usado em candidatura';

-- O histórico da conta tem todos os downloads, inclusive os repetidos e os de versões antigas.
UPDATE "ResumeVersion" v SET "downloadedAt" = d."last"
FROM (
  SELECT "entityId", "metadata"->>'version' AS "number", MAX("createdAt") AS "last"
  FROM "AuditLog" WHERE "action" = 'resume.export' GROUP BY 1, 2
) d
WHERE d."entityId" = v."resumeId" AND d."number" = v."number"::text;
