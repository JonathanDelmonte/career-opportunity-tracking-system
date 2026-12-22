import type { Metadata } from "next";
import type { ReactNode } from "react";
import { PRIVACY_POLICY_VERSION } from "@/modules/auth/service";

export const metadata: Metadata = { title: "Política de privacidade" };

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-base font-semibold text-fg">{title}</h2>
      <div className="flex flex-col gap-3 text-sm leading-relaxed text-fg-muted [&_strong]:font-medium [&_strong]:text-fg [&_ul]:flex [&_ul]:list-disc [&_ul]:flex-col [&_ul]:gap-1.5 [&_ul]:pl-5">
        {children}
      </div>
    </section>
  );
}

export default function PrivacyPolicyPage() {
  return (
    <article className="flex flex-col gap-9">
      <header>
        <p className="mb-2 text-xs font-medium uppercase tracking-[0.08em] text-fg-subtle">Versão {PRIVACY_POLICY_VERSION}</p>
        <h1 className="text-[26px] font-semibold tracking-tight text-fg">Política de privacidade</h1>
        <p className="mt-2 text-sm leading-relaxed text-fg-muted">
          O Farol é um software instalado e operado por quem o utiliza. Esta política descreve como esta instalação trata dados pessoais, em
          conformidade com a Lei Geral de Proteção de Dados (Lei nº 13.709/2018 — LGPD).
        </p>
      </header>

      <Section title="1. Quem é responsável">
        <p>
          O <strong>controlador</strong> dos dados é a pessoa ou organização que opera esta instalação do Farol. Os dados ficam no banco de dados e no
          armazenamento de arquivos desta instalação; os autores do software não recebem nenhum dado.
        </p>
      </Section>

      <Section title="2. Dados tratados">
        <ul>
          <li>
            <strong>Conta:</strong> nome, e-mail, senha (somente o hash Argon2id), segredo do autenticador e códigos de recuperação (criptografados ou
            em hash).
          </li>
          <li>
            <strong>Sessões e segurança:</strong> endereço IP, navegador (user agent), datas de acesso e registros de auditoria das ações realizadas.
          </li>
          <li>
            <strong>Perfis:</strong> dados pessoais, data de nascimento (a idade é sempre calculada), cidadanias, formação, experiências, competências,
            idiomas, projetos, certificações, preferências de busca e instruções permanentes.
          </li>
          <li>
            <strong>Currículos e documentos:</strong> currículos e suas versões, arquivos enviados (currículos importados, certificados, históricos e
            outros).
          </li>
          <li>
            <strong>Vagas e buscas:</strong> operações de busca (palavras-chave, locais e filtros), vagas encontradas para cada perfil com a elegibilidade,
            vagas registradas por link e as vagas extraídas dos alertas recebidos por e-mail (o restante do e-mail é descartado).
          </li>
          <li>
            <strong>Inteligência artificial:</strong> análises de compatibilidade, currículos personalizados, cartas de apresentação, respostas do banco de
            respostas, tarefas, registros de uso (provedor, modelo, tokens e custo) e as chaves de API dos provedores cadastradas pelo titular.
          </li>
          <li>
            <strong>Consentimentos:</strong> aceite desta política, autorizações de responsáveis legais e autorizações por perfil (buscas automáticas,
            alertas por e-mail e uso de inteligência artificial), com data e versão.
          </li>
        </ul>
        <p>
          E-mail de contato, telefone, endereço, contato do responsável, segredo do autenticador, chaves de API (das fontes de vagas e dos provedores de
          inteligência artificial) e todos os arquivos são criptografados com AES-256-GCM.
        </p>
      </Section>

      <Section title="3. Finalidades e bases legais">
        <ul>
          <li>
            Organizar perfis, currículos e documentos e encontrar, analisar e acompanhar oportunidades a pedido do titular (por exemplo, o botão Buscar
            agora e o registro de vagas por link) — execução de contrato ou de procedimentos preliminares a pedido do titular (LGPD, art. 7º, V).
          </li>
          <li>
            Buscas automáticas, recebimento de alertas de vagas por e-mail e envio de dados profissionais a provedores de inteligência artificial —
            somente com consentimento específico e destacado, dado por perfil (art. 7º, I), que pode ser revogado a qualquer momento. A leitura direta da
            caixa de e-mail ainda não existe; quando existir, terá consentimento próprio.
          </li>
          <li>
            Segurança da conta, prevenção a fraudes e registros de auditoria — legítimo interesse e dever de segurança (art. 7º, IX, e art. 46).
          </li>
        </ul>
      </Section>

      <Section title="4. Crianças e adolescentes">
        <p>
          Perfis de pessoas com menos de 18 anos são tratados no seu melhor interesse (LGPD, art. 14; Enunciado CD/ANPD nº 1/2023). O Farol não exibe
          publicidade, não cria perfis comportamentais para fins comerciais e não compartilha dados com terceiros. Para perfis de menores, a autorização
          do responsável legal é registrada antes de qualquer operação automatizada ou uso de inteligência artificial, e currículos, cartas e
          candidaturas não recebem informações pessoais sensíveis ou desnecessárias.
        </p>
        <p>As regras de elegibilidade trabalhista consideram a legislação aplicável (Constituição, art. 7º, XXXIII; CLT; Lei do Estágio — Lei nº 11.788/2008).</p>
      </Section>

      <Section title="5. Compartilhamento e transferência internacional">
        <p>O Farol só envia dados a serviços externos nas integrações que o titular usa ou autoriza:</p>
        <ul>
          <li>
            <strong>Fontes de vagas</strong> (Remotive, Arbeitnow, Himalayas, Adzuna, Jooble e quadros oficiais de empresas): recebem só os critérios da
            busca (palavras-chave, países e cidades). Nenhum dado do perfil é enviado; a comparação com o perfil acontece dentro do Farol.
          </li>
          <li>
            <strong>Alertas por e-mail:</strong> o script roda na conta Google do próprio titular e envia ao Farol só os alertas de vagas. O Farol não
            acessa a caixa de e-mail.
          </li>
          <li>
            <strong>Registro por link:</strong> o Farol lê uma vez a página pública da vaga indicada, sem enviar dados do perfil.
          </li>
          <li>
            <strong>Provedores de inteligência artificial</strong> (Anthropic, OpenAI, Groq e OpenRouter), com a chave de API do próprio titular e só
            depois da autorização do perfil: recebem os dados profissionais necessários para cada tarefa (competências, experiências, projetos,
            formação, certificações, idiomas, preferências e instruções permanentes), o país de residência, a indicação de menor de idade e o texto da
            vaga ou da pergunta. Na importação, se o titular pedir a leitura com IA, recebem também o texto do currículo, do qual o Farol retira antes os
            dados de identificação. <strong>Nunca recebem</strong> nome, contato, endereço, documentos, data de nascimento, cidade, nacionalidades, dados do
            responsável, links pessoais nem arquivos. Cada provedor trata os dados segundo a própria política, indicada na tela de configuração; pelo
            OpenRouter, o Farol só aceita provedores que não guardam nem usam o conteúdo para treino.
          </li>
        </ul>
        <p>
          Os provedores de inteligência artificial ficam fora do Brasil (em geral, nos Estados Unidos). Essa <strong>transferência internacional</strong>{" "}
          se baseia no consentimento específico do titular, dado por perfil e com essa informação em destaque (art. 33, VIII). Revogar a autorização
          interrompe na hora novos envios do perfil.
        </p>
      </Section>

      <Section title="6. Retenção e exclusão">
        <p>
          Os dados são mantidos enquanto a conta existir. Sessões expiram automaticamente. Perfis podem ser excluídos individualmente e a conta pode ser
          excluída a qualquer momento em Configurações → Privacidade e dados: a exclusão remove perfis, currículos, documentos (inclusive os arquivos),
          operações de busca, vagas encontradas, dados de inteligência artificial, sessões, consentimentos, notificações e o histórico de auditoria. Fica
          apenas um registro anônimo de que uma exclusão ocorreu, sem dados pessoais.
        </p>
        <p>
          As tarefas de inteligência artificial encerradas ficam guardadas por 90 dias. Os registros de uso (provedor, modelo, tokens e custo, sem o
          conteúdo enviado) ficam por até 400 dias, para o controle de gasto. As análises acompanham a vaga encontrada e são apagadas com ela; currículos
          personalizados, cartas e respostas ficam até o titular excluí-los.
        </p>
      </Section>

      <Section title="7. Segurança">
        <ul>
          <li>Senhas com Argon2id; verificação em duas etapas (TOTP) com códigos de recuperação.</li>
          <li>Sessões guardadas no servidor, com cookie HttpOnly, limite de tentativas e encerramento remoto.</li>
          <li>Criptografia AES-256-GCM de campos sensíveis e arquivos; chaves fora do banco de dados.</li>
          <li>Chaves de API de terceiros guardadas criptografadas e nunca devolvidas ao navegador.</li>
          <li>Separação estrita entre usuários e entre perfis; registro de auditoria das operações.</li>
        </ul>
      </Section>

      <Section title="8. Direitos do titular">
        <p>
          Conforme o art. 18 da LGPD, você pode confirmar a existência de tratamento, acessar, corrigir, exportar (portabilidade), anonimizar, bloquear ou
          eliminar dados, obter informação sobre compartilhamento e revogar consentimentos. Acesso, correção, exportação e exclusão estão disponíveis
          diretamente no aplicativo; os demais pedidos podem ser feitos ao operador desta instalação.
        </p>
      </Section>

      <Section title="9. Cookies">
        <p>
          Apenas um cookie essencial de sessão é usado, para manter você conectado. Não há cookies de publicidade, de análise ou de terceiros.
        </p>
      </Section>

      <Section title="10. Alterações">
        <p>
          Esta política tem versão ({PRIVACY_POLICY_VERSION}). Mudanças relevantes — por exemplo, a ativação de integrações externas — geram uma nova
          versão, e o aceite de cada versão fica registrado.
        </p>
      </Section>
    </article>
  );
}
