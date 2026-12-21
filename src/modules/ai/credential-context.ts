/** Contexto de criptografia das chaves de IA (usado também pela rotação da chave mestra). */
export function aiCredentialContext(userId: string, provider: string): string {
  return `AiCredential:${userId}:${provider}`;
}
