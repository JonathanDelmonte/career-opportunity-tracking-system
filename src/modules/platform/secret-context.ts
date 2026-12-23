/** Contexto que amarra cada segredo da instalação ao seu nome (ver src/lib/crypto.ts). */
export const platformSecretContext = (key: string) => `PlatformSecret:${key}`;
