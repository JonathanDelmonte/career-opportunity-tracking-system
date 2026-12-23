/** Contexto (AAD) do conteúdo de uma resposta: um valor não serve em outro lugar. */
export const replyContext = (profileId: string, messageKey: string) => `CompanyReply.content:${profileId}:${messageKey}`;
