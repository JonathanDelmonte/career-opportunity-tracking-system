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
            <strong>Consentimentos:</strong> aceite desta política e autorizações de responsáveis legais, com data e versão.
          </li>
        </ul>
        <p>
          E-mail de contato, telefone, endereço, contato do responsável, segredo do autenticador e todos os arquivos são criptografados com AES-256-GCM.
        </p>
      </Section>

      <Section title="3. Finalidades e bases legais">
        <ul>
          <li>
            Organizar perfis, currículos e documentos e, nas próximas fases, encontrar, analisar e acompanhar oportunidades e eventos a pedido do
            titular — execução de contrato ou de procedimentos preliminares a pedido do titular (LGPD, art. 7º, V).
          </li>
          <li>
            Operações automatizadas, envio de dados a provedores de inteligência artificial e acesso à caixa de e-mail (fases futuras) — somente com
            consentimento específico e destacado (art. 7º, I), que pode ser revogado a qualquer momento.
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
          do responsável legal é registrada antes de qualquer operação automatizada, e currículos e candidaturas não recebem informações pessoais
          sensíveis ou desnecessárias.
        </p>
        <p>As regras de elegibilidade trabalhista consideram a legislação aplicável (Constituição, art. 7º, XXXIII; CLT; Lei do Estágio — Lei nº 11.788/2008).</p>
      </Section>

      <Section title="5. Compartilhamento e transferência internacional">
        <p>
          Na versão atual, <strong>nenhum dado é enviado a serviços externos</strong>: não há integrações ativas de busca, inteligência artificial ou
          e-mail. Quando essas integrações forem disponibilizadas, cada uma dependerá de configuração explícita do titular (com credenciais próprias),
          informará quais dados são enviados e onde são processados — inclusive se houver transferência internacional (art. 33) — e poderá ser
          desativada a qualquer momento.
        </p>
      </Section>

      <Section title="6. Retenção e exclusão">
        <p>
          Os dados são mantidos enquanto a conta existir. Sessões expiram automaticamente. Perfis podem ser excluídos individualmente e a conta pode ser
          excluída a qualquer momento em Configurações → Privacidade e dados: a exclusão remove perfis, currículos, documentos (inclusive os arquivos),
          sessões, consentimentos, notificações e o histórico de auditoria. Fica apenas um registro anônimo de que uma exclusão ocorreu, sem dados
          pessoais.
        </p>
      </Section>

      <Section title="7. Segurança">
        <ul>
          <li>Senhas com Argon2id; verificação em duas etapas (TOTP) com códigos de recuperação.</li>
          <li>Sessões guardadas no servidor, com cookie HttpOnly, limite de tentativas e encerramento remoto.</li>
          <li>Criptografia AES-256-GCM de campos sensíveis e arquivos; chaves fora do banco de dados.</li>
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
