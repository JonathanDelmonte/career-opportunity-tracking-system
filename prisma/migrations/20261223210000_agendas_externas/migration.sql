-- Agendas externas: grava os eventos salvos de um perfil no Google Agenda e no Outlook, com a conta da pessoa.
-- Nada acontece sem ela: cada perfil cadastra o aplicativo de login (ou usa o da instalação) e autoriza a conta.

-- Aplicativo de login que a pessoa registrou no Google ou na Microsoft. A chave secreta fica criptografada.
CREATE TABLE "OAuthApp" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "secretEnc" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OAuthApp_pkey" PRIMARY KEY ("id")
);

-- Autorização recebida da conta, para um uso só, com os tokens criptografados.
CREATE TABLE "OAuthGrant" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "refreshTokenEnc" TEXT NOT NULL,
    "accessTokenEnc" TEXT,
    "accessExpiresAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'ok',
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OAuthGrant_pkey" PRIMARY KEY ("id")
);

-- Calendário que o Farol criou na conta: o que vai para lá e quando conferir de novo.
CREATE TABLE "CalendarSync" (
    "grantId" TEXT NOT NULL,
    "calendarId" TEXT,
    "goneAt" TIMESTAMP(3),
    "includeApplications" BOOLEAN NOT NULL DEFAULT false,
    "reminders" BOOLEAN NOT NULL DEFAULT true,
    "fingerprint" TEXT,
    "nextSyncAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leaseUntil" TIMESTAMP(3),
    "failures" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "lastSyncAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CalendarSync_pkey" PRIMARY KEY ("grantId")
);

-- Cada compromisso gravado. A linha nasce antes do pedido: resposta perdida no caminho não vira repetição.
CREATE TABLE "CalendarEntry" (
    "syncId" TEXT NOT NULL,
    "uid" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "externalId" TEXT,
    "state" TEXT NOT NULL DEFAULT 'pending',
    "hash" TEXT,
    "endsAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CalendarEntry_pkey" PRIMARY KEY ("syncId","uid")
);

-- CreateIndex
CREATE UNIQUE INDEX "OAuthApp_profileId_provider_key" ON "OAuthApp"("profileId", "provider");

-- CreateIndex
CREATE UNIQUE INDEX "OAuthGrant_profileId_provider_purpose_key" ON "OAuthGrant"("profileId", "provider", "purpose");

-- CreateIndex
CREATE INDEX "CalendarSync_nextSyncAt_idx" ON "CalendarSync"("nextSyncAt");

-- AddForeignKey
ALTER TABLE "OAuthApp" ADD CONSTRAINT "OAuthApp_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OAuthGrant" ADD CONSTRAINT "OAuthGrant_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CalendarSync" ADD CONSTRAINT "CalendarSync_grantId_fkey" FOREIGN KEY ("grantId") REFERENCES "OAuthGrant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CalendarEntry" ADD CONSTRAINT "CalendarEntry_syncId_fkey" FOREIGN KEY ("syncId") REFERENCES "CalendarSync"("grantId") ON DELETE CASCADE ON UPDATE CASCADE;
