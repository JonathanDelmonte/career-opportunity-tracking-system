/** Falha numa conta externa, com texto pronto para a tela. */
export class OAuthError extends Error {
  constructor(
    /**
     * expired: a pessoa precisa conectar de novo; app: o aplicativo cadastrado não serve; scope: faltou a permissão;
     * attempt: a volta não corresponde a um pedido deste navegador; retry: falha de momento.
     */
    readonly kind: "expired" | "app" | "scope" | "attempt" | "retry",
    message: string,
    /** Quanto o serviço pediu para esperar, em ms. */
    readonly retryAfter: number | null = null,
  ) {
    super(message);
    this.name = "OAuthError";
  }
}
