/** Contexto de criptografia das chaves de API das fontes (usado também pela rotação de chaves). */
export function credentialContext(userId: string, source: string): string {
  return `SourceCredential:${userId}:${source}`;
}
