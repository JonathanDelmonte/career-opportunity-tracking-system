-- Versão do script que mandou o último alerta por e-mail. Quem já recebeu algum tem o primeiro, que não dizia a versão.
ALTER TABLE "EmailAlertInbox" ADD COLUMN "scriptVersion" INTEGER;
UPDATE "EmailAlertInbox" SET "scriptVersion" = 1 WHERE "lastReceivedAt" IS NOT NULL;
