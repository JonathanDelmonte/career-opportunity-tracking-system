/** Problema na tarefa que não adianta repetir (vaga removida, perfil sem itens...). A mensagem vai para a tela. */
export class AiTaskError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AiTaskError";
  }
}

/** A IA não pode ser usada neste perfil agora (sem consentimento, sem chave, menor sem autorização). */
export class AiAccessError extends Error {
  constructor(
    message: string,
    readonly reason: string,
  ) {
    super(message);
    this.name = "AiAccessError";
  }
}
