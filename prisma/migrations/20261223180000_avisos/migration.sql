-- Avisos fora do Farol: celular e computador (Web Push), e-mail e Telegram.
-- Tudo começa desligado: sem um canal ligado pela pessoa, os avisos continuam só dentro do Farol.

-- CreateEnum
CREATE TYPE "NoticeStatus" AS ENUM ('PENDING', 'SENDING', 'SENT', 'FAILED', 'SKIPPED');

-- "dedupeKey": o mesmo fato (uma fonte fora do ar, uma chave recusada) avisa uma vez só.
ALTER TABLE "Notification" ADD COLUMN     "dedupeKey" TEXT,
ADD COLUMN     "kind" TEXT;

-- Cada operação escolhe se os avisos dela também saem do Farol.
ALTER TABLE "SearchOperation" ADD COLUMN     "notifyOutside" BOOLEAN NOT NULL DEFAULT true;

-- Assuntos, canais e horários da conta.
CREATE TABLE "NoticeSettings" (
    "userId" TEXT NOT NULL,
    "choices" JSONB,
    "emailProfileId" TEXT,
    "emailMode" TEXT NOT NULL DEFAULT 'digest',
    "digestMinutes" INTEGER NOT NULL DEFAULT 480,
    "quietFrom" INTEGER,
    "quietTo" INTEGER,
    "timeZone" TEXT NOT NULL DEFAULT 'America/Sao_Paulo',
    "discreet" BOOLEAN NOT NULL DEFAULT false,
    "searchReport" BOOLEAN NOT NULL DEFAULT false,
    "lastReportAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NoticeSettings_pkey" PRIMARY KEY ("userId")
);

-- Escolhas próprias de um perfil; sem linha aqui, valem as da conta.
CREATE TABLE "ProfileNotices" (
    "profileId" TEXT NOT NULL,
    "choices" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProfileNotices_pkey" PRIMARY KEY ("profileId")
);

-- Aparelhos que recebem avisos pelo navegador, com o endereço de entrega criptografado.
CREATE TABLE "PushDevice" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "service" TEXT NOT NULL,
    "endpointHash" TEXT NOT NULL,
    "subscriptionEnc" TEXT NOT NULL,
    "lastSentAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PushDevice_pkey" PRIMARY KEY ("id")
);

-- Bot do Telegram da própria pessoa, com o token e a conversa criptografados.
CREATE TABLE "TelegramLink" (
    "userId" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "botUsername" TEXT NOT NULL,
    "tokenEnc" TEXT NOT NULL,
    "chatEnc" TEXT,
    "codeHash" TEXT,
    "codeExpiresAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'pending',
    "lastError" TEXT,
    "lastSentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TelegramLink_pkey" PRIMARY KEY ("userId")
);

-- Fila de entrega: um envio por aviso e canal, com novas tentativas.
CREATE TABLE "NoticeDelivery" (
    "id" TEXT NOT NULL,
    "notificationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "digest" BOOLEAN NOT NULL DEFAULT false,
    "status" "NoticeStatus" NOT NULL DEFAULT 'PENDING',
    "notBefore" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leaseUntil" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NoticeDelivery_pkey" PRIMARY KEY ("id")
);

-- Segredos da instalação gerados pelo próprio Farol (a chave que identifica os avisos), criptografados.
CREATE TABLE "PlatformSecret" (
    "key" TEXT NOT NULL,
    "valueEnc" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlatformSecret_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "PushDevice_endpointHash_key" ON "PushDevice"("endpointHash");

-- CreateIndex
CREATE INDEX "PushDevice_userId_idx" ON "PushDevice"("userId");

-- CreateIndex
CREATE INDEX "NoticeDelivery_status_notBefore_idx" ON "NoticeDelivery"("status", "notBefore");

-- CreateIndex
CREATE INDEX "NoticeDelivery_userId_createdAt_idx" ON "NoticeDelivery"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "NoticeDelivery_notificationId_channel_key" ON "NoticeDelivery"("notificationId", "channel");

-- CreateIndex
CREATE UNIQUE INDEX "Notification_userId_dedupeKey_key" ON "Notification"("userId", "dedupeKey");

-- AddForeignKey
ALTER TABLE "NoticeSettings" ADD CONSTRAINT "NoticeSettings_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NoticeSettings" ADD CONSTRAINT "NoticeSettings_emailProfileId_fkey" FOREIGN KEY ("emailProfileId") REFERENCES "Profile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProfileNotices" ADD CONSTRAINT "ProfileNotices_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PushDevice" ADD CONSTRAINT "PushDevice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelegramLink" ADD CONSTRAINT "TelegramLink_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NoticeDelivery" ADD CONSTRAINT "NoticeDelivery_notificationId_fkey" FOREIGN KEY ("notificationId") REFERENCES "Notification"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NoticeDelivery" ADD CONSTRAINT "NoticeDelivery_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
