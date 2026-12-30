# Farol

Plataforma pessoal, preparada para múltiplos usuários, para descobrir, analisar e acompanhar oportunidades profissionais e educacionais e eventos de desenvolvimento, com apoio de IA. Cobre vagas, estágios, trainee, jovem aprendiz, bolsas, projetos e voluntariado.

> **Estado atual: Fase 7 (Expansão) concluída, a última do [roteiro](docs/08-roteiro.md).**
>
> Funcionam:
> - contas com senha Argon2id, verificação em duas etapas e sessões no servidor;
> - perfis independentes com dados pessoais criptografados;
> - regras de elegibilidade para menores de idade e para cidadania europeia;
> - currículos editáveis com versões, exportação PDF/DOCX e importação de PDF/DOCX;
> - documentos criptografados;
> - operações de busca de vagas por palavra-chave, área, contrato ou nível, com o seu objetivo e os países que ficam de fora. Rodam sozinhas, na frequência que você escolher, e pelo botão Buscar agora, em fontes oficiais: Remotive, Arbeitnow, Himalayas, Remote OK, Jobicy, comunidades brasileiras no GitHub, IEL Carreiras (estágios no Brasil), a ONU, o serviço público de empregos da Suécia, Adzuna, Jooble e os quadros de empresas-alvo no Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Recruitee e Personio;
> - pesquisa avulsa de vagas, por uma frase ou por filtros, sem criar uma operação;
> - vagas sem duplicatas entre fontes, com a elegibilidade de cada perfil (idade, escolaridade, cidadania, autorização de trabalho, idiomas) e a base legal;
> - lista de vagas com filtros por tipo, área, lugar, elegibilidade, operação e fonte, e gráficos do que foi encontrado;
> - alertas de vagas que você já recebe por e-mail (LinkedIn, Gupy, Indeed...) e registro de vagas por link. Quando chega só um resumo, você cola o texto da vaga, e a elegibilidade, a análise e o currículo passam a usá-lo;
> - visão geral, histórico de atividades e notificações;
> - exportação e exclusão de dados (LGPD), com consentimento próprio para buscas automáticas, alertas e IA;
> - IA com as chaves de cada conta (Groq, Cloudflare, OpenRouter, Vercel, Anthropic e OpenAI) ou um modelo local, com ordem definida pela pessoa, alternativa automática, fila e limite mensal de gasto;
> - análise de compatibilidade explicável, com critérios ponderados e as evidências do perfil;
> - currículo personalizado por vaga como versão nova, com comparação lado a lado, carta de apresentação, banco de respostas e termos de busca alternativos, sempre conferidos contra o perfil;
> - candidaturas: uma extensão para Chrome e Edge preenche o formulário oficial e para antes do Enviar, e vagas que pedem currículo por e-mail saem pelo seu próprio Gmail;
> - aprovação antes de cada envio, modo automático com os seus critérios, limites por dia, semana, fonte e operação, e registro exato do que foi enviado;
> - acompanhamento em quadro, lista e números, com etapas, lembretes, entrevistas e histórico;
> - eventos: busca por frase em português ou por filtros, em fontes abertas (confs.tech, developers.events, Agenda Tech Brasil, Sebrae, OpenAgenda e Luma), mais os links, os grupos do Meetup e os calendários que você acrescentar;
> - calendário por mês, semana e dia, com lembretes, aviso de cancelamento e de mudança de data ou local, exportação `.ics`, gravação direta no Google Agenda e no Outlook de quem conectar a conta e assinatura por endereço privado em qualquer aplicativo;
> - inteligência de mercado: ranking de 53 países para cada perfil, com salário depois do imposto e do custo de vida, demanda, concorrência, idioma e direito de trabalho;
> - 14 profissões de tecnologia com salários, tendências, formação e tecnologias pedidas, condições para estrangeiros e relatórios em PDF e planilha. Todo número mostra a fonte, a data e a confiança;
> - respostas das empresas reconhecidas no seu Gmail ou Outlook, se você ligar, com a etapa e a entrevista sugeridas. Nada muda sem você confirmar;
> - avisos no celular, no computador, no e-mail e no Telegram, por assunto, perfil e operação, com horário de silêncio e resumo diário.
>
> **O Farol não passa por CAPTCHA, login nem testes,** e não automatiza sites que proíbem isso, como o LinkedIn. Nesses pontos, ele prepara tudo e você conclui.
>
> **As fontes abertas de eventos são fracas no Brasil.** O Sebrae publica em 15 dos 27 estados. Para Sympla, Even3, Eventbrite e outros, você cola o link do evento, e o Farol cuida das datas.
>
> **Os números de mercado comparam países, não prometem um salário.** O valor comparável entre países vem de uma pesquisa voluntária, e as estatísticas oficiais de cada país têm datas e medidas diferentes. O que falta aparece como falta.
>
> Nada é simulado na interface. Veja os relatórios da [Fase 1](docs/fase-1-relatorio.md), da [Fase 2](docs/fase-2-relatorio.md), da [Fase 3](docs/fase-3-relatorio.md), da [Fase 4](docs/fase-4-relatorio.md), da [Fase 5](docs/fase-5-relatorio.md), da [Fase 6](docs/fase-6-relatorio.md) e da [Fase 7](docs/fase-7-relatorio.md).
>
> **Começar a IA sem gastar:** crie uma chave gratuita no Groq, sem cartão, e cadastre em Configurações › Provedores de IA. Com a Cloudflare, também gratuita, um cobre a cota do outro.
>
> **Hospedagem gratuita:** o projeto está pronto para a Vercel com banco Neon, para uso pessoal, com as buscas automáticas incluídas. Veja o [passo a passo](docs/10-implantacao-gratuita.md).

## Stack

- Next.js 16 (App Router, Server Actions), React 19 e TypeScript
- PostgreSQL 14+ com Prisma 7
- Tailwind CSS 4
- @react-pdf/renderer (PDF), docx (DOCX), unpdf e mammoth (importação)
- SDK oficial da Anthropic e a API de Chat Completions (OpenAI, Groq, OpenRouter, Cloudflare, Vercel e servidores próprios) para a IA
- ical.js para ler calendários `.ics`
- Extensão de navegador em Manifest V3, sem etapa de build (pasta `extension/`)
- Vitest

## Rodando localmente

Requisitos: Node.js 22 e um PostgreSQL 14+ (local, Docker, Neon, Supabase...).

```bash
npm install
cp .env.example .env
npm run keys:generate
```

Cole a `MASTER_KEY` e o `CRON_SECRET` gerados no `.env`, ajuste `DATABASE_URL` e aplique as migrações:

```bash
npm run db:deploy
npm run dev
```

Abra http://localhost:3000. O primeiro cadastro vira a conta administradora. As outras contas são criadas com `npm run user:create`, a menos que haja um código de convite (`INVITE_CODE`) ou `ALLOW_REGISTRATION=true`. Em produção, a primeira conta também exige o código de convite ou o `user:create`.

## Scripts

| Comando | O que faz |
| --- | --- |
| `npm run dev` | Servidor de desenvolvimento |
| `npm run build` / `npm start` | Build e servidor de produção |
| `npm run vercel-build` | Build usado pela Vercel: confere as variáveis, aplica as migrações em produção e executa o build |
| `npm run typecheck` | Verificação de tipos |
| `npm run lint` | ESLint |
| `npm test` | Testes unitários |
| `npm run test:integration` | Testes de integração (exigem um banco com "test" no nome; ver `TEST_DATABASE_URL`) |
| `npm run test:all` | Os testes unitários e os de integração |
| `npm run test:extension` | O leitor de formulários e o desenho do painel da extensão, num Chromium de verdade, sobre formulários de exemplo (exige o Playwright; ver [docs/09-operacao.md](docs/09-operacao.md#testes-e-verificações)) |
| `npm run test:e2e` | Testes de tela: um navegador de verdade usando o Farol compilado, no tamanho de computador e no de celular, com banco e serviços de mentira (exige o Playwright; ver [docs/09-operacao.md](docs/09-operacao.md#testes-de-tela)) |
| `npm run db:migrate` | Cria e aplica migrações em desenvolvimento |
| `npm run db:deploy` | Aplica migrações em produção |
| `npm run keys:generate` | Gera uma chave mestra (`MASTER_KEY`) e um segredo para o agendador (`CRON_SECRET`) |
| `npm run keys:rotate` | Recriptografa os dados depois de trocar a chave mestra (`-- --dry-run` só verifica) |
| `npm run user:create` | Cria uma conta: `-- --email <e-mail> --name "<nome>" [--admin]` |
| `npm run user:reset` | Redefine o acesso: `-- --email <e-mail> [--password] [--disable-2fa]` |
| `npm run search:tick` | Roda uma rodada de buscas no servidor ligado, como a Vercel faz a cada 30 minutos (`-- --url <endereço>` para outro servidor) |
| `npm run market:snapshots` | Refaz os resumos das cinco fontes de mercado grandes demais para ler no servidor (`-- ashe jobbank` só as citadas) |

A verificação de saúde fica em `GET /api/health`. As buscas automáticas rodam por `POST /api/v1/tarefas/busca`, com `Authorization: Bearer <CRON_SECRET>`.

## Segurança e privacidade

- Senhas com Argon2id, verificação em duas etapas com códigos de recuperação e limite de tentativas.
- Sessões guardadas no servidor (cookie `HttpOnly`), com encerramento remoto.
- Campos sensíveis e arquivos criptografados com AES-256-GCM, com chaves derivadas da `MASTER_KEY` e rotação sem perda de dados. Nunca versione o `.env`.
- Separação estrita por conta e por perfil, e trilha de auditoria.
- Aceite da política de privacidade no primeiro acesso, autorização do responsável para perfis de menores, exportação e exclusão completa de dados. A política fica em `/privacidade`.
- Buscas automáticas (de vagas e de eventos, cada uma com a sua autorização) e alertas por e-mail só com consentimento próprio, por perfil, revogável a qualquer momento. As fontes recebem só os critérios da busca, nunca dados do perfil.
- Chaves de API das fontes criptografadas, token dos alertas guardado só como resumo SHA-256 e leitura de links com proteção contra SSRF.
- Eventos salvos, observações e agendas ficam só no perfil. O endereço de assinatura do calendário é guardado como resumo SHA-256 e pode ser trocado ou desligado na hora. A gravação no Google Agenda e no Outlook usa OAuth, só com autorização própria, e os tokens ficam criptografados. A busca na web, opcional, recebe só o texto da busca, mostrado antes na tela.
- As fontes de mercado não recebem nada sobre a pessoa. A nota dos países é calculada no servidor do Farol com os idiomas, as nacionalidades, as autorizações de trabalho, a residência e a idade do perfil. Se a pessoa pedir a leitura de um relatório por IA, ela recebe só os quadros públicos.
- Extensão do navegador, envio pelo Gmail e modo automático só com consentimento próprio de cada um, por perfil. O Farol nunca vê senhas de sites de vagas. Respostas sobre dados sensíveis não são preenchidas nem guardadas.
- Respostas das empresas por e-mail só com consentimento próprio, por perfil. No Gmail, quem lê é um script da própria pessoa, só com permissão de leitura, e o Farol não recebe acesso. No Outlook, a permissão alcança a caixa inteira, e o Farol abre só o que parece ter relação com uma candidatura. O que não é reconhecido não é guardado, e nada vai para a IA.
- IA só com consentimento próprio por perfil. Ela recebe só dados profissionais: nunca nome, contato, endereço, documentos, data de nascimento ou nacionalidades. Chaves de IA criptografadas e nunca devolvidas ao navegador. Perguntas sensíveis de formulários nunca vão para a IA.

Detalhes em [docs/04-seguranca-e-lgpd.md](docs/04-seguranca-e-lgpd.md).

## Documentação

A pasta [docs/](docs/README.md) reúne:

- análise e arquitetura;
- banco de dados;
- segurança e LGPD;
- regras de elegibilidade;
- fontes de dados reais e integrações;
- custos de operação;
- roteiro;
- operação (backups, rotação de chaves, implantação);
- implantação gratuita na Vercel com Neon;
- decisões de arquitetura (ADRs).

## Roteiro

1. Fundação: contas, perfis, currículos, documentos *(concluída)*
2. Operações e pesquisa: conectores oficiais de vagas, normalização, deduplicação, agendador, alertas por e-mail *(concluída)*
3. IA: compatibilidade, currículos personalizados, cartas, vários provedores *(concluída)*
4. Candidaturas: modo assistido com extensão do navegador, envio pelo Gmail, modo automático com aprovação, limites e acompanhamento *(concluída)*
5. Eventos: busca em fontes abertas, agendas, registro por link, calendário, lembretes e assinatura em outros aplicativos *(concluída)*
6. Inteligência de mercado: ranking de países por perfil, profissões, salários, tendências e relatórios *(concluída)*
7. Expansão: mais fontes de vagas, pesquisa avulsa, avisos no celular, no e-mail e no Telegram, gravação direta no Google Agenda e no Outlook, respostas das empresas por e-mail, mais provedores de IA e desempenho *(concluída)*

Critérios de aceite de cada fase em [docs/08-roteiro.md](docs/08-roteiro.md).
