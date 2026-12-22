/** Contexto da criptografia do endereço de uma agenda .ics: o valor de uma agenda não serve em outra. */
export const agendaContext = (id: string) => `EventAgenda:${id}`;
