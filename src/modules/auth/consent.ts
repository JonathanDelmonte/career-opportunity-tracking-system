import { prisma } from "@/lib/db";
import { audit, type RequestMeta } from "@/modules/audit/audit";

interface PolicyVersion {
  version: string;
  changes: readonly string[];
}

/**
 * Versões da política de privacidade (src/app/(public)/privacidade), da mais nova para a mais antiga, com o
 * que cada uma acrescentou. Mudou a política? Acrescente uma versão no começo: todos aceitam de novo.
 */
const PRIVACY_POLICY_HISTORY: readonly [PolicyVersion, ...PolicyVersion[]] = [
  {
    version: "2026-12-26.3",
    changes: [
      "Acrescenta a ONU às fontes de vagas: o Farol baixa a lista inteira, sem dizer o que procura.",
      "Quando a fonte manda só um resumo, você pode colar o texto completo da vaga. Ele fica só no seu perfil, sem o seu nome e os seus contatos, e vai para a IA no lugar da descrição, se você usar a IA nessa vaga.",
    ],
  },
  {
    version: "2026-12-26.2",
    changes: [
      "Acrescenta o IEL Carreiras às fontes de vagas: o Farol baixa a lista inteira, sem dizer o que procura.",
      "Informa que a escolaridade que a vaga pede é comparada com a formação do perfil. Essa conta é feita dentro do Farol.",
    ],
  },
  {
    version: "2026-12-26",
    changes: [
      "Acrescenta a pesquisa avulsa de vagas. O Himalayas, o Jobicy, o serviço público de empregos da Suécia, a Adzuna e o Jooble recebem só as palavras e os lugares dela, como já recebiam os das operações, e nada do perfil. O Farol não guarda o texto da pesquisa: por dois dias, mantém uma impressão de cada consulta feita, que não mostra as palavras nem quem perguntou, para não repeti-la.",
      "Passa a citar a hospedagem e o banco de dados onde o Farol funciona, e que a hospedagem registra por pouco tempo os endereços abertos. O de uma pesquisa, de vagas ou de eventos, leva as palavras dela.",
    ],
  },
  {
    version: "2026-12-25",
    changes: [
      "Acrescenta o objetivo das operações de busca, um texto seu e opcional. Ele fica no perfil e não vai para nenhuma fonte de vagas ou de eventos. A IA só o lê, com os critérios da operação, quando você pede termos alternativos; antes, o Farol tira o nome, os contatos, a idade, a cidade e o estado que estiverem escritos nele.",
    ],
  },
  {
    version: "2026-12-23.6",
    changes: [
      "Acrescenta provedores de IA que você pode cadastrar: Cloudflare Workers AI, Vercel AI Gateway e um servidor seu, como um modelo no seu computador. Os dados enviados e a autorização de cada perfil continuam os mesmos. Com o modelo no seu próprio computador, o conteúdo não vai para nenhuma empresa de IA.",
    ],
  },
  {
    version: "2026-12-23.5",
    changes: [
      "Inclui o reconhecimento das respostas das empresas no seu e-mail, desligado até você ligar o Gmail ou o Outlook. No Gmail, um script seu, só de leitura, manda as mensagens que combinam com as suas candidaturas; no Outlook, a permissão alcança a caixa inteira, e o Farol abre só as que parecem falar de um processo seletivo. O que não for reconhecido não é guardado, e nada vai para uma IA.",
    ],
  },
  {
    version: "2026-12-23.4",
    changes: [
      "Inclui a gravação dos eventos salvos num calendário do Farol dentro da sua conta do Google ou da Microsoft, desligada até você conectar a conta. A permissão do Google alcança só esse calendário; a da Microsoft alcança todos os seus, mas o Farol só lê e muda o dele.",
    ],
  },
  {
    version: "2026-12-23.3",
    changes: [
      "Inclui os avisos fora do Farol, desligados até você ligar cada canal: nos seus aparelhos, pelo serviço de entrega do navegador (Google, Apple, Mozilla ou Microsoft), que não vê o texto; no e-mail da sua conta, pelo seu Gmail; e no Telegram, por um bot seu, sem criptografia de ponta a ponta.",
    ],
  },
  {
    version: "2026-12-23.2",
    changes: [
      "Acrescenta fontes de vagas: Remote OK, Jobicy, comunidades de tecnologia no GitHub, o serviço público de empregos da Suécia e os quadros de empresas no SmartRecruiters, Workable, Recruitee e Personio. O Jobicy e o serviço da Suécia recebem as palavras-chave da busca; as outras não recebem nada.",
    ],
  },
  {
    version: "2026-12-23",
    changes: [
      "Inclui a inteligência de mercado: a profissão e os pesos que você escolhe e os relatórios que salva.",
      "Informa que a nota dos países usa os idiomas, a nacionalidade, as autorizações de trabalho, a residência e a idade do perfil, e que essa conta é feita dentro do Farol.",
      "Informa que as estatísticas vêm de fontes públicas, que não recebem nenhum dado seu, e que a leitura de um relatório por IA recebe só os números dele.",
    ],
  },
  {
    version: "2026-12-22.3",
    changes: [
      "Inclui os eventos e o calendário: eventos encontrados, salvos e cadastrados, observações, lembretes e as agendas que você acompanha.",
      "Inclui a busca de eventos na web pela Tavily, opcional e com a sua chave. Ela recebe só o texto da busca (assunto, lugar e período) e pode usá-lo para melhorar os serviços dela.",
      "Inclui a leitura, pela IA, das páginas de eventos encontradas na web, nos perfis que autorizaram a IA. Vão o texto público da página e o da busca, sem dados do perfil.",
      "Inclui a assinatura do calendário por outros aplicativos: quem tiver o endereço vê os eventos do perfil. Você decide se cria, troca ou desliga esse endereço.",
    ],
  },
  {
    version: "2026-12-22.2",
    changes: [
      "Inclui as candidaturas: etapas, documentos enviados, perguntas e respostas dos formulários, lembretes, observações e histórico.",
      "Inclui a extensão do navegador, que preenche os formulários no seu navegador, com a sua autorização. Alguns sites de vagas já recebem o currículo e as respostas durante o preenchimento, antes do Enviar.",
      "Inclui o envio de candidaturas por e-mail pela sua conta do Gmail. O Farol não recebe acesso à conta nem lê os seus e-mails.",
      "Inclui o modo automático, que prepara candidaturas pelos seus critérios. Elas esperam a sua aprovação, a não ser que você também ligue o envio de e-mails sem confirmação.",
      "Informa que respostas sobre raça, gênero, deficiência, religião e outros dados sensíveis nunca são preenchidas nem guardadas, e por quanto tempo ficam os registros das candidaturas.",
    ],
  },
  {
    version: "2026-12-22",
    changes: ["Inclui a leitura de currículo com IA na importação: quando você pede, o texto do arquivo vai ao provedor sem nome, contato, endereço, cidade, documentos, nascimento e links."],
  },
  {
    version: "2026-12-21",
    changes: [
      "Inclui as buscas de vagas, os alertas por e-mail e o registro de vagas por link, com o que cada um envia e recebe.",
      "Inclui o uso de inteligência artificial: só com a sua chave de API e a autorização de cada perfil, enviando apenas dados profissionais, nunca nome, contato, endereço, documentos ou data de nascimento.",
      "Informa que os provedores de IA ficam fora do Brasil (transferência internacional) e por quanto tempo o Farol guarda tarefas e registros de uso da IA.",
    ],
  },
];

/** Versão vigente. */
export const PRIVACY_POLICY_VERSION = PRIVACY_POLICY_HISTORY[0].version;

/** O que mudou desde a versão mais nova que a pessoa já aceitou; tudo, se ela aceitou uma anterior a este histórico. */
export function privacyPolicyChanges(accepted: readonly string[]): string[] {
  const last = PRIVACY_POLICY_HISTORY.findIndex((v) => accepted.includes(v.version));
  return PRIVACY_POLICY_HISTORY.slice(0, last === -1 ? undefined : last).flatMap((v) => v.changes);
}

/** A pessoa aceitou a versão vigente da política e não revogou o aceite? */
export async function hasCurrentPrivacyConsent(userId: string): Promise<boolean> {
  const c = await prisma.consent.findFirst({
    where: { userId, kind: "privacy_policy", version: PRIVACY_POLICY_VERSION, revokedAt: null },
    select: { id: true },
  });
  return Boolean(c);
}

/** Registra o aceite feito pela própria pessoa (cadastro ou primeiro acesso de conta criada pelo administrador). */
export async function acceptPrivacyPolicy(userId: string, meta: RequestMeta): Promise<void> {
  if (await hasCurrentPrivacyConsent(userId)) return;
  await prisma.consent.create({ data: { userId, kind: "privacy_policy", version: PRIVACY_POLICY_VERSION } });
  await audit({ action: "consent.privacy_policy.accept", userId, metadata: { version: PRIVACY_POLICY_VERSION }, ...meta });
}
