# 06 — Fontes e integrações

**Situação atual (Fase 4):** oito fontes de vagas estão conectadas, além de dois canais privados: os alertas de vagas que a pessoa já recebe por e-mail e o registro de vagas por link. As fontes recebem só os critérios das operações, nunca dados do perfil. Quatro provedores de IA estão disponíveis (Groq, OpenRouter, Anthropic e OpenAI), com a chave de cada conta. As candidaturas saem pela [extensão do navegador](#candidaturas-fase-4) ou pelo [Gmail da própria pessoa](#envio-pelo-gmail). Eventos, calendário e notificações externas ainda não estão conectados.

As informações abaixo foram levantadas em dezembro de 2026, a partir da documentação dos serviços e de fontes secundárias quando a oficial não estava acessível. Limites e termos mudam: confira os termos vigentes antes de ampliar o uso de uma fonte.

## Critérios para aceitar uma fonte

1. API oficial, feed público (RSS ou JSON) ou quadro público de vagas mantido pelo sistema de recrutamento (ATS) da própria empresa.
2. Termos de uso que permitam o uso pretendido, com atribuição e link para a vaga original quando exigidos.
3. Nada de raspagem de sites que a proíbem, nem de contornar login, CAPTCHA ou limites de uso. Endpoints internos não documentados só entram quando o próprio órgão ou a comunidade os documenta abertamente, e ficam marcados como instáveis.

## Vagas: fontes conectadas (Fase 2)

Cada conector tem testes com respostas reais gravadas (`tests/fixtures/sources`, reduzidas e sem dados pessoais). O catálogo com os mesmos dados fica em `src/modules/sources/registry.ts` e aparece em Configurações › Integrações.

| Fonte | Tipo | Leitura | Chave e cota | Termos respeitados |
| --- | --- | --- | --- | --- |
| [Remotive](https://remotive.com/api-documentation) | Feed global de vagas remotas | A cada 6 horas, uma leitura para toda a instalação | Sem chave. No máximo 4 leituras por dia, contadas no banco | Vagas com 24 horas de atraso. Cada vaga cita a Remotive e leva à página dela na Remotive. As vagas não são repassadas a outros sites |
| [Arbeitnow](https://www.arbeitnow.com/blog/job-board-api) | Feed global, Europa e remotas | A cada hora, até 3 páginas, parando nas vagas já conhecidas | Sem chave | API gratuita para uso moderado, com link de volta para a Arbeitnow. Uso comercial exige acordo com o site |
| [Himalayas](https://himalayas.app/api) | Consulta, vagas 100% remotas | Por operação, no máximo a cada hora, 3 consultas por execução | Funciona sem chave, com teto de 200 consultas por dia para a instalação. Com chave gratuita da própria conta, o teto é definido pela pessoa (até 10.000 por dia) | O botão de candidatura usa o link da Himalayas sem alterações. Cada vaga mostra o link para a página dela na Himalayas. Vagas expiradas são retiradas. Sem dados estruturados `JobPosting` nas páginas do Farol |
| [Adzuna](https://developer.adzuna.com) | Consulta, agregador em 19 países (Brasil, Itália, Alemanha, Espanha, França, Reino Unido e EUA, entre outros; Portugal não) | Por operação, no máximo a cada 2 horas, 4 consultas por execução | Chave gratuita obrigatória (`app_id` e `app_key`). Teto padrão de 80 consultas por dia por conta, ajustável até 250. O limite real da chave aparece no painel do desenvolvedor da Adzuna | Cada vaga identifica a Adzuna e leva pelo endereço de redirecionamento dela. Uso comercial exige licença |
| [Jooble](https://jooble.org/api/about) | Consulta, agregador do país do domínio da chave (`br.jooble.org` = Brasil) | Por operação, no máximo a cada 3 horas, 3 consultas por execução | Chave gratuita obrigatória, pedida no site do Jooble. O plano gratuito permite 100 consultas por dia por chave; o Farol usa 90 por padrão | Cada vaga leva pelo link do Jooble |
| [Greenhouse](https://developers.greenhouse.io/job-board.html), [Lever](https://github.com/lever/postings-api) e [Ashby](https://developers.ashbyhq.com/docs/public-job-posting-api) | Quadro oficial de cada empresa | A cada hora, enquanto alguma operação acompanhar a empresa | Sem chave | API pública feita para divulgar as vagas da própria empresa. A candidatura acontece no site da empresa |

**Como cadastrar as chaves:** em Configurações › Integrações, cada conta cadastra as próprias chaves. Elas ficam criptografadas e nunca voltam para o navegador. Enquanto a chave não é cadastrada, a Adzuna e o Jooble aparecem como "Sem chave" no resultado das execuções que as usam, e essas execuções não aparecem como completas. As outras fontes funcionam normalmente.

- Adzuna: cadastro gratuito em [developer.adzuna.com/signup](https://developer.adzuna.com/signup).
- Jooble: pedido de chave em [jooble.org/api/about](https://jooble.org/api/about) (a chave vale para o domínio do país em que foi criada).
- Himalayas: chave opcional, pedida em [himalayas.app/api](https://himalayas.app/api).

**Quadros de empresas:** na operação, a pessoa cola o endereço da página de vagas da empresa (por exemplo, `boards.greenhouse.io/stripe`, `jobs.lever.co/palantir` ou `jobs.ashbyhq.com/ramp`). O Farol reconhece o sistema e passa a acompanhar o quadro.

## Vagas: outras fontes viáveis (ainda não conectadas)

| Fonte | Cobertura | Acesso | Observações |
| --- | --- | --- | --- |
| Remote OK (`remoteok.com/api`) | Vagas remotas | Aberto | Os termos vêm no próprio feed: link direto para a vaga e menção à fonte |
| We Work Remotely | Vagas remotas | Feed RSS público | Pede atribuição; os termos proíbem raspagem. A API deles serve para publicar vagas, não para ler |
| Quadros públicos de outros ATS: SmartRecruiters, Workable, Recruitee, Personio | Vagas publicadas por cada empresa | Aberto, por empresa | Mesmo modelo dos quadros Greenhouse, Lever e Ashby |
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

Para essas plataformas, o Farol oferece dois caminhos, já implementados na Fase 2: os **alertas por e-mail** e o **registro por link**. Nos dois, a elegibilidade é calculada do mesmo jeito que nas fontes conectadas.

## Alertas por e-mail

A pessoa continua recebendo os alertas que já configurou no LinkedIn, Indeed, Glassdoor, Gupy, Catho, InfoJobs ou Vagas.com. Um Google Apps Script, instalado na conta Google dela, envia esses alertas ao Farol ([ADR 0010](adr/0010-alertas-por-email-com-apps-script.md)).

1. Em Configurações › Integrações › Alertas por e-mail, escolha o perfil, marque a autorização e clique em **Ativar e gerar o script**. O script já vem com o endereço do Farol e o token do perfil. O token aparece só nessa hora.
2. Em [script.google.com](https://script.google.com), com a conta do Gmail que recebe os alertas, crie um projeto, cole o script, salve e execute a função `instalarFarol` uma vez. O Google mostra o aviso "O Google não verificou este app", porque o script é da própria pessoa e não passou pela verificação do Google; basta permitir em **Avançado**.
3. A cada 15 minutos, o script procura alertas dos últimos 3 dias desses remetentes e envia só os que chegaram depois do último envio. Se o Farol não responder, ele tenta de novo na execução seguinte.
4. O Farol reconhece os links das vagas (LinkedIn, Gupy, Indeed, Glassdoor, Catho, InfoJobs, Vagas.com e outros) e guarda só a URL canônica, o título e o resumo que o alerta traz. O e-mail é descartado.

Limites do Google para contas pessoais (Apps Script): 90 minutos por dia de execução por gatilhos, 20.000 leituras de e-mail e 20.000 requisições externas por dia, e 6 minutos por execução. O uso típico fica muito abaixo disso.

## Registro por link

Em Oportunidades › **Registrar por link**, a pessoa cola o link de uma vaga de qualquer site. O Farol:

- reconhece o endereço canônico de sites conhecidos, para não duplicar uma vaga que já chegou por alerta;
- lê a página pública uma única vez, com proteção contra SSRF (ver [04 — Segurança e LGPD](04-seguranca-e-lgpd.md#buscas-e-páginas-externas)), e aproveita os dados estruturados `JobPosting` quando a página os publica;
- não abre páginas do LinkedIn, Indeed, Glassdoor, Facebook, Instagram e X, que proíbem leitura automatizada ou exigem login. Nesses casos, a pessoa informa o título.

## Candidaturas (Fase 4)

Nenhum sistema de vagas oferece ao candidato uma API para se candidatar: no Greenhouse, no Lever, no Ashby e na Gupy, ela exige a chave da empresa contratante. Por isso o Farol usa dois caminhos, os dois na conta da própria pessoa: uma extensão no navegador dela e o Gmail dela ([ADR 0014](adr/0014-extensao-no-navegador-da-pessoa.md) e [ADR 0015](adr/0015-candidatura-por-email-pelo-gmail-da-pessoa.md)).

### O que acontece em cada site

| Site | O Farol faz | Fica com a pessoa | O site recebe antes do Enviar |
| --- | --- | --- | --- |
| Greenhouse | Lê as perguntas na API pública antes de abrir a página, preenche tudo e anexa o currículo e a carta | Conferir, passar pelo CAPTCHA e clicar em Enviar | O arquivo do currículo, assim que é anexado |
| Lever | Preenche tudo e anexa o currículo | Conferir, passar pelo CAPTCHA e clicar em Enviar | O arquivo do currículo, que o Lever lê para completar campos |
| Ashby | Preenche tudo e anexa o currículo | Conferir, passar pelo CAPTCHA e clicar em Enviar | O arquivo e cada resposta, salvos conforme são preenchidos |
| Gupy, Workday | Preenche os dados e as perguntas objetivas | Entrar com a conta, fazer testes, aceitar termos e clicar em Enviar | O que o site salvar a cada etapa |
| Site da própria empresa | Preenche o formulário da página, quando a pessoa libera o endereço | Conferir e enviar. Com a opção ligada, a extensão pode enviar as candidaturas aprovadas, se não houver login, CAPTCHA, teste nem aceite | Depende do site |
| LinkedIn, Indeed, Glassdoor, Facebook, Instagram, X | Deixa contato, carta e respostas prontos para copiar | Preencher e enviar. Os termos desses sites não permitem automação, e o Farol não toca na página | Nada pelo Farol |
| Vaga que pede currículo por e-mail | Escreve o e-mail a partir da carta e envia pelo Gmail da pessoa, com o currículo em PDF | Revisar e aprovar | Não se aplica |

**Como cada um foi testado:** os formulários do Greenhouse, do Lever e do Ashby foram preenchidos em páginas reais, com dados fictícios e com todo envio bloqueado: nenhuma candidatura de teste chegou a uma empresa. Também há formulários de exemplo no repositório (`tests/extension`), que rodam com `npm run test:extension`. **A Gupy e o Workday não foram testados numa candidatura de verdade,** porque o formulário só aparece depois do login.

### Extensão do navegador

Funciona no Chrome e no Edge para computador, a partir da versão 116. Não está na loja: a pessoa baixa o pacote do próprio Farol, já com o endereço dele, e carrega a pasta.

1. Em Configurações › Integrações › Extensão do navegador, clique em **Baixar a extensão** e extraia o arquivo numa pasta que não vai ser apagada.
2. Abra `chrome://extensions` (ou `edge://extensions`), ligue o **Modo do desenvolvedor**, clique em **Carregar sem compactação** e escolha a pasta `farol-extensao`.
3. De volta à página da extensão no Farol, autorize e clique em **Conectar este navegador**.
4. Numa vaga, clique em **Candidatar-se** e depois em **Abrir e preencher**. Na página da vaga, clique no ícone do Farol para abrir o painel.

O painel mostra o que foi preenchido, o que conferir e o que falta. Uma resposta dada ali vai para o banco de respostas, se a pessoa quiser. Com várias candidaturas aprovadas, a aba **Fila** abre e preenche uma de cada vez. Se a pessoa já estiver na página de uma vaga que o Farol não conhece, dá para registrar a vaga pelo próprio painel.

### Envio pelo Gmail

Em Configurações › Integrações › Envio pelo Gmail, a pessoa gera o script, instala em [script.google.com](https://script.google.com) como **App da Web** (executar como "Eu", acesso para "Qualquer pessoa") e cola o endereço que termina em `/exec`. O Farol confere a conexão, e há um botão para mandar um teste para o próprio e-mail.

- A única permissão pedida é enviar e-mails. O script não lê a caixa.
- Contas pessoais do Google enviam até 100 e-mails por dia por scripts. O Farol para antes, nos limites do perfil, e tenta de novo 12 horas depois se a cota acabar.
- Sem o script, o botão **Abrir no meu Gmail** abre o e-mail pronto. A pessoa anexa o currículo, envia e marca **Já enviei**.

É um script diferente do que envia os alertas de vagas ao Farol. Dá para usar um, outro ou os dois.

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

**Conectados:** Groq, OpenRouter, Anthropic e OpenAI, cada um com a chave de API da própria conta ([ADR 0007](adr/0007-ia-multiprovedor-com-chaves-do-usuario.md)). O Farol confere a chave com o provedor antes de salvar.

| Provedor | Acesso | Modelos no Farol | O que o provedor faz com os dados da API |
| --- | --- | --- | --- |
| Groq | Plano gratuito sem cartão (no GPT-OSS 120B, 8 mil tokens por minuto e cerca de 100 pedidos por dia) ou pago por uso | GPT-OSS 120B (padrão), GPT-OSS 20B e Qwen 3.8 27B (prévia) | Não guarda o conteúdo por padrão; registros de confiabilidade e abuso ficam até 30 dias, e dá para ligar a retenção zero ([política](https://console.groq.com/docs/your-data)) |
| OpenRouter | Pago por uso, com créditos. Modelos com final `:free` não cobram: 20 pedidos por minuto e 50 por dia, ou 1.000 por dia depois de comprar US$ 10 em créditos | Lista ao vivo do OpenRouter, inclusive os modelos Gemini; a pessoa escolhe o modelo | O Farol só aceita provedores que não guardam nem treinam com os dados (`data_collection: deny`). Um modelo sem provedor assim não responde ([política](https://openrouter.ai/privacy)) |
| Anthropic (Claude) | Pago por uso, com créditos comprados antes | Claude Opus 5.5 (padrão), Claude Sonnet 5.5 e Claude Haiku 5.5 | Não usa o conteúdo para treinar e apaga em até 30 dias; conteúdo marcado por violar a política de uso pode ficar até 2 anos ([termos](https://www.anthropic.com/legal/commercial-terms)) |
| OpenAI | Pago por uso, com créditos comprados antes | GPT-6.2 Sol (padrão), GPT-6.1 Terra, GPT-6 Luna e GPT-6.3 Astra | Não usa o conteúdo para treinar; registros para monitorar abuso ficam até 30 dias ([política](https://openai.com/enterprise-privacy/)) |

Os preços por modelo e o custo de cada tarefa estão em [07 — Custos](07-custos.md#inteligência-artificial).

**Não conectados:**

| Provedor | Motivo |
| --- | --- |
| Google Gemini (API direta) | No nível gratuito, o Google usa o conteúdo enviado para melhorar produtos, com revisão humana, e recomenda não enviar dados pessoais ([termos](https://ai.google.dev/gemini-api/terms)). Os modelos Gemini continuam acessíveis pelo OpenRouter |
| Modelos locais (Ollama) | Exigem um computador ligado o tempo todo e não rodam na hospedagem gratuita. Ficam como próximo passo |
| Mistral | No plano gratuito "Experiment", as requisições podem ser usadas para treinar os modelos. Não serve para dados pessoais |
| Cerebras | Só créditos únicos de avaliação: o nível gratuito permanente acabou |

**Assinaturas de chat** (ChatGPT, Claude, Gemini) **não incluem créditos de API.** Cada conta cadastra as próprias chaves em Configurações › Provedores de IA. Antes do primeiro envio de cada perfil, a pessoa vê o que vai e o que nunca vai para a IA e dá um consentimento específico (ver [04 — Segurança e LGPD](04-seguranca-e-lgpd.md#inteligência-artificial)).

## Calendário, e-mail e notificações (Fases 5 e 7)

- **Calendários:** Google Calendar e Microsoft Graph, via OAuth, para criar lembretes. Até lá, a exportação `.ics` cobre o uso pessoal.
- **E-mail:** leitura de respostas de candidaturas pela Gmail API ou pelo Microsoft Graph, via OAuth, com escopos mínimos e consentimento explícito. Escopos de leitura do Gmail exigem verificação do aplicativo pelo Google para uso público. Em modo de teste, os tokens de atualização expiram em 7 dias. Por isso, os alertas de vagas da Fase 2 usam um Apps Script na conta da própria pessoa, sem OAuth.
- **Notificações externas:** e-mail transacional e notificações push do navegador, que não têm custo.
