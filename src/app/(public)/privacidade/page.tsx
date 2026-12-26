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
            <strong>Vagas e buscas:</strong> operações de busca (objetivo, palavras-chave, áreas, locais e filtros), vagas encontradas para cada perfil com a elegibilidade,
            vagas registradas por link, o texto de vagas colado pelo titular (guardado só no perfil, sem o nome e os contatos dele) e as vagas extraídas dos
            alertas recebidos por e-mail (o restante do e-mail é descartado). O Farol não guarda o texto das pesquisas avulsas.
          </li>
          <li>
            <strong>Eventos e calendário:</strong> eventos encontrados, salvos e cadastrados pelo titular, situação (interesse, inscrição, presença),
            observações, lembretes, agendas acompanhadas, páginas achadas nas buscas na web, preferências do calendário e a impressão do endereço de
            assinatura.
          </li>
          <li>
            <strong>Inteligência de mercado:</strong> a profissão e os pesos escolhidos para comparar países e os relatórios salvos, com a nota de cada
            país para o perfil. A nota usa os idiomas, a nacionalidade, as autorizações de trabalho, a residência e a idade já registrados no perfil, e a
            conta é feita dentro do Farol.
          </li>
          <li>
            <strong>Inteligência artificial:</strong> análises de compatibilidade, currículos personalizados, cartas de apresentação, respostas do banco de
            respostas, tarefas, registros de uso (provedor, modelo, tokens e custo) e as chaves de API dos provedores cadastradas pelo titular.
          </li>
          <li>
            <strong>Candidaturas:</strong> dados da vaga, etapas e datas, cópia do currículo e da carta enviados, perguntas e respostas dos formulários,
            e-mails de candidatura, imagem da página de confirmação, lembretes, observações, histórico, limites de envio e critérios do modo
            automático.
          </li>
          <li>
            <strong>Extensão e envio pelo Gmail:</strong> navegadores conectados (navegador, sistema, versão e último uso), endereço do script instalado na
            conta Google do titular e o segredo que assina os pedidos.
          </li>
          <li>
            <strong>Avisos fora do Farol:</strong> aparelhos ligados (navegador, sistema, endereço de entrega e chaves), token e conversa do bot do Telegram,
            assuntos, canais e horários escolhidos e o resultado de cada envio.
          </li>
          <li>
            <strong>Agendas conectadas:</strong> o aplicativo de login cadastrado pelo titular (identificação e chave secreta), a autorização dada pelo Google
            ou pela Microsoft, as opções escolhidas e, de cada compromisso gravado, a identificação dele e a data em que termina.
          </li>
          <li>
            <strong>Respostas das empresas:</strong> das mensagens reconhecidas como resposta a uma candidatura, quem enviou, o assunto, a data, um trecho do
            texto e o que levou ao reconhecimento; e das que o titular colar na página da candidatura, o mesmo. Da caixa de e-mail ligada, a autorização dada pela
            Microsoft ou a impressão do token do script e quantas mensagens foram conferidas.
          </li>
          <li>
            <strong>Consentimentos:</strong> aceite desta política, autorizações de responsáveis legais, autorizações por perfil (buscas automáticas de
            vagas e de eventos, alertas por e-mail, uso de inteligência artificial, extensão do navegador, envio pelo Gmail, modo automático, gravação no
            Google Agenda e no Outlook e reconhecimento das respostas no Gmail e no Outlook) e por canal de aviso, com data e versão.
          </li>
        </ul>
        <p>
          E-mail de contato, telefone, endereço, contato do responsável, segredo do autenticador, chaves de API (das fontes de vagas, da busca na web e dos
          provedores de inteligência artificial), endereços de agendas .ics, respostas de formulários, e-mails de candidatura, segredo do script, endereços e chaves dos aparelhos que
          recebem avisos, token e conversa do Telegram, chave do aplicativo de login, autorizações das agendas e do Outlook, mensagens das empresas e todos os arquivos são criptografados com AES-256-GCM.
        </p>
        <p>
          <strong>Dados sensíveis</strong> (raça ou cor, gênero e orientação sexual, deficiência, saúde, religião, opinião política, filiação sindical,
          entre outros): quando um formulário pergunta, o Farol não preenche, não envia à inteligência artificial e não guarda a resposta. Se o titular
          quiser responder, responde direto na página da vaga.
        </p>
      </Section>

      <Section title="3. Finalidades e bases legais">
        <ul>
          <li>
            Organizar perfis, currículos e documentos, encontrar, analisar e acompanhar oportunidades e eventos, avisar sobre datas e preparar e registrar
            candidaturas a pedido do titular (por exemplo, o botão Buscar agora, o registro de vagas e eventos por link e os lembretes do calendário) — execução de contrato ou de procedimentos preliminares a pedido
            do titular (LGPD, art. 7º, V).
          </li>
          <li>
            Buscas automáticas, recebimento de alertas de vagas por e-mail, envio de dados profissionais a provedores de inteligência artificial,
            preenchimento de formulários pela extensão do navegador, envio de candidaturas pelo Gmail, modo automático, gravação de eventos na conta do Google ou
            da Microsoft e reconhecimento das respostas das empresas no Gmail ou no Outlook — somente com consentimento específico e destacado, dado por perfil (art. 7º, I), que pode ser revogado a qualquer momento. Avisos no celular, por e-mail e no Telegram — com
            o mesmo consentimento, dado por canal.
          </li>
          <li>
            Segurança da conta, prevenção a fraudes e registros de auditoria — legítimo interesse e dever de segurança (art. 7º, IX, e art. 46).
          </li>
        </ul>
      </Section>

      <Section title="4. Crianças e adolescentes">
        <p>
          Perfis de pessoas com menos de 18 anos são tratados no seu melhor interesse (LGPD, art. 14; Enunciado CD/ANPD nº 1/2023). O Farol não exibe
          publicidade, não cria perfis comportamentais para fins comerciais e não vende nem cede dados: só saem os envios descritos na seção 5. Para
          perfis de menores, a autorização do responsável legal é registrada antes de qualquer operação automatizada, do uso de inteligência
          artificial, da leitura de e-mails e dos envios feitos pelo Farol. Currículos, cartas e candidaturas não recebem informações pessoais sensíveis ou desnecessárias, e
          nenhum envio sai sem que cada candidatura seja aprovada.
        </p>
        <p>As regras de elegibilidade trabalhista consideram a legislação aplicável (Constituição, art. 7º, XXXIII; CLT; Lei do Estágio — Lei nº 11.788/2008).</p>
      </Section>

      <Section title="5. Compartilhamento e transferência internacional">
        <p>
          O Farol funciona numa hospedagem e num banco de dados contratados por quem opera esta instalação. Eles guardam os dados em nome dela, com os campos
          sensíveis e os arquivos já criptografados. A hospedagem também registra, por pouco tempo, os endereços abertos, e o de uma pesquisa de vagas ou de eventos
          leva as palavras dela.
        </p>
        <p>Fora disso, o Farol só envia dados a serviços externos nas integrações que o titular usa ou autoriza:</p>
        <ul>
          <li>
            <strong>Fontes de vagas:</strong> da Remotive, da Arbeitnow, do Remote OK, das comunidades no GitHub, do IEL Carreiras, da ONU e dos quadros oficiais de empresas, o
            Farol baixa a lista inteira, sem dizer o que procura. Himalayas, Jobicy, o serviço público de empregos da Suécia, Adzuna e Jooble recebem só os critérios da busca
            (palavras-chave, países e cidades), de uma operação ou de uma pesquisa avulsa. Nenhum dado do perfil é enviado: a comparação da vaga com a idade, a formação, a cidadania, as autorizações de trabalho e as preferências acontece dentro do Farol.
            Os atalhos para a mesma busca em outros sites, nas vagas e nos eventos, só levam as palavras e o lugar quando o titular clica neles.
          </li>
          <li>
            <strong>Fontes de eventos:</strong> das listas e agendas públicas (confs.tech, developers.events, Agenda Tech Brasil, lojas estaduais do Sebrae, Luma,
            Meetup e os endereços .ics informados pelo titular), o Farol baixa a lista inteira da fonte, da cidade ou do estado, sem dizer o que procura. O OpenAgenda recebe os critérios da busca (assunto, lugar e
            período). Nenhum dado do perfil é enviado.
          </li>
          <li>
            <strong>Estatísticas de mercado</strong> (Banco Mundial, OIT, OCDE, Eurostat, institutos de estatística e outras fontes públicas): o Farol baixa as
            tabelas inteiras, iguais para todos, sem dizer quem as usa. Nenhum dado do titular é enviado.
          </li>
          <li>
            <strong>Busca de eventos na web (Tavily):</strong> opcional, com a chave do próprio titular. A Tavily, empresa dos Estados Unidos, recebe só o texto
            da busca (assunto, lugar e período), que aparece na tela antes do envio, e, segundo os termos dela, pode usá-lo para melhorar os próprios serviços. Por
            isso, dados pessoais não devem ser escritos nas palavras-chave.
          </li>
          <li>
            <strong>Alertas por e-mail:</strong> o script roda na conta Google do próprio titular e envia ao Farol só os alertas de vagas.
          </li>
          <li>
            <strong>Respostas das empresas no Gmail:</strong> opcional. Um script na conta Google do titular, com permissão só de leitura, pergunta ao Farol o que
            procurar (nomes das empresas e das vagas, domínios dos sites delas e assuntos dos e-mails de candidatura) e envia só as mensagens que combinam. O Farol
            não recebe acesso à conta.
          </li>
          <li>
            <strong>Respostas das empresas no Outlook:</strong> opcional. A permissão da Microsoft é só de leitura, mas <strong>alcança a caixa inteira</strong>,
            porque ela não oferece uma menor. O Farol confere quem enviou, o assunto e a data das mensagens novas e abre só as que parecem falar de um processo
            seletivo. Nos dois casos, o que não for reconhecido como resposta a uma candidatura é descartado sem ser guardado, e nenhuma mensagem vai para
            provedores de inteligência artificial.
          </li>
          <li>
            <strong>Registro por link:</strong> o Farol lê a página pública da vaga ou do evento indicado, sem enviar dados do perfil. A página de um evento
            salvo é relida de tempos em tempos, até ele acontecer, para avisar de mudanças.
          </li>
          <li>
            <strong>Calendários do titular:</strong> se o titular criar o endereço de assinatura e o entregar ao Google Agenda, ao Outlook ou a outro
            aplicativo, esse serviço passa a ler os eventos do perfil (nome, data, local, link e situação) e, se o titular marcar essa opção, as entrevistas e tarefas das
            candidaturas. Quem tiver o endereço lê o mesmo conteúdo; o titular pode trocá-lo ou desligá-lo quando quiser. Os botões “Adicionar ao Google Agenda” e
            “Adicionar ao Outlook” abrem o site escolhido com os dados do evento.
          </li>
          <li>
            <strong>Google Agenda e Outlook conectados:</strong> se o titular conectar a conta, o Farol cria nela um calendário próprio e grava os eventos salvos do
            perfil (título, datas, lugar, endereços oficiais, organização, preço, resumo e situação), os lembretes e, se o titular marcar essa opção, as
            entrevistas e tarefas das candidaturas, com a vaga e a empresa. As observações nunca vão. A permissão pedida ao Google alcança só os calendários criados
            pelo aplicativo. <strong>A da Microsoft alcança todos os calendários do titular</strong>, porque ela não oferece uma menor; o Farol só lê e muda o que ele
            mesmo criou.
          </li>
          <li>
            <strong>Provedores de inteligência artificial</strong> (Anthropic, OpenAI, Groq, OpenRouter, Cloudflare e Vercel), com a chave de API do próprio
            titular, ou um servidor que ele mesmo indicar, e só depois da autorização do perfil: recebem os dados profissionais necessários para cada tarefa (competências, experiências, projetos,
            formação, certificações, idiomas, preferências e instruções permanentes), o país de residência, a indicação de menor de idade e o texto da
            vaga ou da pergunta. Na importação, se o titular pedir a leitura com IA, recebem também o texto do currículo, do qual o Farol retira antes os
            dados de identificação. Para sugerir termos de busca, recebem também o nome, o objetivo e os critérios da operação, sem o nome, os contatos, a idade, a cidade e o
            estado que o titular tiver escrito neles. Para ler uma página de eventos achada na web, recebem o texto público da página e o da busca, e para ler um
            relatório de mercado, só os números das fontes públicas: nos dois casos, sem dados do perfil.{" "}
            <strong>Nunca recebem</strong> nome, contato, endereço, documentos, data de nascimento, cidade, nacionalidades, dados do
            responsável, links pessoais nem arquivos. Cada provedor trata os dados segundo a própria política, indicada na tela de configuração. O
            OpenRouter e a Vercel repassam o pedido a outros provedores: pelo OpenRouter, o Farol só aceita os que não guardam nem usam o conteúdo para
            treino; pela Vercel, só os que não o usam para treino. Com um modelo no computador do titular, o conteúdo vai só para esse computador.
          </li>
          <li>
            <strong>Empresas e sites de vagas:</strong> recebem o que o titular decide enviar numa candidatura: os dados de contato, o currículo, a carta e
            as respostas do formulário. Com a extensão, esses dados vão do navegador do titular direto para o site da vaga. Alguns sites, como os que
            usam Greenhouse, Lever ou Ashby, <strong>já recebem o currículo ou as respostas durante o preenchimento, antes do botão Enviar</strong>. A
            partir daí, vale a política de privacidade da empresa ou do site.
          </li>
          <li>
            <strong>Extensão do navegador:</strong> conversa só com esta instalação do Farol. Nas páginas dos sistemas de vagas que ela conhece e nas que o
            titular liberar, ela envia ao Farol o endereço da página e, ao preencher, o texto das perguntas; depois do envio, as respostas, o currículo
            anexado e a imagem da página de confirmação. Ela não lê senhas, e os outros endereços visitados não saem do navegador.
          </li>
          <li>
            <strong>Google (Gmail do titular):</strong> para cada e-mail de candidatura, o Farol envia ao script instalado na conta do titular o
            destinatário, o assunto, o texto e os anexos. O script só tem permissão para enviar: não lê a caixa de e-mail. Se o titular ligar os avisos por
            e-mail, eles saem pelo mesmo caminho, para o e-mail da própria conta.
          </li>
          <li>
            <strong>Avisos nos aparelhos do titular:</strong> o serviço de entrega do navegador (Google, Apple, Mozilla ou Microsoft) recebe o endereço do
            aparelho e o aviso criptografado: sabe quando ele saiu e o tamanho, mas não o que diz. O texto só é aberto no aparelho.
          </li>
          <li>
            <strong>Telegram:</strong> se o titular ligar um bot próprio, o Telegram recebe o texto dos avisos escolhidos. Conversas com bots ficam nos servidores
            dele, sem criptografia de ponta a ponta. Do que o bot recebe, o Farol procura só o código que liga a conta. Com a opção “Avisar sem dizer o assunto”,
            o texto não sai do Farol por nenhum canal.
          </li>
        </ul>
        <p>
          Os provedores de inteligência artificial, salvo o servidor do próprio titular, ficam fora do Brasil (em geral, nos Estados Unidos). Essa{" "}
          <strong>transferência internacional</strong> se baseia no consentimento específico do titular, dado por perfil e com essa informação em destaque (art. 33, VIII). Revogar a autorização
          interrompe na hora novos envios do perfil. O Google e as empresas que recebem candidaturas também podem tratar os dados fora do Brasil; nesses
          casos, a transferência acontece a pedido do titular, para enviar a candidatura que ele escolheu (art. 33, IX). O mesmo vale para os serviços que
          entregam os avisos e para as contas conectadas, com o consentimento de cada canal ou conta (art. 33, VIII).
        </p>
      </Section>

      <Section title="6. Retenção e exclusão">
        <p>
          Os dados são mantidos enquanto a conta existir. Sessões expiram automaticamente. Perfis podem ser excluídos individualmente e a conta pode ser
          excluída a qualquer momento em Configurações → Privacidade e dados: a exclusão remove perfis, currículos, documentos (inclusive os arquivos),
          operações de busca, vagas encontradas, dados de inteligência artificial, candidaturas (inclusive as cópias do que foi enviado), conexões da
          extensão, do Gmail, do Outlook e das agendas, respostas das empresas, aparelhos e bot dos avisos, eventos salvos e cadastrados, agendas, a assinatura do calendário, relatórios de mercado, sessões, consentimentos,
          notificações e o histórico de auditoria. Fica apenas um registro anônimo de que uma exclusão ocorreu, sem dados pessoais. O que já foi enviado a uma empresa fica com ela, segundo a política dela.
        </p>
        <p>
          As tarefas de inteligência artificial encerradas ficam guardadas por 90 dias. Os registros de uso (provedor, modelo, tokens e custo, sem o
          conteúdo enviado) ficam por até 400 dias, para o controle de gasto. As análises acompanham a vaga encontrada e são apagadas com ela; currículos
          personalizados, cartas, respostas e relatórios de mercado ficam até o titular excluí-los.
        </p>
        <p>
          Os eventos salvos, com observações e lembretes, ficam até o titular tirá-los do calendário. Os que ninguém salvou são apagados até 60 dias depois de
          acontecerem, e as páginas achadas na web, em 14 dias (90, se descartadas).
        </p>
        <p>
          As candidaturas e as cópias do que foi enviado ficam até o titular excluir a candidatura, o perfil ou a conta. Revogar a autorização da extensão
          desconecta os navegadores na hora; revogar a do Gmail apaga o endereço e o segredo do script e cancela os e-mails que ainda não saíram.
        </p>
        <p>
          As mensagens das empresas que o titular não conferir são apagadas em 90 dias. Descartar uma apaga o conteúdo na hora; fica só uma impressão, que não
          permite ler a mensagem, por 60 dias, para ela não voltar. As confirmadas ficam com a candidatura, até o titular apagá-las. Desligar o Gmail ou o Outlook
          interrompe a leitura na hora e, se o titular pedir, apaga as que ele ainda não conferiu.
        </p>
        <p>
          Desligar um canal de avisos apaga na hora os aparelhos, ou o token e a conversa do Telegram, e cancela o que ainda não saiu. Um aparelho que não recebe
          mais é tirado da lista sozinho.
        </p>
        <p>
          Desconectar o Google Agenda ou o Outlook, da agenda ou do e-mail, apaga na hora a autorização guardada no Farol e a devolve ao Google. A Microsoft não oferece essa devolução a
          aplicativos: o titular pode retirar o acesso na página da própria conta. O calendário do Farol e o que já foi gravado ficam na conta do titular, a não
          ser que ele peça, ao desconectar, para apagá-los.
        </p>
      </Section>

      <Section title="7. Segurança">
        <ul>
          <li>Senhas com Argon2id; verificação em duas etapas (TOTP) com códigos de recuperação.</li>
          <li>Sessões guardadas no servidor, com cookie HttpOnly, limite de tentativas e encerramento remoto.</li>
          <li>Criptografia AES-256-GCM de campos sensíveis e arquivos; chaves fora do banco de dados.</li>
          <li>Chaves de API de terceiros guardadas criptografadas e nunca devolvidas ao navegador.</li>
          <li>Endereço de assinatura do calendário guardado só como resumo SHA-256: o Farol o mostra uma vez, na criação.</li>
          <li>Tokens dos scripts que leem alertas e respostas no Gmail guardados só como resumo SHA-256.</li>
          <li>Código de conexão da extensão guardado só como resumo SHA-256; pedidos ao script de e-mail assinados e com validade de 10 minutos.</li>
          <li>Senhas de sites de vagas nunca são pedidas, lidas nem guardadas.</li>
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
          Só há cookies essenciais: o de sessão, que mantém você conectado, e, ao conectar uma conta do Google ou da Microsoft, um temporário, de até dez minutos,
          que confirma que a resposta é do pedido que você fez. Não há cookies de publicidade, de análise ou de terceiros.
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
