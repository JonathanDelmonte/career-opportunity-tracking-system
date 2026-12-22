/** Regra não atendida numa candidatura. A mensagem é mostrada à pessoa como está. */
export class ApplicationError extends Error {
  constructor(
    message: string,
    readonly code: "rule" | "limit" | "consent" | "not_configured" | "conflict" = "rule",
  ) {
    super(message);
    this.name = "ApplicationError";
  }
}
