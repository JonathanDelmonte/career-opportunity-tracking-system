/** O perfil de uma pessoa menor de idade, sem a autorização do responsável: cada tela diz o que fica parado. */
export const as = "caio";

const MISSING = "Falta a autorização do responsável";

export async function run({ step, go, see, screen, prepare }) {
  const { match, application } = await prepare("minorJob");
  const screens = {
    limites: ["/configuracoes/automacao", MISSING],
    automatico: ["/configuracoes/automacao?aba=automatico", MISSING],
    extensao: ["/configuracoes/integracoes/extensao", MISSING],
    gmail: ["/configuracoes/integracoes/gmail", MISSING],
    alertas: ["/configuracoes/integracoes/alertas", MISSING],
    agenda: ["/configuracoes/integracoes/agenda/google", MISSING],
    operacao: ["/operacoes/nova", MISSING],
    candidaturas: ["/candidaturas", "Escolha o currículo"],
    numeros: ["/candidaturas?ver=numeros", "Em preparação"],
    candidatura: [`/candidaturas/${application}`, MISSING],
    vaga: [`/oportunidades/${match}`, MISSING],
    painel: ["/painel", "16 anos"],
  };
  for (const [name, [path, text]] of Object.entries(screens))
    await step(`tela ${name}`, async () => {
      await go(path);
      await see(text);
      await screen(name);
    });
}
