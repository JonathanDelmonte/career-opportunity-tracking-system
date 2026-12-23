-- Respostas das empresas por e-mail: reconhece as mensagens que falam de uma candidatura e pergunta à pessoa
-- antes de mudar qualquer coisa. Só lê a caixa de quem ligar a leitura, perfil por perfil.

-- Caixa ligada a um perfil: o script no Gmail da pessoa (token só como SHA-256) ou o Outlook, pela API.
CREATE TABLE "ReplyMailbox" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "tokenHash" TEXT,
    "tokenHint" TEXT,
    "grantId" TEXT,
    "lastSeenAt" TIMESTAMP(3),
    "checked" INTEGER NOT NULL DEFAULT 0,
    "recognized" INTEGER NOT NULL DEFAULT 0,
    "cursorAt" TIMESTAMP(3),
    "nextReadAt" TIMESTAMP(3),
    "leaseUntil" TIMESTAMP(3),
    "failures" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReplyMailbox_pkey" PRIMARY KEY ("id")
);

-- Mensagem reconhecida, à espera da confirmação ou já conferida. O conteúdo fica criptografado e some quando a
-- pessoa descarta; o que não é reconhecido não é guardado.
CREATE TABLE "CompanyReply" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "applicationId" TEXT,
    "messageKey" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "contentEnc" TEXT,
    "kind" TEXT NOT NULL,
    "evidence" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "warnings" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "candidateIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "interviewAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CompanyReply_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ReplyMailbox_tokenHash_key" ON "ReplyMailbox"("tokenHash");
CREATE UNIQUE INDEX "ReplyMailbox_grantId_key" ON "ReplyMailbox"("grantId");
CREATE INDEX "ReplyMailbox_nextReadAt_idx" ON "ReplyMailbox"("nextReadAt");
CREATE UNIQUE INDEX "ReplyMailbox_profileId_provider_key" ON "ReplyMailbox"("profileId", "provider");
CREATE INDEX "CompanyReply_profileId_status_receivedAt_idx" ON "CompanyReply"("profileId", "status", "receivedAt");
CREATE INDEX "CompanyReply_applicationId_receivedAt_idx" ON "CompanyReply"("applicationId", "receivedAt");
CREATE INDEX "CompanyReply_status_createdAt_idx" ON "CompanyReply"("status", "createdAt");
CREATE UNIQUE INDEX "CompanyReply_profileId_messageKey_key" ON "CompanyReply"("profileId", "messageKey");

ALTER TABLE "ReplyMailbox" ADD CONSTRAINT "ReplyMailbox_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReplyMailbox" ADD CONSTRAINT "ReplyMailbox_grantId_fkey" FOREIGN KEY ("grantId") REFERENCES "OAuthGrant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CompanyReply" ADD CONSTRAINT "CompanyReply_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CompanyReply" ADD CONSTRAINT "CompanyReply_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "Application"("id") ON DELETE CASCADE ON UPDATE CASCADE;
