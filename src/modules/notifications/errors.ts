/** Erro com texto pronto para a tela. */
export class NoticeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NoticeError";
  }
}

/** Como terminou uma tentativa de envio por um canal. */
export type SendOutcome =
  | { kind: "ok" }
  /** Falha de momento: tenta de novo mais tarde. */
  | { kind: "retry"; message: string }
  /** O canal deixou de existir (aparelho desligado, bot bloqueado, script removido). */
  | { kind: "gone"; message: string }
  /** Recusado: tentar de novo daria no mesmo. */
  | { kind: "refused"; message: string };
