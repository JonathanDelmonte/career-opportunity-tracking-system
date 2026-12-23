/** Contextos de criptografia dos canais de aviso (usados também na rotação da MASTER_KEY). */
export const pushDeviceContext = (userId: string) => `PushDevice:${userId}`;
export const telegramTokenContext = (userId: string) => `TelegramLink:${userId}:token`;
export const telegramChatContext = (userId: string) => `TelegramLink:${userId}:chat`;
