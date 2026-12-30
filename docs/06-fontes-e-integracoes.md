# 06 — Fontes e integrações

**Situação atual (Fase 7):**

- **Vagas:** dezoito fontes conectadas (onze sites e serviços e sete sistemas de quadros de empresas), além de dois canais privados: os alertas que a pessoa já recebe por e-mail e o registro por link.
- **Eventos:** seis fontes abertas, sem chave. A pessoa ainda pode acompanhar grupos do Meetup e calendários `.ics`, registrar eventos por link ou à mão e ligar a busca na web, com a chave gratuita dela na Tavily.
- **Calendário:** o Farol grava os eventos salvos no Google Agenda e no Outlook de quem [conectar a conta](#gravação-direta-no-google-agenda-e-no-outlook-fase-7). Sem conta conectada, o calendário pode ser assinado por esses e outros aplicativos, ou baixado em arquivo.
- **IA:** [sete opções](#provedores-de-ia-fases-3-e-7): Groq, Cloudflare Workers AI, OpenRouter, Vercel AI Gateway, Anthropic e OpenAI, com a chave de cada conta, e um servidor da própria pessoa, como um modelo no computador dela.
- **Candidaturas:** pela [extensão do navegador](#candidaturas-fase-4) ou pelo [Gmail da própria pessoa](#envio-pelo-gmail).
- **Mercado:** 23 conjuntos de dados, sem chave: estatísticas oficiais, pesquisas e plataformas abertas, mais as contas do Farol sobre as vagas que ele lê ([ver a lista](#inteligência-de-mercado-fase-6)).
- **Avisos fora do Farol, conectados:** celular e computador (Web Push), e-mail pelo Gmail da pessoa e Telegram por um bot dela.
- **Respostas das empresas:** o Farol [reconhece no e-mail](#respostas-das-empresas-por-e-mail-fase-7) as que falam das candidaturas, por um script no Gmail da pessoa ou pela conta do Outlook. Qualquer mensagem também pode ser colada na página da candidatura.

As fontes de vagas e de eventos recebem só os critérios das buscas. As de mercado não recebem nada. Nenhuma recebe dados do perfil.

As informações abaixo foram levantadas em dezembro de 2026, a partir da documentação dos serviços e de fontes secundárias quando a oficial não estava acessível. Limites e termos mudam: confira os termos vigentes antes de ampliar o uso de uma fonte.

## Critérios para aceitar uma fonte

1. API oficial, dados abertos, feed público (RSS, JSON ou calendário iCal), quadro público de vagas mantido pelo sistema de recrutamento (ATS) da própria empresa ou páginas que o site libera no `robots.txt` e lista no mapa do site (sitemap), feito para leitura automática.
2. Termos de uso que permitam o uso pretendido, com atribuição e link para a página original quando exigidos.
3. Nada de raspagem de sites que a proíbem, nem de contornar login, CAPTCHA ou limites de uso. Endpoints internos não documentados só entram quando o próprio órgão ou a comunidade os documenta abertamente, e ficam marcados como instáveis.

## Vagas: fontes conectadas (Fases 2 e 7)

Cada conector tem testes com respostas reais gravadas (`tests/fixtures/sources`, reduzidas e sem dados pessoais). Há três exceções, testadas com vagas fictícias. No GitHub, o formato é o da documentação oficial, porque o ambiente em que o Farol é desenvolvido não alcança repositórios de terceiros. No IEL e na ONU, é o das respostas reais, lidas uma vez e conferidas fora do repositório: as do IEL citam pessoas nos títulos, e os termos da ONU não permitem redistribuir as dela. O catálogo com os mesmos dados fica em `src/modules/sources/registry.ts` e aparece em Configurações › Integrações.

| Fonte | Tipo | Leitura | Chave e cota | Termos respeitados |
| --- | --- | --- | --- | --- |
| [Remotive](https://remotive.com/api-documentation) | Feed global de vagas remotas | A cada 6 horas, uma leitura para toda a instalação | Sem chave. No máximo 4 leituras por dia, contadas no banco | Vagas com 24 horas de atraso. Cada vaga cita a Remotive e leva à página dela na Remotive. As vagas não são repassadas a outros sites |
| [Arbeitnow](https://www.arbeitnow.com/blog/job-board-api) | Feed global, Europa e remotas | A cada hora, até 3 páginas, parando nas vagas já conhecidas | Sem chave | API gratuita para uso moderado, com link de volta para a Arbeitnow. Uso comercial exige acordo com o site |
| [Himalayas](https://himalayas.app/api) | Consulta, vagas 100% remotas | Por operação, no máximo a cada hora, 3 consultas por execução | Funciona sem chave, com teto de 200 consultas por dia para a instalação. Com chave gratuita da própria conta, o teto é definido pela pessoa (até 10.000 por dia) | O botão de candidatura usa o link da Himalayas sem alterações. Cada vaga mostra o link para a página dela na Himalayas. Vagas expiradas são retiradas. Sem dados estruturados `JobPosting` nas páginas do Farol |
| [Adzuna](https://developer.adzuna.com) | Consulta, agregador em 19 países (Brasil, Itália, Alemanha, Espanha, França, Reino Unido e EUA, entre outros; Portugal não) | Por operação, no máximo a cada 2 horas, 4 consultas por execução | Chave gratuita obrigatória (`app_id` e `app_key`). Teto padrão de 80 consultas por dia por conta, ajustável até 250. O limite real da chave aparece no painel do desenvolvedor da Adzuna | Cada vaga identifica a Adzuna e leva pelo endereço de redirecionamento dela. Uso comercial exige licença |
| [Jooble](https://jooble.org/api/about) | Consulta, agregador do país do domínio da chave (`br.jooble.org` = Brasil) | Por operação, no máximo a cada 3 horas, 3 consultas por execução | Chave gratuita obrigatória, pedida no site do Jooble. O plano gratuito permite 100 consultas por dia por chave; o Farol usa 90 por padrão | Cada vaga leva pelo link do Jooble |
| [Remote OK](https://remoteok.com/legal) | Feed global de vagas remotas, com foco em tecnologia | A cada 3 horas, uma leitura para toda a instalação. A API mostra só as cerca de 100 vagas mais recentes, uns 4 dias de publicações | Sem chave | Cada vaga cita o Remote OK como fonte e leva à página dela lá, com um link comum, sem `nofollow` |
| [Jobicy](https://jobicy.com/jobs-rss-feed) | Consulta, vagas remotas dos últimos 7 dias | Por operação, no máximo a cada 3 horas, 2 consultas por execução. As rodadas automáticas evitam a virada da hora, como a documentação pede | Sem chave. Teto de 100 consultas por dia para a instalação | Crédito e link direto para a página da vaga no Jobicy, onde a candidatura começa |
| [Comunidades no GitHub](https://docs.github.com/en/rest/issues/issues#list-repository-issues) | Feed, vagas no Brasil em 9 comunidades de tecnologia (`backend-br`, `frontendbr`, `react-brasil`, `datascience-br`, `pydevbr`, `dotnetdevbr`, `phpdevbr`, `androiddevbr` e `qa-brasil`) | A cada 3 horas, as 100 publicações abertas mais recentes de cada uma | Sem chave, com [60 consultas por hora](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api) por endereço de internet. Com `GITHUB_TOKEN` no servidor, 5.000 | API oficial. O anúncio leva à publicação original, e o Farol não guarda quem publicou |
| [IEL Carreiras](https://carreiras.iel.org.br), dos núcleos estaduais do Instituto Euvaldo Lodi | Feed, vagas no Brasil: estágios, quase todas; bolsas de pesquisa e inovação, empregos e vagas de aprendiz | A cada 6 horas, o mapa do site e a página de cada estado com vagas (18 em dezembro de 2026, com 1.879 vagas), duas por vez | Sem chave. Cerca de 20 páginas por leitura, para toda a instalação | Não há API nem termos de uso publicados. O `robots.txt` libera as páginas de vagas, fecha só `/api/`, que o Farol não usa, e é conferido em toda leitura. Cada vaga cita o IEL Carreiras e leva à página dela lá |
| [UN Careers](https://careers.un.org), da ONU | Feed, vagas no mundo todo: cargos, consultorias e estágios, que não são pagos. Vem só o resumo, sem o texto do anúncio | A cada 6 horas, a [lista oficial em RSS](https://careers.un.org/jobfeed?isPage=true), com 476 itens em dezembro de 2026 | Sem chave. Uma leitura para toda a instalação | Os [termos](https://www.un.org/en/about-us/terms-of-use) permitem o uso pessoal e não comercial. Um produto pago precisa da autorização da ONU. Cada vaga cita a ONU e leva à página dela lá ([ADR 0032](adr/0032-vagas-da-onu.md)) |
| [JobTech Dev](https://jobsearch.api.jobtechdev.se), do serviço público de empregos da Suécia | Consulta, vagas publicadas na Suécia, a maioria em sueco | Só nas operações que incluem a Suécia. No máximo a cada 3 horas, 3 consultas por execução | Sem chave. Teto de 150 consultas por dia para a instalação | Dados abertos, licença CC0. O Farol pede só os campos da vaga, sem os contatos do anúncio |
| [Greenhouse](https://developers.greenhouse.io/job-board.html), [Lever](https://github.com/lever/postings-api) e [Ashby](https://developers.ashbyhq.com/docs/public-job-posting-api) | Quadro oficial de cada empresa | A cada hora, enquanto alguma operação acompanhar a empresa | Sem chave | API pública feita para divulgar as vagas da própria empresa. A candidatura acontece no site da empresa |
| [Workable](https://workable.readme.io/reference/jobs-1), [Recruitee](https://docs.recruitee.com/reference/offers) e [Personio](https://developer.personio.de/docs/retrieving-open-job-positions) | Quadro oficial de cada empresa | A cada 2 horas, enquanto alguma operação acompanhar a empresa | Sem chave | Listas públicas que alimentam o site de carreiras da empresa |
| [SmartRecruiters](https://developers.smartrecruiters.com/docs/posting-api) | Quadro oficial de cada empresa | A cada 3 horas. O texto de cada vaga vem em uma consulta separada: até 80 por leitura, e só das vagas novas ou alteradas | Sem chave | API pública de vagas publicadas. Em quadros com mais de 1.000 vagas, o Farol acompanha as 1.000 mais recentes e avisa |

**Adzuna num produto pago:** o uso pessoal é gratuito. Pelos [termos](https://developer.adzuna.com/docs/terms_of_service), mostrar os anúncios atrás de login ou de cobrança e publicar números calculados a partir deles exige licença comercial. Para vender o Farol, é preciso contratar essa licença ou desligar a fonte. Desde a Fase 6, os números de mercado não usam as vagas da Adzuna.

**Como cadastrar as chaves:** em Configurações › Integrações, cada conta cadastra as próprias chaves. Elas ficam criptografadas e nunca voltam para o navegador. Enquanto a chave não é cadastrada, a Adzuna e o Jooble aparecem como "Sem chave" no resultado das execuções que as usam, e essas execuções não aparecem como completas. As outras fontes funcionam normalmente.

- Adzuna: cadastro gratuito em [developer.adzuna.com/signup](https://developer.adzuna.com/signup).
- Jooble: pedido de chave em [jooble.org/api/about](https://jooble.org/api/about) (a chave vale para o domínio do país em que foi criada).
- Himalayas: chave opcional, pedida em [himalayas.app/api](https://himalayas.app/api).

**Quadros de empresas:** na operação, a pessoa cola o endereço da página de vagas da empresa (por exemplo, `boards.greenhouse.io/stripe`, `jobs.lever.co/palantir`, `jobs.ashbyhq.com/ramp`, `careers.smartrecruiters.com/BoschGroup`, `apply.workable.com/neowork`, `channable.recruitee.com` ou `personio.jobs.personio.de`). O Farol reconhece o sistema, confere se o quadro existe e passa a acompanhá-lo. O endereço de uma vaga também serve, menos no Workable, quando ele não traz o nome da empresa.

**O que cada leitura cobre:** uma leitura diz ao Farol que parte da lista ela trouxe. Só nessa parte uma vaga que sumiu é dada como encerrada ([ADR 0023](adr/0023-cada-leitura-declara-o-que-cobriu.md)). Quando uma parte não responde, como uma das comunidades do GitHub, a fonte aparece como **Consultada em parte**, e a execução, como parcial.

**Pesquisa avulsa:** em Oportunidades › **Pesquisar vagas**, a pessoa escreve o que procura ("estágio em marketing em Belo Horizonte") ou usa os filtros, sem criar uma operação ([ADR 0030](adr/0030-a-pesquisa-avulsa-pergunta-na-hora-e-conta-o-que-perguntou.md)). O Farol procura nas vagas que já tem e consulta na hora as fontes de busca, com até 75% da cota do dia de cada uma. A tela mostra com quantos termos cada fonte foi consultada, e **Consultar mais** faz as perguntas seguintes. Para o LinkedIn, o Indeed, a Gupy, o EURES e o Google, há atalhos com a mesma busca. O formato desses endereços vem de descrições de terceiros: não foi encontrada documentação dos próprios sites.

**Sites sem atalho próprio:** alguns não têm um endereço de busca que o Farol possa montar. Para eles, a pesquisa avulsa oferece a mesma busca no Google, restrita às páginas desses sites. Os atalhos aparecem conforme os países e o contrato pedidos:

| Atalho | Quando aparece |
| --- | --- |
| Vagas.com, InfoJobs e Catho; ProgramaThor e Trabalha Brasil | Vagas no Brasil |
| CIEE e Nube | Estágio ou aprendizagem no Brasil |
| Glassdoor, Wellfound e Eurojobs | Vagas fora do Brasil |
| Atados | Trabalho voluntário no Brasil |
| Idealist | Trabalho voluntário em qualquer país |

O Google continua mostrando vagas que já encerraram. Por isso, a busca traz só as páginas dos últimos 30 dias, ou do último ano no trabalho voluntário, a menos que a pessoa escolha outro prazo. O operador `site:` está na [documentação do Google](https://developers.google.com/search/docs/monitor-debug/search-operators/all-search-site); o filtro de data, não. A presença de cada site no Google foi vista para CIEE, Nube, Vagas.com, ProgramaThor, Atados e Idealist. Para os outros, não foi possível confirmar.

## Vagas: outras fontes viáveis (ainda não conectadas)

| Fonte | Cobertura | Acesso | Observações |
| --- | --- | --- | --- |
| Reed | Reino Unido | Cadastro de chave | Para operações nesse mercado |
| Findwork | Tecnologia | Cadastro de chave | Boa parte já chega por outras fontes |
| [Le Forem](https://www.leforem.be/open-data.html), serviço público de empregos da Valônia | Bélgica, em francês, com 23.728 vagas em 26/12/2026 | Dados abertos (CC BY-SA 4.0), sem chave | A cota diária do acesso anônimo já estava esgotada no dia da avaliação, e nenhuma vaga pôde ser lida |
| [Oportunidades da FAPESP](https://oportunidades.fapesp.br/) | Bolsas de pesquisa em São Paulo | Páginas liberadas pelo `robots.txt`, sem API nem RSS | Cerca de 100 bolsas abertas, metade de pós-doutorado e só 3 de iniciação científica |
| [jobs.ac.uk](https://www.jobs.ac.uk/feeds) | Universidades, sobretudo do Reino Unido | RSS oficial, sem chave | Não foram encontradas as condições para reutilizar as vagas |
| [ReliefWeb](https://apidoc.reliefweb.int/), da ONU | Ajuda humanitária, no mundo todo | API oficial, com um nome de aplicativo aprovado por eles | Os [termos](https://reliefweb.int/terms-conditions) permitem só o uso pessoal e não comercial |
| Agência Federal de Emprego da Alemanha (`rest.arbeitsagentur.de`) | Alemanha | Chave pública fixa (`X-API-Key: jobboerse-jobsuche`) | Interface descrita só pela comunidade (`bundesAPI/jobsuche-api`). Não foi encontrada confirmação de que o órgão autoriza outros programas a usá-la |

## Vagas: sem acesso viável

| Fonte | Motivo |
| --- | --- |
| LinkedIn | Não há API pública de busca. As APIs de vagas são para parceiros de publicação e não aceitam novas parcerias |
| Indeed e Glassdoor | Não há API pública de busca para candidatos |
| Gupy | A API oficial (`api.gupy.io/api/v2`) é para empresas clientes. O portal público usa endpoints sem documentação oficial, que não serão usados |
| EURES | Não há API oficial para desenvolvedores. O portal usa uma interface interna sem documentação |
| Vagas.com | Não há API pública. Os [termos](https://www.vagas.com.br/candidatos/termos-de-uso) (julho de 2026) proíbem reproduzir o conteúdo do site, mesmo em parte |
| InfoJobs e CIEE | Não foi encontrada API pública oficial |
| Nube | Não foi encontrada API nem termos de uso. As páginas chegam vazias e só se completam no navegador |
| ProgramaThor | Não há API nem RSS. Os [termos](https://programathor.com.br/terms) (cláusula 7.5) proíbem usar as informações do site para outros fins |
| Trabalha Brasil | Não foi encontrada API. O `robots.txt` bloqueia os robôs de coleta "para proteger dados" |
| SINE (governo federal) | A base é aberta só a empresas que intermediam mão de obra, por [chamada pública](https://agenciabrasil.ebc.com.br/economia/noticia/2019-03/sine-disponibiliza-dados-para-empresas-intermediadoras-de-mao-de-obra). A própria pessoa vê as vagas na [Carteira de Trabalho Digital](https://agenciagov.ebc.com.br/noticias/202501/vagas-de-emprego-do-sine-ja-podem-ser-visualizadas-no-app-carteira-de-trabalho-digital) |
| Wellfound | Os [termos](https://wellfound.com/terms) proíbem robôs e qualquer leitura automática, menos a dos buscadores públicos |
| Welcome to the Jungle, que [comprou a Otta em 2024](https://tech.eu/2024/01/22/welcome-to-the-jungle-acquires-job-search-platform-otta/) | Os [termos](https://www.welcometothejungle.com/en/pages/terms) (abril de 2026) proíbem a coleta e a republicação e exigem autorização até para links. Por isso, o Farol não oferece nem o atalho para a busca de lá |
| Eurojobs | O site recusou a leitura automática, inclusive a dos termos. Não foi encontrada API nem RSS |
| We Work Remotely | Os termos da API proíbem copiar, salvar ou guardar os dados |
| Landing.jobs | O `robots.txt` bloqueia a API, e os [termos](https://landing.jobs/tos) proíbem coletar e republicar as vagas |
| Working Nomads e The Muse | As páginas da documentação recusaram a leitura automática. Sem confirmar a permissão, a fonte não entra |
| USAJOBS (governo dos Estados Unidos) | Exige uma chave e o e-mail da pessoa em cada consulta, e quase todas as vagas são só para cidadãos do país |
| NAV (Noruega) | O acesso aberto é só para experimentos |
| Atados | Não há API pública, e o site respondeu com uma verificação de segurança |
| Pátria Voluntária (governo federal) | O `robots.txt` pede que nenhum robô leia o site. Não foi encontrado sinal de vagas ativas em 2026 |
| Idealist, que [incorporou o VolunteerMatch em 2025](https://www.idealist.org/en/about/volunteermatch-and-idealist-are-now-one-platform) | A API é só para parceiros |
| Voluntários da ONU, Portal Europeu da Juventude e [EURAXESS](https://euraxess.ec.europa.eu/) | Não foi encontrada API nem RSS para outros programas |
| Instituições da União Europeia ([EU Careers](https://eu-careers.europa.eu/en)) | Não foi encontrado RSS, e a página de vagas recusou a leitura automática |
| France Travail (França) e Job Market Finland (Finlândia) | As páginas com as condições de uso não puderam ser lidas |
| Teamtailor, Rippling, BambooHR, Breezy e Pinpoint | Não foi encontrada documentação pública de um quadro aberto de vagas |

Para essas plataformas, o Farol oferece três caminhos: os **alertas por e-mail** das que estão na lista abaixo, o **registro por link**, que aceita qualquer site, e os atalhos da pesquisa avulsa. Nos dois primeiros, a elegibilidade é calculada do mesmo jeito que nas fontes conectadas, e a pessoa pode [colar o texto completo da vaga](#texto-completo-da-vaga-fase-7).

## O que cobre cada tipo de oportunidade

| Tipo | Por onde chega hoje |
| --- | --- |
| Portais de emprego e plataformas de recrutamento | Fontes conectadas, alertas por e-mail, registro por link e atalhos |
| Sites de empresas, startups e empresas de tecnologia | Quadros oficiais em sete sistemas, acompanhados por operação; registro por link nos outros |
| Estágio, aprendizagem e trainee | IEL Carreiras, Adzuna, Arbeitnow e quadros de empresas; atalhos para o CIEE e o Nube |
| Comunidades profissionais | Nove comunidades de tecnologia no GitHub |
| Organizações internacionais | UN Careers, da ONU. As agências com portal próprio, como UNICEF e PNUD, pelo registro por link |
| Portais do governo | JobTech, na Suécia. No Brasil, o SINE só abre a base a empresas que intermediam mão de obra |
| Universidades e instituições de ensino | Bolsas de pesquisa e inovação do IEL e os eventos da área acadêmica. Não há fonte própria de vagas |
| Voluntariado | Atalhos para o Atados e o Idealist, com registro por link. Não há fonte própria |
| Empreendedorismo, feiras de carreira e cursos | [Eventos](#eventos-fase-5) |

## Alertas por e-mail

A pessoa continua recebendo os alertas que já configurou no LinkedIn, Indeed, Glassdoor, Gupy, Catho, InfoJobs ou Vagas.com. Um Google Apps Script, instalado na conta Google dela, envia esses alertas ao Farol ([ADR 0010](adr/0010-alertas-por-email-com-apps-script.md)).

1. Em Configurações › Integrações › Alertas por e-mail, escolha o perfil, marque a autorização e clique em **Ativar e gerar o script**. O script já vem com o endereço do Farol e o token do perfil. O token aparece só nessa hora.
2. Em [script.google.com](https://script.google.com), com a conta do Gmail que recebe os alertas, crie um projeto, cole o script, salve e execute a função `instalarFarol` uma vez. O Google mostra o aviso "O Google não verificou este app", porque o script é da própria pessoa e não passou pela verificação do Google; basta permitir em **Avançado**.
3. A cada 15 minutos, o script procura alertas dos últimos 3 dias dos `REMETENTES` listados no topo dele e envia só os que chegaram depois do último envio. As respostas e os encaminhamentos da pessoa, que o Gmail guarda na mesma conversa, não são enviados. Se o Farol não responder, ele tenta de novo na execução seguinte. Para receber alertas de outro site, basta incluir o endereço dele na lista.
4. O Farol reconhece os links das vagas (LinkedIn, Gupy, Indeed, Glassdoor, Catho, InfoJobs, Vagas.com e outros) e guarda só a URL canônica, o título e o resumo que o alerta traz. O e-mail é descartado.

Quando o script muda, a página avisa quem está com o antigo. Para trocar: gere um novo token, copie o script, abra o projeto que já existe em [script.google.com](https://script.google.com), troque todo o conteúdo e salve. O agendamento continua valendo.

Limites do Google para contas pessoais (Apps Script): 90 minutos por dia de execução por gatilhos, 20.000 leituras de e-mail e 20.000 requisições externas por dia, e 6 minutos por execução. O uso típico fica muito abaixo disso.

## Registro por link

Em Oportunidades › **Registrar por link**, a pessoa cola o link de uma vaga de qualquer site. O Farol:

- reconhece o endereço canônico de sites conhecidos, para não duplicar uma vaga que já chegou por alerta;
- lê a página pública uma única vez, com proteção contra SSRF (ver [04 — Segurança e LGPD](04-seguranca-e-lgpd.md#buscas-e-páginas-externas)), e aproveita os dados estruturados `JobPosting` quando a página os publica;
- não abre páginas do LinkedIn, Indeed, Glassdoor, Wellfound, Welcome to the Jungle, Facebook, Instagram e X, que proíbem leitura automatizada ou exigem login. Nesses casos, a pessoa informa título, empresa e local e, na página da vaga, cola o texto do anúncio.

## Texto completo da vaga (Fase 7)

Alguns caminhos não trazem o anúncio inteiro: os alertas por e-mail, os links de sites que o Farol não lê, a lista da ONU e, com só o começo do texto, a Adzuna e o Jooble. Nesses casos, a página da vaga avisa e oferece **Colar o texto da vaga** ([ADR 0033](adr/0033-a-pessoa-cola-o-texto-da-vaga.md)).

- O texto colado vale no lugar da descrição na elegibilidade, na análise, no currículo, na carta e na candidatura. São de 40 a 20.000 caracteres.
- Ele fica só naquele perfil. O nome e os contatos da própria pessoa saem antes de salvar; os da empresa ficam.
- A análise feita antes aparece como desatualizada. A análise automática das vagas dos alertas e da ONU espera o texto chegar.
- Dá para corrigir o texto ou voltar ao original a qualquer momento.

## Candidaturas (Fase 4)

Nenhum sistema de vagas oferece ao candidato uma API para se candidatar: no Greenhouse, no Lever, no Ashby e na Gupy, ela exige a chave da empresa contratante. Por isso o Farol usa dois caminhos, os dois na conta da própria pessoa: uma extensão no navegador dela e o Gmail dela ([ADR 0014](adr/0014-extensao-no-navegador-da-pessoa.md) e [ADR 0015](adr/0015-candidatura-por-email-pelo-gmail-da-pessoa.md)).

### O que acontece em cada site

| Site | O Farol faz | Fica com a pessoa | O site recebe antes do Enviar |
| --- | --- | --- | --- |
| Greenhouse | Lê as perguntas na API pública antes de abrir a página, preenche tudo e anexa o currículo e a carta | Conferir, passar pelo CAPTCHA e clicar em Enviar | O arquivo do currículo, assim que é anexado |
| Lever | Preenche tudo e anexa o currículo | Conferir, passar pelo CAPTCHA e clicar em Enviar | O arquivo do currículo, que o Lever lê para completar campos |
| Ashby | Preenche tudo e anexa o currículo | Conferir, passar pelo CAPTCHA e clicar em Enviar | O arquivo e cada resposta, salvos conforme são preenchidos |
| Gupy, Workday, IEL Carreiras e Inspira (ONU) | Preenche os dados e as perguntas objetivas | Entrar com a conta, fazer testes, aceitar termos e clicar em Enviar | O que o site salvar a cada etapa |
| Site da própria empresa | Preenche o formulário da página, quando a pessoa libera o endereço | Conferir e enviar. Com a opção ligada, a extensão pode enviar as candidaturas aprovadas, se não houver login, CAPTCHA, teste nem aceite | Depende do site |
| SmartRecruiters, Workable, Recruitee, Personio | O mesmo do site da própria empresa. São reconhecidos pelo endereço, mas **o preenchimento neles ainda não foi testado em páginas reais** | Conferir e enviar | Depende do site |
| Publicação numa comunidade do GitHub | Leva ao e-mail ou à página que o anúncio indica. Se for um e-mail, escreve a mensagem | O que o anúncio pedir. O Farol não escreve no GitHub, e os comentários de lá são públicos | Nada pelo Farol |
| LinkedIn, Indeed, Glassdoor, Wellfound, Welcome to the Jungle, Facebook, Instagram, X | Deixa contato, carta e respostas prontos para copiar. Se o texto colado pedir o currículo por e-mail, escreve a mensagem | Preencher e enviar. Os termos desses sites não permitem automação, e o Farol não toca na página | Nada pelo Farol |
| Vaga que pede currículo por e-mail | Escreve o e-mail a partir da carta e envia pelo Gmail da pessoa, com o currículo em PDF | Revisar e aprovar | Não se aplica |

**Como cada um foi testado:** os formulários do Greenhouse, do Lever e do Ashby foram preenchidos em páginas reais, com dados fictícios e com todo envio bloqueado: nenhuma candidatura de teste chegou a uma empresa. Também há formulários de exemplo no repositório (`tests/extension`), que rodam com `npm run test:extension`. **A Gupy, o Workday, o IEL e o Inspira não foram testados numa candidatura de verdade,** porque o formulário só aparece depois do login.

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

## Eventos (Fase 5)

A pessoa escreve o que procura ("Eventos de empreendedorismo em São Paulo nos próximos 60 dias") ou usa os filtros, e o Farol consulta as fontes abaixo. A frase é lida por regras, sem IA, e vira filtros que a pessoa vê e corrige. As decisões estão nos ADRs [0017](adr/0017-eventos-de-fontes-abertas-e-da-propria-pessoa.md), [0018](adr/0018-calendario-proprio-e-assinatura-por-endereco-privado.md) e [0019](adr/0019-eventos-publicos-privados-e-aviso-de-mudancas.md).

### Fontes conectadas

Todas funcionam sem chave. O catálogo com os mesmos dados fica em `src/modules/events/registry.ts` e aparece em Configurações › Integrações. Os conectores têm testes com respostas gravadas em `tests/fixtures/events`, sem dados pessoais.

| Fonte | O que cobre | Leitura | Termos respeitados |
| --- | --- | --- | --- |
| [confs.tech](https://confs.tech/) | Conferências de tecnologia, desenvolvimento e design no mundo todo. Não informa horário nem preço | Uma vez por dia, para toda a instalação | [Repositório público](https://github.com/tech-conferences/conference-data) com licença MIT |
| [developers.events](https://developers.events/) | Conferências e encontros de desenvolvimento, com mais força na Europa. Não informa horário nem preço | Uma vez por dia, para toda a instalação | [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/deed.pt-br): exige o crédito e **não permite uso comercial** |
| [Agenda Tech Brasil](https://github.com/agenda-tech-brasil/agenda-tech-brasil) | Eventos de tecnologia no Brasil, por estado | Uma vez por dia, para toda a instalação | Sem licença declarada. O Farol guarda só os fatos (nome, data, lugar e link), com o crédito. Uso comercial precisa de autorização |
| [Sebrae](https://loja.sebrae.com.br/) | Palestras, oficinas e cursos das lojas estaduais, quase todos gratuitos, com horário, endereço, público e preço | Cada loja, uma vez por dia, até 8 lojas por vez. Só abre as páginas novas, as alteradas e as que não confere há 3 dias | Lê a lista de páginas que cada loja declara no `robots.txt`. Os [termos](https://sp.loja.sebrae.com.br/termo-de-uso-loja-sebrae) permitem o uso pessoal com a citação da fonte e **proíbem a distribuição comercial sem autorização** |
| [OpenAgenda](https://openagenda.com/) | Eventos de prefeituras, universidades, serviços de emprego e associações. Quase todos na França, com alguns em países vizinhos | Consulta por assunto, lugar e período; cada consulta, a cada 12 horas | [Base pública do OpenDataSoft](https://public.opendatasoft.com/explore/assets/evenements-publics-openagenda/), Licence Ouverte 1.0, com o crédito. Os contatos de quem cadastrou o evento não são pedidos nem guardados |
| [Luma](https://luma.com/discover) | Agenda pública de 87 cidades, entre elas São Paulo, Rio de Janeiro e Lisboa. É uma seleção curta, feita pelo próprio Luma | Calendário `.ics` de cada cidade, a cada 12 horas, até 8 cidades por vez | Usa a assinatura de calendário que o Luma oferece ao público. Os nomes de quem organiza não são guardados |

Cada evento mostra a origem, a data da última conferência e o link oficial. Quando o mesmo evento está em duas fontes, ele aparece uma vez, com as duas origens.

### O que as fontes têm no Brasil

As fontes abertas são fortes na Europa e fracas no Brasil. Em 22/12/2026, sem o Sebrae, elas somavam **10 eventos futuros no Brasil**. As lojas do Sebrae acrescentam cerca de 300 páginas de eventos, mas **só em 15 dos 27 estados**:

| Páginas de eventos | Estados |
| --- | --- |
| Mais de 50 | RO (86), RJ (59) e GO (56) |
| De 10 a 50 | MS (27), PE (25), BA (12) e SP (12) |
| Menos de 10 | PB (7), RN (7), AP (4), PI (2), RR (2), AM (1), ES (1) e TO (1) |
| Nenhuma | AC, AL, CE, DF, MA, MG, MT, PA, PR, RS, SC e SE |

A lista de cada loja pode levar alguns dias para mostrar um evento novo. Para o resto do Brasil, o caminho são os canais abaixo.

### O que cada pessoa acrescenta

| Canal | Como funciona |
| --- | --- |
| **Registrar por link** | A pessoa cola o endereço da página do evento, inclusive de Sympla, Even3, Doity, Eventbrite, Luma e Meetup. O Farol lê os dados que a página publica. Se faltar algo, abre o formulário já preenchido com o que conseguiu ler. Até 30 links por hora |
| **Cadastrar à mão** | Para eventos sem página ou que chegam por mensagem |
| **Acompanhar uma agenda** | Uma cidade do Luma, um grupo do Meetup (a cada 12 horas) ou qualquer calendário com endereço `.ics` (a cada 6 horas), como o de uma universidade, de uma comunidade ou o próprio Google Agenda. Até 20 por perfil. Os eventos de um `.ics` aparecem só para aquele perfil, e o endereço fica criptografado |
| **Buscar na web** | Opcional, com a chave gratuita da pessoa na [Tavily](https://app.tavily.com). Cada busca gasta 1 crédito e devolve até 10 páginas. O Farol lê os dados estruturados das que permitem. Com a IA autorizada no perfil, ela procura eventos no texto de até 5 páginas por busca; as outras ficam para a pessoa conferir |

**Atalhos para outros sites:** a tela de busca traz links com as mesmas palavras para a Sympla, o Even3, o Eventbrite, o Meetup e o Google. O Farol não lê esses resultados. A pessoa abre, escolhe um evento e cola o link dele.

**Meetup:** o `robots.txt` do site libera o calendário público de cada grupo, mas a página de termos recusa leitura automática e não pôde ser conferida. Por isso o Farol só lê os grupos que a pessoa escolher e não procura grupos sozinho.

**Tavily:** recebe só o texto da busca (assunto, lugar e período), que aparece na tela antes do envio. Pelos [termos](https://www.tavily.com/terms) e pela [política de privacidade](https://www.tavily.com/privacy), ela pode usar esse texto para melhorar os serviços dela. O limite diário padrão é de 30 buscas, ajustável.

**Eventos lidos pela IA** entram como "informações incompletas" até a pessoa conferir. O código compara a resposta com o texto da página e recusa datas, preços e idades que não estejam nele.

### Sites abertos só quando a pessoa cola o link

Os termos destes sites proíbem a leitura automatizada ou a reprodução do conteúdo, ou o site não tem busca pública. O Farol abre a página uma vez, a pedido da pessoa, guarda só os fatos (nome, data, lugar e preço), sem a descrição, e não a relê sozinho.

| Site | Motivo |
| --- | --- |
| Even3 | Os [termos](https://legal.even3.com/even3-eventos/participante/termos-de-uso-2/) restringem a coleta automatizada e a reprodução |
| Doity | Os termos proíbem a coleta automatizada (cláusula 31.4) |
| Eventbrite | A busca pública da API foi encerrada, e os [termos](https://www.eventbrite.co.uk/support/articleredirect?anum=8477) proíbem a coleta automatizada (seção 13) |
| Sympla | A API é só para organizadores, sobre os próprios eventos |
| Luma e Meetup (páginas de eventos) | Só os calendários públicos servem para leitura automática |

Páginas do LinkedIn, Facebook, Instagram e X não são abertas nem por link: a pessoa preenche os dados.

### Fontes avaliadas e deixadas de fora

| Fonte | Motivo |
| --- | --- |
| Ticketmaster Discovery API | Estava no roteiro. Tem chave gratuita, mas cobre shows, esportes e teatro, e quase nada de eventos profissionais |
| API do Meetup | Exclusiva para assinantes do Meetup Pro, com aprovação |
| API do Luma | Exige Luma Plus, e cada chave vale para um calendário |
| Senac São Paulo | O site recusa a leitura automática (403) |
| Eventos da USP e da UFJF | O primeiro encerra a conexão; o segundo só oferece notícias, sem as datas dos eventos |
| Mapas culturais do governo federal | Protegidos por um desafio contra robôs, que o Farol não contorna |
| Google Developer Groups | O `robots.txt` não permite |
| Portais da União Europeia | Não oferecem feed de eventos |
| Feiras profissionais no Brasil | Não foi encontrado um calendário aberto |
| Busca interna da loja do Sebrae | Serviço sem documentação para terceiros. O Farol usa só a lista de páginas declarada no `robots.txt` |
| PredictHQ | O plano gratuito é limitado ou de avaliação |

## Inteligência de mercado (Fase 6)

Os números de países, profissões, salários e tendências vêm de fontes públicas, sem chave. Cada um aparece com a fonte, a data, o tamanho da amostra (quando a fonte informa) e a confiança. As decisões estão nos ADRs [0020](adr/0020-numeros-de-mercado-com-fonte-data-e-confianca.md), [0021](adr/0021-ranking-de-paises-explicado-e-por-perfil.md) e [0022](adr/0022-relatorio-guarda-os-numeros-e-a-ia-so-escreve.md).

O catálogo com os mesmos dados fica em `src/modules/market/datasets.ts` e aparece em Inteligência › Mercado de trabalho › **Fontes e método**, com a última leitura, a citação e o que cada fonte não mostra. Os conectores têm testes com respostas gravadas em `tests/fixtures/market`.

### Fontes lidas pelo Farol

Uma leitura serve a toda a instalação. O intervalo é o mínimo entre duas leituras.

| Fonte | O que o Farol usa | Cobertura | Intervalo | Licença |
| --- | --- | --- | --- | --- |
| [Banco Mundial](https://data.worldbank.org/indicator/PA.NUS.PRVT.PP) | Nível de preços, câmbio médio e desemprego, geral e de jovens | 53 países | 14 dias | CC BY 4.0 |
| [OIT (ILOSTAT)](https://ilostat.ilo.org/data/) | Pessoas ocupadas em tecnologia, desde 2018 | Países que publicam a profissão em detalhe. Canadá, Japão, Coreia do Sul e Nova Zelândia não | 14 dias | CC BY 4.0 |
| [Eurostat, especialistas](https://ec.europa.eu/eurostat/databrowser/view/isoc_sks_itspt/default/table?lang=en) | Especialistas em tecnologia, numa definição mais ampla que a da OIT | Europa | 14 dias | [CC BY 4.0](https://ec.europa.eu/eurostat/help/copyright-notice) |
| [Eurostat, anúncios on-line](https://ec.europa.eu/eurostat/databrowser/view/isoc_sk_oja1/default/table?lang=en) | Peso da tecnologia nos anúncios. Estatística em desenvolvimento: fica fora da nota dos países | Europa | 14 dias | CC BY 4.0 |
| [Eurostat, vagas abertas](https://ec.europa.eu/eurostat/databrowser/view/jvs_q_r21/default/table?lang=en) | Vagas em aberto e taxa de vagas no setor de tecnologia | Europa, só os países que publicam | 14 dias | CC BY 4.0 |
| [Eurostat, salários](https://ec.europa.eu/eurostat/databrowser/view/earn_ses22_49/default/table?lang=en) | Salário médio no setor de informação e comunicação, em 2022 | Europa | 30 dias | CC BY 4.0 |
| [Eurostat, imposto](https://ec.europa.eu/eurostat/databrowser/view/earn_nt_taxrate/default/table?lang=en) | Imposto e contribuição do empregado | Bulgária, Chipre, Croácia, Malta e Romênia, que não estão na OCDE | 30 dias | CC BY 4.0 |
| [OCDE, Taxing Wages](https://www.oecd.org/en/publications/taxing-wages_20725124.html) | Imposto e contribuição do empregado, em três níveis de salário | 38 países | 30 dias | [Termos da OCDE](https://www.oecd.org/en/about/terms-conditions.html), que permitem uso comercial com o crédito |
| [IBGE, Censo 2022](https://sidra.ibge.gov.br/tabela/10283) | Pessoas e rendimento por profissão | Brasil | 60 dias | Dados abertos do governo federal |
| [Statistics Canada, ocupação](https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1410041601) | Pessoas ocupadas no grupo que inclui tecnologia | Canadá | 30 dias | [Open Licence](https://www.statcan.gc.ca/en/terms-conditions/open-licence) |
| [Statistics Canada, vagas](https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=1410044401) | Vagas e salário oferecido por profissão, a cada trimestre | Canadá | 14 dias | Open Licence |
| [ONS, série JP9P](https://www.ons.gov.uk/employmentandlabourmarket/peopleinwork/employmentandemployeetypes/timeseries/jp9p/lms) | Vagas no setor de informação e comunicação | Reino Unido | 14 dias | [OGL 3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/) |
| [Indeed Hiring Lab, por área](https://github.com/hiring-lab/job_postings_tracker) | Índice de anúncios por área, desde 2020 | Estados Unidos, Reino Unido, Canadá, Alemanha, França e Austrália | 7 dias | CC BY 4.0 |
| [Indeed Hiring Lab, remoto](https://github.com/hiring-lab/remote-tracker) | Parte dos anúncios que cita trabalho remoto ou híbrido | Os seis acima e a Irlanda | 14 dias | CC BY 4.0 |
| [Indeed Hiring Lab, IA](https://github.com/hiring-lab/ai-tracker) | Parte dos anúncios que cita inteligência artificial | Os mesmos | 14 dias | CC BY 4.0 |
| [GitHub Innovation Graph](https://innovationgraph.github.com/global-metrics/programming-languages) | Linguagens com mais pessoas programando | Mundo, por país | 30 dias | CC0 |
| [Stack Overflow, tecnologias](https://survey.stackoverflow.co/2026/technology) | Linguagens, bancos de dados, nuvem e frameworks mais usados, de 2021 a 2026, pelo pacote do [DataHub](https://datahub.io/core/developer-survey) | Mundo | 60 dias | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) |

### Fontes em arquivo

Cinco fontes são grandes demais para ler no servidor. O projeto guarda um resumo delas em `src/modules/market/snapshots`, com a origem e a licença de cada um, e `npm run market:snapshots` refaz os arquivos.

| Fonte | O que o Farol usa | Números de |
| --- | --- | --- |
| [BLS](https://www.bls.gov/ooh/computer-and-information-technology/), pelo O*NET OnLine | Faixas de salário, emprego e projeção para dez anos, nos Estados Unidos | Maio de 2025 e 2025–2035 |
| [O*NET 31.1](https://www.onetonline.org/find/family?f=15) | Tecnologias mais pedidas e formação por profissão, nos Estados Unidos | Novembro de 2026 |
| [ONS, tabela 14 da ASHE](https://www.ons.gov.uk/employmentandlabourmarket/peopleinwork/earningsandworkinghours/datasets/occupation4digitsoc2010ashetable14) | Faixas de salário por profissão, no Reino Unido | 2026, provisórios |
| [Job Bank](https://open.canada.ca/data/en/dataset/adad580f-76b0-4502-bd05-20c125de9116) | Faixas de salário por hora e por profissão, no Canadá | Edição de 2026 |
| [Stack Overflow, remuneração](https://survey.stackoverflow.co/2025) | Mediana declarada por país, profissão e experiência, a partir de 20 respostas | 2025. As respostas individuais de 2026 ainda não tinham sido publicadas em 23/12/2026 |

### Vagas lidas pelo Farol

A cada três dias, o Farol conta o que pedem as vagas de tecnologia abertas que ele já leu: tecnologias, idiomas, diploma, nível, modalidade e empresas.

- Entram as vagas de todas as fontes públicas sem chave: Remotive, Arbeitnow, Himalayas, Remote OK, Jobicy, comunidades no GitHub, Platsbanken e quadros oficiais de empresas. As cinco últimas chegaram na Fase 7, então parte da mudança de uma semana para outra pode vir delas, e não do mercado.
- **Adzuna e Jooble ficam de fora.** Os [termos da Adzuna](https://developer.adzuna.com/docs/terms_of_service) exigem licença comercial para publicar números feitos a partir dos anúncios. Os do Jooble não puderam ser lidos. O **IEL Carreiras** também não entra: quase só tem estágios, em parte dos estados, e distorceria os números do Brasil. As vagas da **ONU** não representam nenhum país, e os termos dela não permitem compilar o conteúdo.
- Uma porcentagem só aparece com 30 vagas ou mais, sempre com o tamanho da amostra.
- É a amostra que chega às buscas, não o mercado inteiro. Ela pesa para vagas remotas e em inglês, e por isso nunca é usada para dizer qual país tem mais vagas.

### Condições para profissionais estrangeiros

Os vistos, os salários mínimos e as regras vêm das páginas oficiais, lidas em 23/12/2026, com o link e a data em cada quadro. São mantidos à mão em `src/modules/market/foreigners.ts`, porque mudam por lei, não por estatística.

| Mercado | O que o Farol traz |
| --- | --- |
| Alemanha, Portugal, França, Países Baixos e Irlanda | As regras e os valores de cada país |
| Outros países da União Europeia | As regras gerais do [Cartão Azul](https://home-affairs.ec.europa.eu/policies/migration-and-asylum/eu-immigration-portal/eu-blue-card_en), que não existe na Dinamarca nem na Irlanda |
| Reino Unido, Canadá e Estados Unidos | Skilled Worker, Global Talent Stream com Express Entry e H-1B |
| Demais países | Só o endereço da página oficial, sem números |

Isso não substitui orientação jurídica: as regras mudam, e a página oficial é a que vale.

### Fontes avaliadas e deixadas de fora

| Fonte | Motivo |
| --- | --- |
| Estatísticas da Adzuna e do Jooble | Termos de uso (ver acima) |
| API e site do BLS | O site recusa leitura automática, e a API sem chave tem cota por endereço de internet, dividida com quem usa a mesma hospedagem. Os mesmos números estão no O*NET OnLine |
| IBGE, PNAD Contínua | Mais recente que o Censo, mas não separa as profissões de tecnologia na consulta aberta |
| Contar as vagas do Farol por país | Mediria as fontes conectadas, não o mercado |

## Pesquisa na web (descoberta ampla)

A Fase 5 usa a Tavily para achar páginas de eventos (ver [acima](#o-que-cada-pessoa-acrescenta)). O mesmo tipo de serviço pode servir, mais adiante, para encontrar páginas de carreira e quadros de ATS de empresas-alvo.

| Serviço | Situação |
| --- | --- |
| Google Programmable Search (Custom Search JSON API) | Fechada para novos clientes desde 20/01/2026; encerra para todos em 01/01/2027. Não será usada |
| Brave Search API | US$ 5 por 1.000 buscas, com US$ 5 de crédito por mês (cerca de 1.000 buscas). Exige cartão |
| Tavily | **Conectada para eventos (Fase 5),** com a chave de cada conta: [1.000 créditos gratuitos por mês](https://docs.tavily.com/documentation/api-credits), sem cartão. Uma busca básica gasta 1 |
| Exa | Créditos iniciais e crédito mensal gratuito |

## Provedores de IA (Fases 3 e 7)

Cada conta usa as próprias chaves de API ([ADR 0007](adr/0007-ia-multiprovedor-com-chaves-do-usuario.md)) ou um servidor dela ([ADR 0027](adr/0027-provedores-novos-e-modelo-local.md)). O Farol confere a chave com o provedor antes de salvar. As páginas citadas foram lidas em 23/12/2026.

**Conectados:**

| Provedor | Acesso | Modelos no Farol | O que o provedor faz com os dados da API |
| --- | --- | --- | --- |
| Groq | Plano gratuito sem cartão (no GPT-OSS 120B, 8 mil tokens por minuto e cerca de 100 pedidos por dia) ou pago por uso | GPT-OSS 120B (padrão), GPT-OSS 20B e Qwen 3.8 27B (prévia) | Não guarda o conteúdo por padrão; registros de confiabilidade e abuso ficam até 30 dias, e dá para ligar a retenção zero ([política](https://console.groq.com/docs/your-data)) |
| Cloudflare Workers AI | Cota gratuita de 10 mil neurônios por dia, renovada à meia-noite em UTC. Acima disso, só no plano Workers Paid, a US$ 0,011 por mil neurônios ([preços](https://developers.cloudflare.com/workers-ai/platform/pricing/)). Pede um token e o Account ID | GPT-OSS 120B (padrão), Gemma 4 26B, GLM 4.7 Flash e Llama 3.3 70B | Não usa o conteúdo para treinar e não o guarda depois de responder, salvo exceções de segurança e da lei ([política](https://developers.cloudflare.com/workers-ai/platform/data-usage/)) |
| OpenRouter | Pago por uso, com créditos. Modelos com final `:free` não cobram: 20 pedidos por minuto e 50 por dia, ou 1.000 por dia depois de comprar US$ 10 em créditos | Lista ao vivo do OpenRouter, inclusive os modelos Gemini; a pessoa escolhe o modelo | O Farol só aceita provedores que não guardam nem treinam com os dados (`data_collection: deny`). Um modelo sem provedor assim não responde ([política](https://openrouter.ai/privacy)) |
| Vercel AI Gateway | US$ 5 por mês em créditos gratuitos, para parte dos modelos. Quem compra créditos passa a pagar por uso e perde os gratuitos ([preços](https://vercel.com/docs/ai-gateway/pricing)) | Lista ao vivo da Vercel, só com os modelos que dão resposta estruturada e têm um provedor que não treina com o conteúdo | O Farol só aceita provedores que não usam o conteúdo para treino (`disallowPromptTraining`). O tempo em que cada um guarda registros varia ([política](https://vercel.com/docs/ai-gateway/capabilities/disallow-prompt-training)) |
| Servidor da pessoa | Ollama, LM Studio, llama.cpp, vLLM ou outro serviço com a API no formato da OpenAI. Sem custo por uso ou com o preço que a pessoa informar | Os instalados no servidor | O conteúdo vai só para o endereço informado. Com o modelo no computador da pessoa, não sai dele |
| Anthropic (Claude) | Pago por uso, com créditos comprados antes | Claude Opus 5.6 (padrão), Claude Sonnet 5.6, Claude Haiku 5.5 e as versões 5.5 do Opus e do Sonnet | Não usa o conteúdo para treinar e apaga em até 30 dias; conteúdo marcado por violar a política de uso pode ficar até 2 anos ([termos](https://www.anthropic.com/legal/commercial-terms)) |
| OpenAI | Pago por uso, com créditos comprados antes | GPT-6.2 Sol (padrão), GPT-6.1 Terra, GPT-6 Luna e GPT-6.3 Astra | Não usa o conteúdo para treinar; registros para monitorar abuso ficam até 30 dias ([política](https://openai.com/enterprise-privacy/)) |

Os preços por modelo e o custo de cada tarefa estão em [07 — Custos](07-custos.md#inteligência-artificial).

### Como os provedores se revezam

- **Ordem:** as tarefas seguem a ordem que a pessoa define na tela, arrastando. Um tipo de tarefa pode ter uma escolha própria.
- **Pausa:** um provedor pausado não recebe nada, e a chave continua guardada.
- **Cota esgotada:** quando um provedor avisa que a cota do dia acabou, o Farol para de chamá-lo até ela voltar e segue com o próximo. Com todos sem cota, a tarefa espera na fila por até dois dias, e um provedor novo ou reativado a retoma na hora.
- **Uso de hoje:** a tela mostra quanto da cota gratuita do Groq, da Cloudflare e do OpenRouter o Farol já usou no dia. É a conta do Farol: o uso da mesma chave em outros programas não aparece.

### Modelo no computador da pessoa

O Farol precisa conseguir chegar ao servidor do modelo:

| Onde o Farol roda | Como usar um modelo local |
| --- | --- |
| No mesmo computador ou na mesma rede | Quem administra o Farol libera o endereço em `AI_LOCAL_HOSTS` (ver [09](09-operacao.md#modelo-local-de-ia)). O endereço padrão do Ollama é `http://localhost:11434`, e o do LM Studio, `http://localhost:1234` |
| Publicado na internet (Vercel, por exemplo) | Ele não alcança a rede da casa. Só funciona com um endereço `https://` público que leve ao servidor e peça uma chave. O LM Studio tem chave própria ([autenticação](https://lmstudio.ai/docs/developer/core/authentication)). O Ollama não tem: não exponha a porta dele na internet |

- **Teste:** ao salvar, o Farol faz um pedido curto de verdade. Ele descobre qual formato de resposta o servidor aceita e o contexto com que o modelo foi carregado.
- **Contexto:** análises e currículos pedem uns 16 mil tokens. O Ollama escolhe o contexto pela memória da placa de vídeo, e com pouca memória ele começa em 4 mil ([documentação](https://docs.ollama.com/context-length)). Para aumentar, defina `OLLAMA_CONTEXT_LENGTH=16000`. Um pedido que não cabe vai para o próximo provedor, em vez de ser cortado sem aviso.
- **Qualidade:** a nota e a fidelidade continuam conferidas pelo código, mas um modelo pequeno lê pior o anúncio. O Farol sugere 7 bilhões de parâmetros ou mais.

**Não conectados:**

| Provedor | Motivo |
| --- | --- |
| Google Gemini (API direta) | No nível gratuito, o Google usa o conteúdo enviado para melhorar produtos, com revisão humana, recomenda não enviar dados pessoais e exige 18 anos ([termos](https://aistudio.google.com/docs/terms)). Os modelos Gemini continuam acessíveis pelo OpenRouter e pela Vercel |
| Mistral | O modo gratuito não inclui o uso da API e pode usar o conteúdo para treinar os modelos |
| Cerebras | Só um período de avaliação: não há nível gratuito permanente |
| GitHub Models | Encerrado em 30/07/2026 |

**Assinaturas de chat** (ChatGPT, Claude, Gemini) **não incluem créditos de API.** Cada conta cadastra as próprias chaves em Configurações › Provedores de IA. Antes do primeiro envio de cada perfil, a pessoa vê o que vai e o que nunca vai para a IA e dá um consentimento específico (ver [04 — Segurança e LGPD](04-seguranca-e-lgpd.md#inteligência-artificial)).

## Calendário em outros aplicativos (Fase 5)

O Farol tem o próprio calendário, com os próprios lembretes, e não depende de nenhum aplicativo externo. Para ver os eventos também em outro lugar, há três caminhos sem senha nem autorização de acesso à conta da pessoa, além da [gravação direta](#gravação-direta-no-google-agenda-e-no-outlook-fase-7):

| Caminho | Como funciona | Quando usar |
| --- | --- | --- |
| **Assinar o calendário** | O Farol cria um endereço privado, e o Google Agenda, o Outlook ou o calendário do celular passam a ler os eventos salvos sozinhos. Dá para incluir entrevistas e tarefas das candidaturas | Uso contínuo. Só funciona com o Farol publicado na internet, em `https://` |
| **Adicionar um evento** | Botões que abrem o Google Agenda ou o Outlook com o evento preenchido | Um evento isolado |
| **Baixar em arquivo** | Um `.ics` com um evento ou com todos os salvos | Qualquer calendário. É uma cópia: não se atualiza |

O que saber sobre cada aplicativo:

- **Google Agenda:** a assinatura por endereço é feita [no computador](https://support.google.com/calendar/answer/37100?hl=en); depois, os eventos aparecem também no celular. Quem decide quando reler o endereço é o Google. Há relatos de 12 a 24 horas de espera ([exemplo](https://usecarly.com/blog/google-calendar-ics-refresh-rate/)). Um arquivo importado [não se atualiza](https://support.google.com/calendar/answer/37118?hl=en).
- **Outlook:** o botão da tela abre a versão web, que pede a conta da pessoa.
- **Lembretes:** os do Farol são os confiáveis. O arquivo leva os avisos de cada evento, mas cada aplicativo decide se os usa num calendário assinado.

O endereço funciona como uma chave: quem o tiver vê os eventos. Ele aparece uma vez, na criação, e pode ser trocado ou desligado quando a pessoa quiser (ver [04 — Segurança e LGPD](04-seguranca-e-lgpd.md#eventos-e-calendário)).

## Gravação direta no Google Agenda e no Outlook (Fase 7)

Em **Configurações › Integrações**, cada perfil pode conectar uma conta. O Farol cria nela um calendário separado, "Farol: nome do perfil", e mantém ali os eventos salvos: o que muda no Farol muda lá em segundos. A decisão está no [ADR 0025](adr/0025-gravar-num-calendario-proprio-com-o-login-da-pessoa.md).

| | Google Agenda | Outlook |
| --- | --- | --- |
| O que a pessoa cadastra | Um aplicativo de login no Google Cloud, no [modo pessoal](https://support.google.com/cloud/answer/15544987) | Um registro de aplicativo no [Microsoft Entra](https://learn.microsoft.com/pt-br/entra/identity-platform/quickstart-register-app) |
| O que isso exige | Só a conta do Google. No modo pessoal, apenas a conta que criou o aplicativo consegue conectar | Uma conta do Azure com assinatura ativa. Só o Outlook.com não basta |
| Custo | Gratuito: a API do Google Agenda [não gera cobrança](https://developers.google.com/workspace/calendar/api/guides/quota) no nível padrão | O Farol não usa nenhum serviço pago do Azure |
| O que a permissão alcança | [Só os calendários criados pelo aplicativo](https://developers.google.com/workspace/calendar/api/auth) | [Todos os calendários da conta](https://learn.microsoft.com/en-us/graph/permissions-reference), porque a Microsoft não oferece uma menor. O Farol só lê e muda o que ele criou |
| Lembretes por compromisso | Até cinco | Um: o mais perto do evento |
| O que a pessoa renova | Nada | O segredo do aplicativo, que vale até 24 meses |

- **O que vai:** título, datas, lugar, endereços oficiais, organização, preço, resumo e a situação da pessoa no evento, além do prazo de inscrição. Entrevistas e tarefas das candidaturas só vão com a opção marcada. As observações pessoais nunca vão.
- **O que a pessoa muda por lá:** o Farol não coloca de volta um compromisso que ela apagou. Se ela apagar o calendário inteiro, ele para, avisa e só cria outro se ela pedir.
- **Quando grava:** logo depois de uma mudança feita no Farol, e na rodada do agendador quando a mudança vem da fonte do evento. Com a API fora do ar, ele tenta de novo depois de 30 minutos, com esperas cada vez maiores, e avisa a pessoa depois de cinco falhas seguidas.
- **Quando a autorização vence:** o Farol avisa e pede para conectar de novo. O calendário e o que já foi gravado continuam os mesmos.
- **Desconectar:** o que foi gravado fica na conta, a não ser que a pessoa marque a opção de apagar o calendário. O Farol devolve a autorização ao Google. Na Microsoft, a pessoa a retira na página da conta dela.
- **Fusos horários:** os compromissos com hora vão em UTC, e cada aplicativo os mostra no fuso da pessoa. Os de dia inteiro vão no fuso do perfil. A [lista da Microsoft](https://learn.microsoft.com/en-us/graph/api/resources/datetimetimezone?view=graph-rest-1.0) não traz todos os do Brasil: quando ela recusa um, o Farol grava as mesmas datas em UTC.
- **O que foi testado:** os testes usam contas de mentira do Google e da Microsoft, que recusam o que a documentação diz que elas recusam. Nenhuma conta real foi conectada: a primeira conexão de cada serviço ainda precisa ser conferida.

## Avisos fora do Farol (Fase 7)

Em **Configurações › Avisos fora do Farol**, a pessoa liga os canais e escolhe os assuntos e os horários. Tudo começa desligado, e nenhum canal precisa de variável de ambiente.

| Canal | Como se liga | Custo e limites |
| --- | --- | --- |
| Celular e computador | Em cada aparelho, no botão **Ligar neste aparelho**. No iPhone e no iPad (iOS 16.4 ou mais novo), antes é preciso adicionar o Farol à Tela de Início | Gratuito, sem cadastro. Até 20 aparelhos por conta |
| E-mail | Com o Gmail já conectado em algum perfil para as candidaturas ([passos](#envio-pelo-gmail)) | Gratuito. Divide com as candidaturas os 100 destinatários por dia de uma conta Google pessoal |
| Telegram | A pessoa cria um bot no [BotFather](https://core.telegram.org/bots/features#botfather), cola o token e toca em Iniciar | Gratuito. O Farol manda uma mensagem de cada vez, bem abaixo do [limite do Telegram](https://core.telegram.org/bots/faq) |

- **Assuntos:** vagas novas, buscas em pausa, fonte fora do ar, relatório diário das buscas, candidatura esperando aprovação, entrevista, resposta de uma empresa, problema no envio, lembretes, candidatura enviada, vaga encerrada, evento chegando, mudança num evento salvo, eventos novos, segurança da conta, conexão com problema e limite de IA.
- **Perfis e operações:** um perfil pode ter escolhas próprias, e cada operação pode avisar só dentro do Farol.
- **Horários:** o e-mail junta tudo num resumo por dia, menos o que é urgente. O celular e o Telegram respeitam o horário de silêncio, menos em entrevistas, eventos do dia e segurança.
- **Web Push:** segue as normas [RFC 8030](https://datatracker.ietf.org/doc/html/rfc8030), [RFC 8291](https://datatracker.ietf.org/doc/html/rfc8291) e [RFC 8292](https://datatracker.ietf.org/doc/html/rfc8292) e as [regras da Apple](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers). O servidor aceita os serviços do Google (`fcm.googleapis.com`), da Apple (`*.push.apple.com`), da Mozilla (`*.push.services.mozilla.com`) e da Microsoft (`*.notify.windows.com`). Só o da Apple está escrito numa página que lemos; os outros três são os endereços que os navegadores usam hoje. Um navegador com outro serviço recebe um aviso na tela.
- **WhatsApp:** não está conectado. Para um programa mandar mensagens, a Meta exige [conta comercial](https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started), um [número que não esteja no WhatsApp](https://developers.facebook.com/documentation/business-messaging/whatsapp/business-phone-numbers/phone-numbers) e [modelos aprovados](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/overview) fora da janela de 24 horas, e [cobra por modelo entregue](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing).
- **O que foi testado:** a criptografia é conferida com o exemplo publicado na RFC 8291. A entrega usa serviços de mentira nos testes, e o aviso foi mostrado num Chromium de verdade. Aparelhos reais e o Telegram real dependem de alguém ligar os canais.

## Respostas das empresas por e-mail (Fase 7)

Em **Configurações › Integrações › Respostas das empresas**, cada perfil pode ligar o Gmail, o Outlook ou os dois. O Farol reconhece as mensagens que respondem às candidaturas e as mostra em **Candidaturas**, com a etapa sugerida. Nada muda até a pessoa confirmar. A decisão está no [ADR 0026](adr/0026-o-farol-nao-recebe-acesso-a-caixa-do-gmail.md).

| | Gmail | Outlook | Colar um e-mail |
| --- | --- | --- | --- |
| Quem lê a caixa | Um script na conta do Google da pessoa | O Farol, pela API da Microsoft | Ninguém |
| O que a permissão alcança | O script lê o Gmail, sem poder enviar nem mudar nada ([`gmail.readonly`](https://developers.google.com/workspace/gmail/api/auth/scopes)). O Farol não recebe acesso | A caixa inteira, só para leitura ([`Mail.Read`](https://learn.microsoft.com/en-us/graph/permissions-reference)): a Microsoft não oferece uma permissão menor que inclua o texto | Nenhuma permissão |
| O que chega ao Farol | Só as mensagens que combinam com as buscas que ele prepara: até 6.000 caracteres do texto, sem anexos | Remetente, assunto e data das mensagens novas; o texto, só das que parecem ter relação com uma candidatura | O que a pessoa colar |
| O que a pessoa instala | Um projeto no [Google Apps Script](https://script.google.com), com o script e o [manifesto](https://developers.google.com/apps-script/concepts/manifests) que a tela gera | Um registro de aplicativo no [Microsoft Entra](https://learn.microsoft.com/pt-br/entra/identity-platform/quickstart-register-app), que pede uma conta do Azure. É o mesmo da gravação na agenda | Nada |
| Quando lê | A cada 15 minutos, as mensagens dos últimos 14 dias | Na rodada do agendador ou no botão **Ler agora**. A primeira leitura cobre 14 dias | Na hora |
| Custo | Gratuito, dentro das [cotas do Apps Script](https://developers.google.com/apps-script/guides/services/quotas) | O Farol não usa nenhum serviço pago do Azure | Nenhum |

- **O que é reconhecido:** confirmação de recebimento, candidatura em análise, teste, pedido de informação, convite para entrevista, proposta e resposta negativa. As regras entendem português, inglês, espanhol, francês, alemão e italiano.
- **O que liga a mensagem à vaga:** o domínio da empresa, a conversa iniciada pela candidatura por e-mail, o link da vaga, o nome da vaga e o da empresa, e os sistemas de recrutamento conhecidos. A tela mostra os motivos. Quando duas candidaturas combinam, a pessoa escolhe.
- **Sistemas de recrutamento:** o Greenhouse publica os [endereços de onde envia](https://support.greenhouse.io/hc/en-us/articles/17675865619099), e o Ashby, [o dele](https://www.ashbyhq.com/resources/report-abuse). Os outros da lista vêm dos domínios que esses sistemas usam. Só o sistema não prova nada: também é preciso o nome da empresa ou da vaga.
- **Alertas:** mensagem no spam, remetente que o serviço de e-mail não confirmou e endereço comum, como o de uma conta pessoal, em nome de uma empresa.
- **Entrevista:** quando o texto traz a data e a hora, elas vêm preenchidas para a pessoa conferir. Ao confirmar, a entrevista entra na agenda da candidatura, com lembrete.
- **Limites por perfil:** 300 mensagens por dia em cada caixa. O script manda até 20 por vez.
- **Se parar:** o Farol avisa quando o script fica mais de dois dias sem contato e quando o Outlook precisa ser conectado de novo.
- **O que foi testado:** o script roda nos testes com um Gmail de mentira, e o Outlook, com uma conta de mentira que recusa o que a documentação diz que ele recusa. Nenhuma caixa real foi ligada: a primeira instalação de cada serviço ainda precisa ser conferida.
