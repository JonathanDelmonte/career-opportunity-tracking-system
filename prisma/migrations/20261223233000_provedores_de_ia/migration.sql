-- Provedores de IA: pausar sem apagar a chave e guardar até quando a cota do provedor está esgotada.
ALTER TABLE "AiCredential"
  ADD COLUMN "disabledAt" TIMESTAMP(3),
  ADD COLUMN "cooldownUntil" TIMESTAMP(3),
  ADD COLUMN "cooldownModel" TEXT;

-- Ordem de preferência dos provedores nas tarefas sem escolha própria.
ALTER TABLE "AiSettings" ADD COLUMN "providerOrder" TEXT[] DEFAULT ARRAY[]::TEXT[];
