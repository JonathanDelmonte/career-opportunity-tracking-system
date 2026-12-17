# 06 — Fontes e integrações

**Situação atual:** nenhuma integração externa está conectada. A Fase 1 não envia dados para fora: o PDF e o DOCX são gerados no próprio servidor.

As informações abaixo foram levantadas em dezembro de 2026, a partir da documentação dos serviços e de fontes secundárias quando a oficial não estava acessível. Limites e termos mudam: cada conector vai conferir os termos vigentes antes de ser ativado.

## Critérios para aceitar uma fonte

1. API oficial, feed público (RSS ou JSON) ou quadro público de vagas mantido pelo sistema de recrutamento (ATS) da própria empresa.
2. Termos de uso que permitam o uso pretendido, com atribuição e link para a vaga original quando exigidos.
3. Nada de raspagem de sites que a proíbem, nem de contornar login, CAPTCHA ou limites de uso. Endpoints internos não documentados só entram quando o próprio órgão ou a comunidade os documenta abertamente, e ficam marcados como instáveis.

## Vagas: fontes viáveis

| Fonte | Cobertura | Acesso | Observações |
| --- | --- | --- | --- |
| [Adzuna](https://developer.adzuna.com/) | Cerca de 20 países (lista oficial no portal), Brasil incluído (`br`) | Chave gratuita (`app_id` e `app_key`) | API de busca oficial; cotas no portal do desenvolvedor |
| Jooble (`jooble.org/api`) | Dezenas de países, Brasil incluído | Chave gratuita, sob pedido | `POST` com palavras-chave, local e raio |
| [Remotive](https://remotive.com/remote-jobs/api) | Vagas remotas | Aberto | Vagas com 24 h de atraso; pede link para a vaga e crédito à fonte; proíbe republicar em agregadores |
| Remote OK (`remoteok.com/api`) | Vagas remotas | Aberto | Os termos vêm no próprio feed: link direto para a vaga e menção à fonte |
| We Work Remotely | Vagas remotas | Feed RSS público | Pede atribuição; os termos proíbem raspagem. A API deles serve para publicar vagas, não para ler |
| Himalayas (`himalayas.app/jobs/api`) | Vagas remotas | Aberto, sem chave | Paginação e busca; pede crédito e não repassar vagas a outros sites |
| Arbeitnow | Europa (principalmente Alemanha) e remotas | Aberto, sem chave | Filtro de patrocínio de visto |
| Quadros públicos de ATS: [Greenhouse](https://developers.greenhouse.io/job-board.html), [Lever](https://github.com/lever/postings-api), [Ashby](https://developers.ashbyhq.com/), SmartRecruiters, Workable, Recruitee, Personio | Vagas publicadas por cada empresa | Aberto, por empresa | Ideal para uma lista de empresas-alvo da operação. Lever e Ashby podem trazer faixa salarial |
| Agência Federal de Emprego da Alemanha (`rest.arbeitsagentur.de`) | Alemanha | Chave pública fixa (`X-API-Key: jobboerse-jobsuche`) | Interface sem documentação oficial, descrita pela comunidade (`bundesAPI/jobsuche-api`); pode mudar sem aviso |
| USAJOBS, Reed, The Muse, Findwork | EUA (governo), Reino Unido, EUA, tecnologia | Cadastro de chave | Para operações nesses mercados |

## Vagas: sem acesso viável

| Fonte | Motivo |
| --- | --- |
| LinkedIn | Não há API pública de busca. As APIs de vagas são para parceiros de publicação e não aceitam novas parcerias |
| Indeed e Glassdoor | Não há API pública de busca para candidatos |
| Gupy | A API oficial (`api.gupy.io/api/v2`) é para empresas clientes. O portal público usa endpoints sem documentação oficial, que não serão usados |
| EURES | Não há API oficial para desenvolvedores. O portal usa uma interface interna sem documentação |
| InfoJobs, Vagas.com, CIEE | Não foi encontrada API pública oficial |

Para essas plataformas, o Farol vai oferecer o **registro manual**: a pessoa cola o link e o texto da vaga, e a análise de compatibilidade funciona do mesmo jeito. Na Fase 7, e só com autorização, alertas de vagas recebidos por e-mail também poderão ser importados.

## Eventos

| Fonte | Situação |
| --- | --- |
| Ticketmaster Discovery API | Chave gratuita, 5.000 chamadas por dia. Foco em shows e esportes, com poucos eventos profissionais |
| confs.tech (`tech-conferences/conference-data`) | Conferências de tecnologia em JSON aberto no GitHub, licença MIT |
| Eventbrite | A busca pública foi encerrada em 2019–2020. A API só acessa eventos da própria organização ou por local |
| Meetup | API GraphQL exclusiva para assinantes do Meetup Pro, com aprovação |
| Sympla | API voltada a organizadores, para os próprios eventos |
| Luma | API exige Luma Plus e cada chave vale para um calendário. Não há API do feed público de descoberta |
| PredictHQ | O plano gratuito é limitado ou de avaliação |

As alternativas para a Fase 5 são feeds iCal públicos de comunidades, páginas oficiais de eventos que publicam dados estruturados e o cadastro manual. A exportação de lembretes em `.ics` funciona com qualquer calendário, sem credenciais.

## Pesquisa na web (descoberta ampla)

Serve para encontrar páginas de carreira e quadros de ATS de empresas-alvo, não para raspar resultados.

| Serviço | Situação |
| --- | --- |
| Google Programmable Search (Custom Search JSON API) | Fechada para novos clientes desde 20/01/2026; encerra para todos em 01/01/2027. Não será usada |
| Brave Search API | US$ 5 por 1.000 buscas, com US$ 5 de crédito por mês (cerca de 1.000 buscas). Exige cartão |
| Tavily | 1.000 créditos gratuitos por mês, sem cartão |
| Exa | Créditos iniciais e crédito mensal gratuito |

## Provedores de IA (Fase 3)

| Provedor | Acesso | Observações |
| --- | --- | --- |
| Anthropic (Claude) | Pago por uso | Preços em [07 — Custos](07-custos.md) |
| OpenAI | Pago por uso | Preços a confirmar na página oficial no momento da integração |
| Google Gemini | Nível gratuito com limites | No nível gratuito, o Google usa o conteúdo enviado para melhorar produtos, com revisão humana, e recomenda não enviar dados pessoais ([termos](https://ai.google.dev/gemini-api/terms)). Para dados de perfil, só com faturamento ativo |
| Groq | Nível gratuito sem cartão | Cerca de 30 requisições por minuto e 1.000 por dia em vários modelos; varia por modelo |
| OpenRouter | Modelos `:free` | 20 requisições por minuto e 50 por dia, ou 1.000 por dia depois de comprar créditos |
| Mistral | Plano gratuito "Experiment" | As requisições podem ser usadas para treinar os modelos. Não serve para dados pessoais |
| Cerebras | Créditos únicos de avaliação | O nível gratuito permanente acabou |

**Assinaturas de chat** (ChatGPT, Claude, Gemini) **não incluem créditos de API.** Cada conta do Farol vai cadastrar as próprias chaves. Antes do primeiro envio, a pessoa verá quais dados vão para qual provedor e precisará dar um consentimento específico.

## Calendário, e-mail e notificações (Fases 5 e 7)

- **Calendários:** Google Calendar e Microsoft Graph, via OAuth, para criar lembretes. Até lá, a exportação `.ics` cobre o uso pessoal.
- **E-mail:** leitura de respostas de candidaturas pela Gmail API ou pelo Microsoft Graph, via OAuth, com escopos mínimos e consentimento explícito. Escopos de leitura do Gmail exigem verificação do aplicativo pelo Google para uso público. Em uso pessoal, o app pode ficar em modo de teste, limitado a usuários cadastrados.
- **Notificações externas:** e-mail transacional e notificações push do navegador, que não têm custo.
