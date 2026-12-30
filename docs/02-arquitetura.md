# 02 — Arquitetura

## Visão geral

O Farol é um **monólito modular**: uma única aplicação Next.js contém a interface, as Server Actions e as rotas de API. Ela usa um banco PostgreSQL e um armazenamento de arquivos criptografados. Os domínios ficam separados em módulos com fronteiras claras. Assim, um módulo pode virar um serviço próprio no futuro, se o volume justificar, sem reescrever o resto (ver [ADR 0001](adr/0001-monolito-modular.md)).

```mermaid
flowchart LR
  N["Navegador"] -->|HTTPS| P["proxy.ts<br/>CSP com nonce · exige sessão"]
  P --> PG["Páginas<br/>(Server Components)"]
  P --> SA["Server Actions"]
  N --> API["/api/v1/* · /api/health"]
  AG["Agendador<br/>Vercel Schedules, a cada 30 min"] -->|"Bearer CRON_SECRET"| API
  GS["Apps Script na conta Google<br/>da própria pessoa"] -->|"token do perfil"| API
  EX["Extensão do Farol<br/>no navegador da pessoa"] -->|"código de conexão do perfil"| API
  CA["Google Agenda, Outlook<br/>e outros calendários"] -->|"endereço privado .ics"| API
  PG --> DAL["Acesso a dados<br/>requireUser · assertProfileOwner"]
  SA --> DAL
  API --> DAL
  DAL --> SV["Serviços dos módulos<br/>validação · regras · transações"]
  SV --> DB[("PostgreSQL<br/>via Prisma")]
  SV --> ST[("Armazenamento<br/>arquivos AES-256-GCM")]
  SV --> AU["Auditoria e notificações"]
  SV --> FT["Fontes de vagas e de eventos<br/>APIs, listas e agendas públicas"]
  SV --> ME["Estatísticas públicas<br/>de mercado"]
  SV --> IA["Provedores de IA<br/>com a chave de cada conta"]
  SV -->|"pedido assinado"| GM["Apps Script de envio<br/>no Gmail da pessoa"]
  SV -->|"OAuth, com o aplicativo<br/>de login da pessoa"| GA["Calendário do Farol<br/>no Google Agenda e no Outlook"]
  AU -->|"só o que a pessoa ligou"| AV["Celular e computador (Web Push),<br/>e-mail e Telegram"]
```

## Camadas

1. **`src/proxy.ts`** gera o nonce e a política de segurança de conteúdo (CSP) de cada requisição e manda para `/entrar` quem acessa uma página privada sem cookie de sessão. As rotas `/api` ficam fora dele e se autenticam sozinhas.
2. **Páginas, Server Actions e rotas de API** recebem a entrada, validam com Zod e chamam os serviços. Não acessam o banco diretamente.
3. **Acesso a dados** (`src/modules/auth/dal.ts` e `src/modules/profiles/access.ts`): `requireUser()` valida a sessão no banco a cada requisição, e `assertProfileOwner()` garante que o perfil pertence à conta. Um recurso de outra conta responde como inexistente (404), sem revelar que existe.
4. **Serviços** (`src/modules/*/service.ts`) concentram as regras de negócio, as transações, a criptografia de campos, a auditoria e as notificações.
5. **Prisma** (`src/lib/db.ts`) faz o acesso ao PostgreSQL com o adaptador `pg`.
6. **Armazenamento** (`src/modules/documents/storage.ts`) é uma interface com `put`, `get`, `delete` e a recifragem usada na rotação de chaves. Cada arquivo é criptografado antes de ser gravado. Há dois drivers, escolhidos por `STORAGE_DRIVER`:
   - `local`, o padrão em servidor próprio: disco, com gravação atômica (arquivo temporário seguido de renomeação);
   - `database`, o padrão na Vercel, que não tem disco permanente: tabela `StoredFile` no PostgreSQL, gravada com um único `upsert` ([ADR 0008](adr/0008-arquivos-no-banco-na-hospedagem-gratuita.md)).

   Um driver compatível com S3 (Cloudflare R2, MinIO) pode entrar depois sem mudar os módulos.

## Estrutura de pastas

| Pasta | Conteúdo |
| --- | --- |
| `src/app/(app)` | Páginas privadas: visão geral, perfis, currículos (com a comparação da versão personalizada), cartas, banco de respostas, documentos, operações, oportunidades, candidaturas, eventos (busca, categorias, evento, cadastro, agendas e calendário), inteligência de mercado (demanda, países, profissões, relatórios e fontes) e configurações (com provedores e consumo de IA, limites de envio, extensão e Gmail) |
| `src/app/(auth)` | Entrada, cadastro, verificação em duas etapas e consentimento |
| `src/app/(public)` | Política de privacidade |
| `src/app/api` | Exportação de currículo, download de documento, exportação da conta, verificação de saúde, rodada do agendador (`/api/v1/tarefas/busca`), recebimento de alertas por e-mail (`/api/v1/alertas/email`), respostas das empresas vindas do script do Gmail (`/api/v1/respostas` e `/api/v1/respostas/busca`), extensão do navegador (`/api/v1/extensao/<ação>` e o pacote em `/api/v1/extensao/pacote`), arquivos das candidaturas, calendário assinado (`/api/v1/calendario/<código>.ics`), volta do login no Google e na Microsoft (`/api/v1/integracoes/<provedor>/retorno`), exportação de eventos (`/api/v1/eventos/exportar`) e relatórios de mercado em PDF e planilha (`/api/v1/market-reports/<id>/export`) |
| `src/modules` | Domínio: `auth`, `account`, `audit`, `profiles`, `resumes`, `documents`, `eligibility`, `notifications`, `platform` (rotação de chaves e segredos da instalação), `sources`, `search`, `operations`, `opportunities`, `alerts`, `ai`, `applications`, `replies`, `events`, `calendars`, `oauth` e `market` |
| `src/components` | Componentes de interface reutilizáveis |
| `src/lib` | Criptografia, banco, ambiente, logs, países, regiões, idiomas, datas, fusos, dados estruturados de páginas (`jsonld.ts`), regras do `robots.txt` (`robots.ts`) e leitura segura de páginas externas (`safe-fetch.ts`) |
| `prisma` | Esquema e migrações |
| `extension` | Extensão para Chrome e Edge (Manifest V3, JavaScript sem etapa de build). O Farol monta o pacote na hora, com o endereço dele |
| `scripts` | Linha de comando: criar conta, redefinir acesso, gerar e rotacionar chaves, chamar o agendador (`search:tick`) e refazer os resumos das fontes de mercado (`market:snapshots`) |
| `tests` | Testes unitários e de integração, com respostas das fontes gravadas em `tests/fixtures/sources` (vagas), `tests/fixtures/events` (eventos) e `tests/fixtures/market` (mercado) e um perfil fictício para a IA em `tests/unit/fixtures`. Em `tests/extension`, formulários de exemplo para testar a extensão num navegador de verdade |

## Os 14 módulos pedidos

| Módulo | Onde fica | Situação |
| --- | --- | --- |
| 1. Gestão de usuários e perfis | `modules/auth`, `modules/profiles`, `modules/account` | Implementado |
| 2. Currículos e documentos | `modules/resumes`, `modules/documents` | Implementado |
| 3. Operações | `modules/operations` | Implementado (Fase 2) |
| 4. Conectores de oportunidades | `modules/sources` (conectores), `modules/alerts` e `modules/opportunities/link.ts` (canais privados) | Implementado (fases 2 e 7) |
| 5. Conectores de eventos | `modules/events/connectors`, com o catálogo em `modules/events/registry.ts` | Implementado (Fase 5) |
| 6. Motor de pesquisa | `modules/search` e `modules/job-search` (pesquisa avulsa) | Implementado (fases 2 e 7) |
| 7. Análise de compatibilidade | Elegibilidade de cada vaga em `modules/eligibility/posting.ts`; nota explicável, lacunas e evidências em `modules/ai/analysis` | Implementado (fases 2 e 3) |
| 8. Personalização de documentos | `modules/ai/tasks` (currículo por vaga, carta, respostas), `modules/ai/verifier.ts` e `modules/resumes/compare.ts` | Implementado (Fase 3) |
| 9. Candidaturas | `modules/applications`, `extension` e `modules/replies` (respostas das empresas por e-mail) | Implementado (fases 4 e 7) |
| 10. Inteligência de mercado | `modules/market`, com o catálogo de fontes em `modules/market/datasets.ts` | Implementado (Fase 6) |
| 11. Provedores de IA | `modules/ai` (adaptadores, rotas, fila, limite de gasto e consentimento) | Implementado (fases 3 e 7) |
| 12. Notificações | `modules/notifications` | Implementado: central interna (Fase 1) e avisos no celular, no e-mail e no Telegram (Fase 7) |
| 13. Calendário | `modules/events` (`calendar.ts`, `reminders.ts`, `subscription.ts` e `ical/`) e `modules/calendars` (gravação no Google Agenda e no Outlook) | Implementado (fases 5 e 7) |
| 14. Administração e auditoria | `modules/audit`, `modules/platform`, `scripts/` | Implementado |

## Fontes de vagas

Cada fonte tem um conector em `src/modules/sources/connectors`. O conector só lê a API oficial, a lista pública (RSS ou quadro de vagas) ou, no IEL, as páginas que o site libera aos robôs, e devolve as vagas como `RawPosting`. A classificação é comum a todas as fontes (`normalize.ts`, `classify.ts`, `location.ts` e `salary.ts`). O catálogo `src/modules/sources/registry.ts` descreve cada fonte: tipo, intervalo, cota, cobertura, termos de uso e atribuição. A tela Configurações › Integrações mostra esse mesmo catálogo.

| Tipo | Fontes | Como é lida |
| --- | --- | --- |
| Feed global | Remotive, IEL Carreiras e ONU (a cada 6 horas), Arbeitnow (a cada hora), Remote OK e comunidades no GitHub (a cada 3 horas) | Uma leitura serve a todas as operações de todas as contas |
| Quadro de empresa | Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Recruitee e Personio, uma empresa por quadro (por exemplo, `greenhouse:stripe`) | Como um feed, de 1 em 1 a 3 em 3 horas conforme o sistema, enquanto alguma operação acompanhar a empresa |
| Consulta | Himalayas, Jobicy, JobTech (Suécia), Adzuna e Jooble | Por operação, com as palavras-chave e os países dela. Cada fonte é consultada no máximo a cada 1 hora (Himalayas), 2 horas (Adzuna) ou 3 horas (as outras), dentro de uma cota diária |
| Canal privado | Alertas por e-mail e links registrados | A vaga pertence a um perfil e nunca aparece para outro |

- **Normalização:** título, empresa, local, países, alcance do trabalho remoto, modalidade, tipo de contrato, nível, área, escolaridade pedida, idioma do anúncio, idiomas exigidos, restrições (cidadania exigida, habilitação, autorização de trabalho), salário, patrocínio de visto e datas de publicação e expiração. A descrição em HTML vira texto puro.
- **Deduplicação:** cada vaga é única por fonte e identificador (`[source, externalId]`). Quando a mesma vaga aparece em outra fonte, a cópia ganha um `canonicalId` que aponta para a primeira. A ligação usa a `dedupKey`, feita de empresa, título e local normalizados. A vaga aparece uma vez, com todas as origens. Vagas sem empresa nunca são unidas, e uma vaga pública nunca é ligada a uma vaga de canal privado.
- **Uma fonte nova não mexe no resto:** ela entra no catálogo (`registry.ts`), ganha um conector e uma linha na tabela do tipo dela: `READERS` (`search/feeds.ts`) para listas, `PLANNERS` (`search/query-sources.ts`) para consultas e `SYSTEMS` (`sources/boards.ts`) para quadros. As telas, o agendador e as operações leem essas tabelas.
- **Cobertura declarada:** cada leitura diz que parte da lista trouxe, e só nela uma vaga ausente é encerrada. O que a fonte nunca mostra por inteiro fica em `SourceFeed.note` e aparece na tela ([ADR 0023](adr/0023-cada-leitura-declara-o-que-cobriu.md)).
- **Resultado por fonte:** cada execução grava a situação de cada fonte, com os nomes que aparecem na tela: consultada, consultada em parte, em dia (consultada há pouco, dentro do intervalo da fonte), sem chave, limite atingido, tempo esgotado, erro ou não consultada (a operação não precisa dela, por exemplo sem palavras-chave). Consulta em parte, sem chave, limite atingido, tempo esgotado e erro contam como falha: se uma fonte falhou e outra funcionou, a execução fica como **parcial**; se nenhuma funcionou, fica como **falhou**. A interface nunca apresenta uma busca parcial como completa.
- **Boas práticas:** identificação genérica nas requisições (`User-Agent: Farol/0.2 (busca de vagas)`, sem dados da pessoa), cotas diárias em `SourceUsage`, intervalo mínimo por fonte, espera crescente depois de erros, link para a vaga original e atribuição em cada vaga ([ADR 0006](adr/0006-conectores-somente-fontes-oficiais.md)).

## Vagas e perfis

- **`Opportunity`** guarda a vaga pública uma única vez, para todas as contas. As vagas de canais privados levam `ownerProfileId` e só existem para aquele perfil ([ADR 0011](adr/0011-vagas-globais-e-resultados-por-perfil.md)).
- **`OpportunityMatch`** liga uma vaga a um perfil. Guarda a situação (nova, salva, descartada), as operações e os canais que a encontraram e o resultado da elegibilidade.
- **Elegibilidade por vaga** (`src/modules/eligibility/posting.ts`): compara a vaga com a idade, a residência, as cidadanias, as autorizações de trabalho, os idiomas e a formação do perfil, com as regras de [05 — Elegibilidade](05-elegibilidade.md). O resultado aparece como **Sem impedimento**, **Com condições**, **Impedimento** ou **A confirmar** (quando o anúncio ou o perfil não trazem informação suficiente), sempre com os motivos e a base legal.
- **Recalcular quando algo muda:** cada resultado guarda uma chave (`evaluationKey`) feita do perfil, dos campos da vaga que pesam na elegibilidade e da versão das regras. Se qualquer um deles mudar, a elegibilidade é recalculada na próxima leitura, só para as vagas que ela usa e num comando só (`src/modules/opportunities/evaluations.ts`).
- **Lista, páginas e gráficos** (`src/modules/opportunities/filters.ts` e `breakdown.ts`): os filtros da lista ficam no endereço da página, com nomes em português: tipo, área, lugar, elegibilidade, operação, fonte e texto. **Empregos**, **Estágios**, **Programas de formação** e **Internacionais** são a mesma lista com um filtro fixo. Cada opção mostra quantas vagas tem. A contagem é feita no banco e também alimenta os gráficos por tipo, lugar e área em Candidaturas › **Números**. Uma vaga remota conta só como remota, e a que está em mais de um país conta em cada um.

## Busca e agendador

```mermaid
flowchart TD
  T["Rodada do agendador<br/>POST /api/v1/tarefas/busca"] --> F["1. Lê os feeds de vagas vencidos<br/>(reserva com SKIP LOCKED)"]
  F --> EV["2. Eventos: listas e agendas vencidas,<br/>conferência dos salvos e lembretes"]
  EV --> O["3. Executa as operações automáticas vencidas,<br/>de vagas e de eventos (uma por vez, com reserva)"]
  O --> C1["4. Candidaturas: prazos, lembretes,<br/>vagas encerradas e modo automático"]
  C1 --> IA["5. Tarefas de IA: análises automáticas,<br/>documentos e novas tentativas"]
  IA --> C2["6. Candidaturas prontas para aprovar<br/>e e-mails aprovados"]
  C2 --> CA["7. Agendas conectadas:<br/>Google Agenda e Outlook"]
  CA --> RE["8. Respostas das empresas:<br/>Outlook de quem ligou a leitura"]
  RE --> AV["9. Avisos fora do Farol"]
  AV --> ME["10. Estatísticas de mercado vencidas,<br/>com o tempo que sobrar"]
  ME --> M["11. Manutenção, no máximo uma vez por hora"]
  B["Botão Buscar agora"] --> R["Execução de uma operação"]
  O --> R
  R --> FE["Avalia as vagas novas ou alteradas<br/>dos feeds que a operação usa"]
  R --> Q["Consulta as fontes por palavra-chave<br/>dentro das cotas"]
  FE --> MA["Filtros da operação + elegibilidade"]
  Q --> MA
  MA --> G["Grava OpportunityMatch<br/>e avisa das vagas novas"]
```

- **Rodada** (`src/modules/search/scheduler.ts`): a Vercel chama `/api/v1/tarefas/busca` a cada 30 minutos, com `Authorization: Bearer <CRON_SECRET>` ([ADR 0009](adr/0009-agendador-gratuito-a-cada-30-minutos.md)). A rodada lê os feeds vencidos, cuida dos eventos (até um minuto e meio), executa as operações automáticas vencidas, prepara candidaturas, processa as tarefas de IA, envia os e-mails aprovados, grava nas agendas conectadas, lê as respostas das empresas no Outlook, manda os avisos para fora do Farol, lê as estatísticas de mercado vencidas (até 75 segundos) e, de hora em hora, faz a manutenção. Ela tem um orçamento de tempo de 4 minutos e deixa para a rodada seguinte o que não couber.
- **Reservas no banco:** feeds e operações são reservados com `UPDATE ... WHERE id IN (SELECT ... FOR UPDATE SKIP LOCKED)` e um prazo (`leaseUntil`). Duas rodadas ao mesmo tempo não repetem trabalho. Se uma execução cai no meio, o prazo vence e outra rodada retoma. Não há Redis nem fila externa ([ADR 0005](adr/0005-sem-redis-na-fase-1.md)).
- **Execução de uma operação de vagas** (`src/modules/search/runner.ts`; as de eventos estão em [Eventos e calendário](#eventos-e-calendário)):
  - avalia só o que mudou nos feeds desde a última avaliação, com 10 minutos de margem para cobrir gravações simultâneas. Se os critérios da operação mudaram, ou uma vez por dia, reavalia a fonte inteira ([ADR 0028](adr/0028-ler-so-o-que-mudou-e-so-o-que-aparece.md));
  - se outra execução está lendo um feed pela primeira vez, espera até 25 segundos por ela;
  - consulta as fontes de busca em rodízio de palavras-chave e países, com no máximo 3 ou 4 consultas por fonte em cada execução;
  - aplica os filtros da operação no banco (`filter.ts`), confere cada vaga na memória com as mesmas regras (`matching.ts`), calcula a elegibilidade, grava os resultados e cria uma notificação com o número de vagas novas;
  - sem palavras-chave, traz das listas gerais só as vagas que dizem ser da área, do contrato ou do nível marcados ([ADR 0029](adr/0029-a-vaga-guarda-a-area-e-as-palavras.md)).
- **Intervalos:** a pessoa escolhe a frequência de cada operação automática: a cada 30 minutos, 2, 6 ou 12 horas ou uma vez por dia nas de vagas; a cada 6, 12 ou 24 horas ou uma vez por semana nas de eventos. O botão **Buscar agora** roda na hora, com intervalo mínimo de 1 minuto. Ele só repete uma fonte de consulta depois de 15 minutos, para não gastar a cota.
- **Manutenção:** marca como falhas as execuções interrompidas, apaga vagas encerradas há 30 dias que ninguém salvou, apaga vagas que nenhum perfil viu e que sumiram das fontes há 14 dias, mantém as 30 execuções mais recentes de cada operação e apaga contadores de cota antigos e quadros de empresa que ninguém acompanha.
- **Sinal de vida:** a linha `_agendador` em `SourceFeed` registra o início e o fim de cada rodada. A tela de Integrações mostra a última rodada e se há operações atrasadas.
- **Fora da Vercel:** o mesmo endereço pode ser chamado por `npm run search:tick`, pelo GitHub Actions ou pelo cron-job.org (ver [10 — Implantação gratuita](10-implantacao-gratuita.md#outros-agendadores)).

## Canais privados

- **Alertas por e-mail** (`src/modules/alerts`): um Google Apps Script instalado na conta Google da própria pessoa procura, a cada 15 minutos, os alertas de vagas que ela já recebe (LinkedIn, Indeed, Glassdoor, Gupy, Catho, InfoJobs, Vagas.com). O script envia o conteúdo de cada alerta para `/api/v1/alertas/email` com o token do perfil. O Farol extrai os links e títulos das vagas e descarta o e-mail ([ADR 0010](adr/0010-alertas-por-email-com-apps-script.md)).
- **Registro por link** (`src/modules/opportunities/link.ts`): a pessoa cola o link de uma vaga. O Farol reconhece o endereço canônico (LinkedIn, Gupy e outros) e lê a página pública uma vez, com proteção contra SSRF (`src/lib/safe-fetch.ts`). Páginas do LinkedIn, Indeed, Glassdoor, Facebook, Instagram e X não são abertas, porque esses sites proíbem a leitura automatizada ou exigem login. Nesses casos, a pessoa informa o título.
- **Mesma vaga, um registro:** uma vaga que chega por alerta e depois por link (ou o contrário) é reconhecida pela URL canônica e aparece uma vez, com os dois canais.

## Inteligência artificial

A IA fica em `src/modules/ai` e só roda com a chave de API da própria conta ou num servidor dela ([ADR 0007](adr/0007-ia-multiprovedor-com-chaves-do-usuario.md) e [0027](adr/0027-provedores-novos-e-modelo-local.md)). Ela lê e escreve rascunhos. O código decide a nota e confere cada frase contra o perfil ([ADR 0012](adr/0012-ia-le-e-o-codigo-decide.md)).

```mermaid
flowchart TD
  T["Pedido na tela<br/>analisar · personalizar · carta · resposta · termos"] --> A{"Consentimento de IA do perfil<br/>e, se menor, autorização do responsável"}
  AG["Rodada do agendador<br/>análises automáticas e novas tentativas"] --> A
  A -->|"sem"| N["Pedido recusado, com o motivo"]
  A -->|"com"| Q["AiTask na fila"]
  Q -->|"logo depois da resposta (after)<br/>ou na rodada seguinte"| H["Tarefa monta o resumo profissional<br/>sem nome, contato nem documentos"]
  H --> G["Gateway: rota da tarefa<br/>e reserva no limite do mês"]
  G --> P["Provedores em uso, na ordem da pessoa<br/>pausados e sem cota ficam de fora"]
  P -->|"ninguém pôde atender agora"| Q
  P --> V["Resposta validada no esquema"]
  V --> C["Código: evidências, nota ponderada<br/>e verificador de fidelidade"]
  C --> R[("MatchAnalysis · Resume · CoverLetter<br/>AnswerBankEntry · AiCall")]
```

- **Adaptadores** (`src/modules/ai/adapters`): uma interface única, `ProviderAdapter`.
  - **Anthropic**, pelo SDK oficial: resposta estruturada em `output_config.format` e esforço por tarefa em `output_config.effort`. No Opus e no Sonnet 5.5 e 5.6, a alternativa automática do servidor para recusas fica ligada (`fallbacks: "default"`), e o custo soma cada tentativa cobrada.
  - **Chat Completions** (`chat.ts`), para os outros seis. A base cuida de prazo, erros e leitura da resposta, e cada serviço declara o que tem de diferente:
    - **OpenAI, Groq e OpenRouter:** resposta estruturada em modo estrito (`response_format: json_schema`). No OpenRouter, o pedido exige provedores que não guardam nem treinam com os dados (`data_collection: "deny"`).
    - **Cloudflare:** o corpo muda com a família do modelo, e o esquema também vai escrito no pedido. O erro de cota deixa o provedor de fora até a meia-noite em UTC.
    - **Vercel:** todo pedido exige provedores que não treinam com os dados (`disallowPromptTraining`). O custo sai do preço do mais caro entre eles, porque a resposta não o informa.
    - **Servidor da pessoa:** a conferência faz um pedido curto e descobre se o servidor aceita um esquema, só JSON ou nenhum dos dois. No Ollama e no LM Studio, também lê com quanto contexto o modelo foi carregado. O endereço passa por `serverFetch` (`src/lib/safe-fetch.ts`), que só alcança a rede interna se ele estiver em `AI_LOCAL_HOSTS`.
  - Os endereços podem ser trocados por `AI_*_BASE_URL` (ver [09 — Operação](09-operacao.md)). Os testes usam um adaptador ou servidor simulado, nunca as APIs reais.
- **Catálogo** (`catalog.ts`): provedores, modelos, preços por milhão de tokens, política de dados de cada um, quanto uma tarefa típica consome e a estimativa de custo mostrada na tela.
- **Rotas** (`settings.ts`): cada tipo de tarefa (análise, documentos, termos, respostas) pode ter até 3 opções de provedor e modelo, escolhidas pela pessoa. Sem escolha, valem todos os provedores em uso, na ordem que ela definiu na tela. Ficam de fora os pausados e os que recusaram a chave.
- **Gateway** (`gateway.ts`), a porta única para os provedores. Para cada opção da rota, ele:
  1. reserva o pior caso da chamada no limite do mês;
  2. chama o provedor e valida a resposta no esquema Zod, com uma nova tentativa se ela vier fora do formato;
  3. registra provedor, modelo, tokens, custo e tempo em `AiCall`.

  Se a opção falhar, ele passa para a próxima. Quando o provedor avisa que a cota acabou, ele fica de fora até ela voltar (`cooldownUntil`): a conta inteira ou só aquele modelo, conforme o aviso. Se nenhuma opção der certo e alguma falha for passageira (cota, instabilidade, tempo esgotado), a tarefa volta para a fila pela menor das esperas. Se todas as falhas forem definitivas (chave inválida, falta de créditos, recusa, limite do mês), a tarefa termina com a explicação.
- **O que cabe em cada modelo:** no plano gratuito do Groq, o limite é de 8 mil tokens por minuto, contando entrada e saída. Num servidor próprio, é o contexto com que o modelo foi carregado. O gateway estima o tamanho do pedido. Se não couber, pula para a próxima opção da rota; se couber, limita a saída ao que sobra. No Groq e na Cloudflare gratuitos, ele também pede raciocínio curto, porque cada token conta na cota.
- **Fila** (`queue.ts`, tabela `AiTask`): o pedido grava a tarefa e ela roda logo depois da resposta (`after()`). A tela acompanha até o fim.
  - A reserva de tempo (`leaseUntil`) impede que duas execuções peguem a mesma tarefa.
  - Novas tentativas seguem a espera pedida pelo provedor ou uma que cresce a cada vez, a partir de 30 segundos. Quando ninguém chegou a trabalhar no pedido (sem cota, servidor desligado), a tarefa espera até 2 dias sem gastar tentativas. Nas falhas em que o provedor trabalhou, e pode ter cobrado, são até 5.
  - Um provedor novo, reativado ou com a chave trocada retoma na hora as tarefas que esperavam.
  - Cada execução dura até 280 segundos na Vercel, por causa do limite da função, e até 15 minutos em servidor próprio, para um modelo local lento terminar.
  - Pedidos repetidos (mesma vaga, mesma pergunta) reaproveitam a tarefa que já está na fila. Há no máximo 60 pedidos manuais por hora por conta.
  - A análise automática das vagas novas é opcional e vem desligada. Ela pega vagas dos últimos 7 dias sem impedimento de elegibilidade, até um limite diário de 1 a 50 (padrão 10).
- **Limite de gasto** (`budget.ts`): o limite mensal por conta vem com US$ 5 e vai de zero (só planos gratuitos) a US$ 500.
  - Antes de cada chamada paga, o pior caso é reservado numa transação com trava por conta. Duas tarefas ao mesmo tempo não passam do limite.
  - No fim da chamada, a reserva vira o custo real.
  - Chamadas em plano gratuito declarado custam zero e não contam.
  - Ao atingir o limite, a conta recebe uma notificação e as tarefas pagas param até o mês virar ou o limite subir.
- **Consentimento** (`consent.ts`): `ai_processing`, por perfil, com a lista do que é e do que nunca é enviado. Um perfil de menor exige também a autorização do responsável. Revogar cancela as tarefas na fila daquele perfil.
- **Privacidade:**
  - O resumo do perfil (`digest.ts`) leva só dados profissionais (competências e níveis, experiências, projetos, formação, certificações, idiomas, preferências), a indicação de menor de idade e o país de residência.
  - Antes do envio, os textos livres passam por uma limpeza (`privacy.ts`) que troca nome, e-mail, telefone, CPF, endereço, data de nascimento e links pessoais por marcadores. Na volta, os marcadores nunca chegam ao documento: o nome é posto pelo código.
  - O anúncio e a pergunta do formulário vão marcados como conteúdo não confiável. O pedido manda ignorar instruções que venham de dentro deles.
- **Perguntas sensíveis** (`sensitive.ts`): perguntas de formulário sobre raça, gênero, saúde, religião, política, vida familiar, antecedentes ou dados biométricos nunca vão para a IA e nunca recebem resposta automática.
- **Tarefas** (`tasks/`):
  - análise de compatibilidade (`analysis/`): a IA extrai os requisitos e aponta as evidências; `scoring.ts` calcula a nota;
  - currículo personalizado (`tailored.ts`): vira um currículo novo ligado à vaga, e o principal nunca muda;
  - carta de apresentação (`letter.ts`): segue as instruções permanentes do perfil;
  - rascunho de resposta para o banco de respostas (`answers.ts`);
  - rascunho das perguntas novas do formulário de uma candidatura, numa chamada só (`form-answers.ts`, conferido por `form-check.ts`);
  - termos de busca alternativos para uma operação (`terms.ts`);
  - leitura de um relatório de mercado (`modules/market/reports/reading-task.ts`), conferida por `reading.ts`.
- **Verificador de fidelidade** (`verifier.ts` e `lexicon.ts`): todo texto gerado passa por ele, frase por frase. Saem as frases que citam tecnologia, certificação, número, nível de cargo ou idioma que o perfil não tem, ou que afirmam domínio de algo ainda em desenvolvimento. O que saiu aparece na tela, com o motivo.
- **Na rodada do agendador:** ela cria as análises automáticas e processa as tarefas que esperavam um provedor. A manutenção de hora em hora:
  - fecha chamadas e tarefas presas;
  - apaga tarefas encerradas há 90 dias;
  - apaga registros de chamadas com mais de 400 dias.

## Candidaturas

O módulo fica em `src/modules/applications` e a extensão em `extension/`. Ele prepara tudo e para antes do envio, que depende da pessoa ([ADR 0014](adr/0014-extensao-no-navegador-da-pessoa.md), [ADR 0015](adr/0015-candidatura-por-email-pelo-gmail-da-pessoa.md) e [ADR 0016](adr/0016-aprovacao-limites-e-envio-incerto.md)).

```mermaid
flowchart TD
  V["Vaga do perfil"] -->|"Candidatar-se"| C["Application<br/>canal: formulário, portal ou e-mail"]
  AUTO["Modo automático<br/>critérios da pessoa"] --> C
  C --> D["Currículo, carta e respostas<br/>perfil · banco de respostas · IA"]
  D --> A{"A pessoa aprova"}
  D -->|"abre e preenche na hora"| P["Página da vaga"]
  A -->|"formulário"| F["Fila da extensão"]
  A -->|"e-mail"| E["Fila de e-mail"]
  F --> L{"Cabe nos limites?"}
  E --> L
  L -->|"formulário"| P
  L -->|"e-mail"| G["Script no Gmail da pessoa"]
  P --> S[("ApplicationSubmission<br/>o que saiu, congelado")]
  G --> S
  S --> T["Etapas, lembretes e números"]
```

- **Canal** (`channel.ts`): sai do endereço e do texto da vaga.
  - **Formulário:** página sem login. Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Recruitee e Personio são reconhecidos pelo endereço; o resto é tratado como site da empresa. Numa publicação do GitHub, vale a página que o anúncio indica.
  - **Portal:** a pessoa entra com a própria conta (Gupy, Workday, LinkedIn). Nos sites que proíbem automação, o modo é "só copiar": a extensão não toca na página.
  - **E-mail:** o anúncio pede o currículo num endereço, reconhecido por regras conservadoras.
- **Perguntas do formulário** (`form/` e `answers.ts`): vêm da API pública do Greenhouse, antes de abrir a página, ou são lidas pela extensão. A leitura no Greenhouse roda depois do clique em **Candidatar-se**: até ela terminar (`questionsUntil`), a página da candidatura se atualiza sozinha. Cada campo é reconhecido por rótulo, tipo e opções, em seis idiomas, e termina em uma destas situações:
  - **pronta:** saiu do perfil ou de uma resposta já conferida do banco;
  - **a conferir:** foi calculada (tempo de experiência, autorização de trabalho) ou rascunhada pela IA;
  - **com a pessoa:** falta a informação;
  - **só na página:** aceites, documentos e anexos;
  - **sensível:** fica em branco. A resposta nunca vai para a IA nem é guardada.
- **Banco de respostas:** o que a pessoa responde uma vez, no Farol ou no painel da extensão, serve para as próximas candidaturas. Uma resposta escrita pela IA só é reaproveitada depois de conferida.
- **Extensão** (`extension/`): Manifest V3 para Chrome e Edge.
  - `page.js` lê e escreve os campos; `flow.js` coordena o preenchimento; `panel.js` é o painel lateral; `view.js` desenha o painel e troca só o que mudou, para não perder um clique nem o que a pessoa escreve; `background.js` guarda o estado de cada aba e registra o envio, mesmo com o painel fechado.
  - Ela conversa com `/api/v1/extensao/<ação>`, com o código de conexão no cabeçalho. O contrato fica em `extension/protocol.ts`, validado com Zod.
  - Só consulta o Farol em páginas dos sistemas que conhece ou que a pessoa liberou. Os outros endereços visitados não saem do navegador.
  - Reconhece a página de confirmação e registra as respostas que ficaram no formulário, o arquivo anexado e a imagem da confirmação.
- **E-mail** (`email/`): o Farol monta o texto a partir da carta, a pessoa revisa e aprova, e o pedido vai assinado ao script na conta dela. Quem não instala o script abre o e-mail pronto no Gmail.
- **Envios** (`submissions.ts`): situações na fila, saindo, enviada, incerta, falhou e cancelada.
  - A aprovação congela os documentos (`freeze.ts`), e trocar um deles tira a candidatura da fila.
  - A reserva de um envio confere os limites (`limits.ts`) dentro de uma transação com trava por perfil.
  - Uma reserva que vence sem resposta vira "incerta": o Farol nunca repete sozinho.
  - Cada candidatura tem no máximo um envio sem desfecho (`queue.ts`). Aprovar, reservar, registrar, mudar de etapa e excluir usam a mesma trava.
- **Modo automático** (`automation.ts`): na rodada do agendador, escolhe vagas já analisadas que passam pelos critérios da pessoa, cria a candidatura, pede o currículo e a carta e para em "Aguardando aprovação". Precisa de consentimento próprio e da IA autorizada. O e-mail que sai sem aprovação tem a regra e os critérios conferidos de novo na hora do envio.
- **Acompanhamento:** 11 etapas (`stages.ts`), mais "encontradas" e "analisadas", que vêm das vagas. A tela tem quadro, lista e números. Os números (`stats.ts`) são contados dos registros, sem estimativa.
- **Lembretes** (`reminders.ts`): entrevistas, tarefas e o acompanhamento criado 10 dias depois do envio. O aviso sai na primeira rodada do agendador depois da hora marcada, com até cerca de 30 minutos de atraso.

## Eventos e calendário

O módulo fica em `src/modules/events`. Ele busca eventos em fontes abertas, junta o que a própria pessoa traz (links, agendas e cadastros) e cuida do calendário e dos avisos ([ADR 0017](adr/0017-eventos-de-fontes-abertas-e-da-propria-pessoa.md), [ADR 0018](adr/0018-calendario-proprio-e-assinatura-por-endereco-privado.md) e [ADR 0019](adr/0019-eventos-publicos-privados-e-aviso-de-mudancas.md)).

```mermaid
flowchart TD
  Q["Frase ou filtros da pessoa"] --> I["Regras transformam a frase em filtros<br/>(sem IA)"]
  I --> B[("Event<br/>eventos já guardados")]
  B --> L["Lista na tela"]
  I -->|"em segundo plano, só o que venceu"| F["Listas, agendas e consultas<br/>às fontes abertas"]
  F --> N["Normalização, categorias<br/>e união das cópias"]
  P["Link colado, agenda .ics<br/>ou cadastro à mão"] --> N
  W["Busca na web (opcional)<br/>chave da pessoa na Tavily"] --> R["Dados estruturados da página<br/>ou leitura por IA, conferida"]
  R --> N
  N --> B
  L -->|"Salvar"| S["SavedEvent<br/>situação, observações e lembretes"]
  N -->|"mudou data, horário, lugar ou situação"| A["Refaz os lembretes e avisa"]
  S --> A
  S --> C["Calendário do Farol<br/>e endereço .ics para outros aplicativos"]
```

- **Busca** (`search.ts`, `interpret.ts`, `criteria.ts`): a frase em português vira filtros por regras, que a pessoa vê e corrige: assunto, tipo, cidade, estado, país ou região, período, formato, preço e idioma. A lista vem do banco e aparece na hora. As fontes que já passaram do intervalo são lidas depois da resposta (`after()`), e a tela se atualiza. Quando a busca acha pouco ou nada, ela mostra buscas vizinhas com o número de eventos de cada uma.
- **Conectores** (`connectors/`): cada um lê uma fonte e devolve eventos no mesmo formato (`RawEvent`). Uma linha de `SourceFeed` por lista, agenda ou consulta garante o intervalo mínimo entre leituras em toda a instalação. As lojas do Sebrae são lidas página a página, dentro de 45 segundos por loja; o que não couber continua na rodada seguinte.
- **Normalização** (`normalize.ts`, `categories.ts`, `places.ts`, `facts.ts`): 20 categorias (15 assuntos e 5 tipos) por regras em vários idiomas; cidade, estado e país reconhecidos com a lista de municípios do IBGE; fuso do lugar do evento; preço, idade mínima e prazo de inscrição quando a fonte informa. O que falta (horário, lugar, link) fica anotado em `missing`, e o evento aparece como **informações incompletas**.
- **Cópias e datas repetidas** (`groups.ts`): o mesmo evento em duas fontes vira um grupo, ligado pelo endereço oficial ou por nome, data e cidade. Turmas do mesmo curso aparecem como um item, com "mais N datas".
- **Eventos privados** (`private.ts`): os registrados por link, cadastrados à mão, lidos de um `.ics` ou achados na web levam `ownerProfileId` e só existem para aquele perfil. Os registrados por link são conferidos uma vez por dia na página oficial, quando o site permite.
- **Busca na web** (`web.ts`): opcional, com a chave da pessoa. Para cada página achada, o Farol lê os dados estruturados, se o `robots.txt` e os termos do site permitirem. Sem eles, a tarefa de IA `EVENT_EXTRACTION` lê o texto que a Tavily devolveu. O código só aceita eventos com nome e data que estejam na página (`extract-check.ts`), e a pessoa confere antes de o evento contar como confirmado.
- **Operações de eventos** (`runner.ts`, `modules/operations/event-service.ts`): os mesmos filtros da busca, repetidos na frequência escolhida, com histórico por fonte e aviso só do que é novo. Usam a mesma tabela, o mesmo agendador e as mesmas telas das operações de vagas.
- **Calendário** (`calendar.ts`, `calendar-view.ts`): mês, semana e dia, com os eventos salvos, os prazos de inscrição e as entrevistas e tarefas das candidaturas.
- **Lembretes** (`reminders.ts`, `reminder-plan.ts`): sete, três e um dia antes e no dia do evento, e três e um dia antes do fim das inscrições. A pessoa muda os padrões do perfil ou de um evento, em dias, minutos ou data marcada. Quando a data muda, os lembretes são refeitos. O aviso sai na rodada mais próxima da hora marcada.
- **Mudanças** (`diff.ts`, `changes.ts`): a cada leitura, o Farol compara situação, data, horário, lugar e formato com o que tinha. O que mudou entra no histórico do evento e vira aviso para quem o salvou. Um evento que sai da lista da fonte é marcado como tal, com o texto "isso não quer dizer que foi cancelado".
- **Outros aplicativos** (`subscription.ts`, `ical/`): arquivo `.ics`, links para o Google Agenda e o Outlook e um endereço privado de assinatura. O texto do calendário é escrito pelo próprio Farol; a leitura de calendários de terceiros usa a biblioteca `ical.js`.
- **Gravação em agendas externas:** ver [Agendas conectadas](#agendas-conectadas).
- **Manutenção:** apaga os eventos que ninguém salvou 60 dias depois de acontecerem, os públicos que sumiram da fonte ou que ninguém procura há 30 dias e as páginas da web depois de 14 dias. O que alguém salvou nunca é apagado.

## Inteligência de mercado

O módulo fica em `src/modules/market`. Ele lê estatísticas públicas, guarda cada número com a origem dele e calcula o ranking de países na hora, para o perfil ativo ([ADR 0020](adr/0020-numeros-de-mercado-com-fonte-data-e-confianca.md), [ADR 0021](adr/0021-ranking-de-paises-explicado-e-por-perfil.md) e [ADR 0022](adr/0022-relatorio-guarda-os-numeros-e-a-ia-so-escreve.md)).

```mermaid
flowchart TD
  L["17 fontes lidas direto de quem publica"] --> R["Leitura no intervalo de cada uma,<br/>com mínimo de linhas e troca de uma vez"]
  A["5 resumos em arquivo,<br/>que acompanham o projeto"] --> R
  V["Vagas de tecnologia que o Farol leu<br/>(sem Adzuna nem Jooble)"] --> R
  R --> O[("MarketObservation<br/>indicador, país, profissão, período,<br/>valor, amostra e ressalva")]
  O --> F["Leitura com cache na memória<br/>até alguma fonte mudar"]
  F --> T["Telas: demanda, países e profissões"]
  F --> K["Ranking: 5 partes, com pesos"]
  P["Perfil: idiomas, cidadanias, autorizações,<br/>residência e idade"] --> K
  K --> T
  F --> RE["Relatório com os números do dia"]
  K --> RE
  RE --> X["PDF e planilha"]
  RE -->|"opcional, só os quadros públicos"| IA["Leitura por IA,<br/>conferida frase a frase"]
```

- **Catálogos:** `datasets.ts` descreve cada fonte (o que o Farol usa, licença, citação, intervalo e o que ela não mostra); `indicators.ts`, cada indicador e a unidade; `countries.ts`, os 53 países, com a moeda e os idiomas de trabalho; `occupations.ts`, as 14 profissões, com os códigos de cada classificação nacional; `technologies.ts`, as tecnologias reconhecidas nos anúncios.
- **Conectores** (`connectors/`): cada um lê uma fonte e devolve observações no mesmo formato. Uma linha de `SourceFeed` por conjunto de dados (`market:<fonte>`) garante o intervalo mínimo em toda a instalação.
- **Gravação** (`refresh.ts`): os números de uma fonte são trocados numa transação só. Se a resposta vier com menos linhas que o mínimo, ou com menos da metade da leitura anterior, a leitura falha e os números antigos continuam. Depois de uma falha, a nova tentativa espera de uma hora a um dia.
- **Quando lê** (`tick.ts`): quase no fim da rodada do agendador, porque pode esperar pela seguinte. Quem abre o mercado antes da primeira rodada não espera: a página dispara a leitura depois de responder (`after()`) e se atualiza sozinha.
- **Leitura dos números** (`facts.ts`): as séries são as mesmas para todos e mudam poucas vezes por semana, então cada consulta fica na memória do servidor até alguma fonte mudar. Isso poupa o tráfego do banco.
- **Confiança** (`reliability.ts`): alta, média ou baixa, com o motivo. Parte do tipo de fonte e só desce.
- **Ranking** (`ranking.ts`): função pura, sem banco nem rede. Recebe os números dos países, a situação do perfil e os pesos, e devolve a nota, as cinco partes e a explicação de cada uma. O salário que sobra usa `tax.ts`, com as tabelas da OCDE, do Eurostat e do Brasil.
- **Condições para estrangeiros** (`foreigners.ts`): regras das páginas oficiais, com o link e a data em que foram lidas. São mantidas à mão.
- **Vagas do Farol** (`vacancies.ts`): conta, por regras, as tecnologias, os idiomas, o diploma, o nível, a modalidade e as empresas das vagas de tecnologia abertas. Guarda 104 semanas.
- **Relatórios** (`reports/`): `build.ts` monta os quadros e as frases do resumo; `model.ts` define a estrutura guardada; `render-pdf.tsx` e `src/lib/csv.ts` geram os arquivos; `reading.ts` confere cada frase da IA.
- **Outra área profissional** entra com as profissões dela e os códigos de cada país em `occupations.ts`. O modelo de dados e as telas não mudam.

## Agendas conectadas

O Farol grava os eventos salvos num calendário próprio, no Google Agenda ou no Outlook de quem conectou a conta ([ADR 0025](adr/0025-gravar-num-calendario-proprio-com-o-login-da-pessoa.md)). O login fica em `src/modules/oauth`, e a gravação, em `src/modules/calendars`.

- **Login** (`oauth/flow.ts`): código de autorização com PKCE. A tentativa fica num cookie criptografado, preso à conta do Farol, e vale uma vez, por dez minutos. Na volta, a rota confere a sessão, o perfil e a permissão recebida.
- **Aplicativo** (`oauth/apps.ts`): o que a pessoa cadastrou no perfil ou, sem ele, o da instalação (`GOOGLE_CLIENT_ID` e `MICROSOFT_CLIENT_ID`). Uma autorização só vale com o aplicativo que a recebeu.
- **Tokens** (`oauth/tokens.ts`): renovados dois minutos antes de vencer. Uma recusa definitiva marca a conexão como vencida, sem tentar de novo.
- **O que gravar** (`calendars/sync.ts`): a lista é a mesma do arquivo `.ics`. O banco calcula uma impressão do que está salvo; se for igual à da última vez, nada é pedido à agenda. Se mudou, só o que está diferente é criado, atualizado ou apagado.
- **Sem repetir:** cada compromisso ganha uma linha em `CalendarEntry` antes do pedido, com um identificador escolhido pelo Farol. O Google recusa o mesmo identificador duas vezes, e a Microsoft reconhece o mesmo `transactionId`. Uma reserva por conexão impede duas gravações ao mesmo tempo.
- **Quando roda:** depois da resposta (`after()`), quando a pessoa muda algo, e na rodada do agendador. Depois de uma falha, espera de 30 minutos a 12 horas. Na quinta seguida, a pessoa é avisada.

## Respostas das empresas

O módulo fica em `src/modules/replies` e reconhece, por regras, os e-mails que respondem às candidaturas ([ADR 0026](adr/0026-o-farol-nao-recebe-acesso-a-caixa-do-gmail.md)).

```mermaid
flowchart LR
  S["Script no Gmail da pessoa,<br/>a cada 15 minutos"] -->|"1. o que procurar?"| B["/api/v1/respostas/busca"]
  S -->|"2. mensagens que combinam"| P["/api/v1/respostas"]
  O["Outlook, pela API da Microsoft"] -->|"remetente, assunto e data;<br/>o texto, só do que parece ter relação"| R
  P --> R["Reconhecimento por regras:<br/>de qual candidatura é e o que diz"]
  C["E-mail colado pela pessoa"] --> R
  R -->|"sem relação"| D["Descartado sem guardar"]
  R -->|"reconhecido"| E["À espera, criptografado"]
  E --> H["A pessoa confirma,<br/>corrige ou descarta"]
  H --> A["Etapa, entrevista e histórico<br/>da candidatura"]
```

- **De qual candidatura é** (`match.ts`): cada indício vale pontos, e pelo menos um precisa ser de quem enviou. Com duas candidaturas parecidas, a pessoa escolhe.
- **O que a mensagem diz** (`classify.ts`): regras em seis idiomas. Uma promessa ("se o perfil for selecionado, entraremos em contato") não conta como convite.
- **O que procurar** (`terms.ts`): as buscas do script saem das candidaturas que ainda podem ter resposta.
- **Script** (`script.ts`): o texto do Google Apps Script e o manifesto que limita a permissão. Os testes executam o script com um Gmail de mentira.
- **Outlook** (`reader.ts` e `outlook.ts`): continua de onde parou, com uma leitura por vez em cada caixa. Sem candidatura à espera de resposta, a caixa nem é consultada. Depois de uma falha, espera de 30 minutos a 12 horas.
- **Conferência** (`service.ts`): confirmar muda a etapa, marca a entrevista e entra no histórico numa operação só; se algo falhar, a mensagem volta a esperar.

## Avisos

O módulo fica em `src/modules/notifications`. Todo aviso nasce dentro do Farol e, se a pessoa ligou algum canal, também sai por ele ([ADR 0024](adr/0024-avisos-por-canais-da-propria-pessoa.md)).

- **Assuntos** (`catalog.ts`): 17, em quatro grupos. Cada um diz os canais de partida, se é urgente e por quanto tempo ainda interessa. A tela e a entrega usam a mesma lista.
- **Criação** (`service.ts`): `notify()` grava o aviso e planeja a saída (`plan.ts`): a escolha do perfil vale mais que a da conta, que vale mais que o padrão. Um fato repetido, como a mesma fonte ainda fora do ar, avisa uma vez só (`dedupeKey`).
- **Entrega** (`deliver.ts`): roda depois da resposta (`after()`) e em cada rodada do agendador. Cada conta e canal é reservado no banco, para duas execuções não mandarem o mesmo aviso. Quatro tentativas, com esperas de 5, 30 e 120 minutos. Com mais de três avisos esperando, sai um só, com a lista.
- **Limites por canal em 24 horas:** 60 no celular, 60 no Telegram e 20 no e-mail. O que passa disso fica no Farol ou vai para o resumo do dia seguinte.
- **Web Push** (`push/`): criptografia até o navegador (RFC 8291) e identificação da instalação (RFC 8292). O par de chaves é criado na primeira vez e guardado criptografado em `PlatformSecret`. `public/sw.js` mostra o aviso e abre o endereço dele. Um aparelho que some sai da lista, e a pessoa é avisada.
- **Telegram** (`telegram/`): a pessoa cria o bot, cola o token e abre a conversa por um link com um código de meia hora. O Farol procura só esse código nas mensagens do bot.
- **E-mail** (`email.ts`): vai para o e-mail da conta, pelo script de envio de candidaturas de um dos perfis.
- **Vigias** (`watch.ts`): na rodada do agendador, avisam de fonte sem resposta há mais de um dia e de chave de API recusada, e montam o relatório diário das buscas, para quem ligou.
- **Aplicativo instalável:** `src/app/manifest.ts` e os ícones deixam instalar o Farol na tela inicial. Não há cache: sem internet, ele não abre.

## Desempenho

Na hospedagem gratuita, os limites do mês (dados lidos do banco e chamadas ao servidor) acabam antes da paciência de quem usa. Por isso, o Farol conta consultas e bytes, além de segundos ([ADR 0028](adr/0028-ler-so-o-que-mudou-e-so-o-que-aparece.md)).

Medido num banco de teste com 10 mil vagas, 3 mil resultados de um perfil, 170 candidaturas, 45 currículos e 1.600 eventos:

| O quê | Antes | Depois |
| --- | --- | --- |
| Rodada automática com três operações de vagas | 6,5 MB lidos do banco | 78 KB |
| Buscas automáticas dessas três operações, por mês | cerca de 9 GB lidos do banco | cerca de 0,3 GB |
| Painel, primeira visita | 77 pedidos, 448 KB | 14 pedidos, 342 KB |
| Painel, visitas seguintes | 78 pedidos, 99 KB | 14 pedidos, 16 KB |
| Tela de currículos | 70 pedidos, 1,3 MB | 23 pedidos, 235 KB |
| Tela de operações | 244 KB lidos do banco | 33 KB |
| Tela de eventos | 190 KB lidos do banco | 20 KB |
| Lista de vagas logo depois de mudar o perfil | 12,4 s | 0,3 s |
| Exportação da conta, com 34 MB | começa depois de 3 s, numa resposta só | começa em 0,1 s, em partes |

- **Listas:** cada uma pede só as colunas que mostra e as linhas da página atual. Contagens e agrupamentos ficam com o banco.
- **Arquivos grandes:** `src/lib/json-stream.ts` escreve o documento enquanto lê o banco em páginas, sem guardar tudo na memória.
- **Navegação:** `src/components/ui/link.tsx` não pré-carrega telas. Enquanto a próxima não chega, uma barra fina aparece no topo.
- **Currículo na tela:** usa um recorte da fonte do PDF, com cerca de 40 KB por estilo, em vez de 600 a 800.
- **Cache no servidor:** só os números de mercado, que são iguais para todos. Dados pessoais são sempre lidos na hora.

## Observabilidade

- Registros estruturados em JSON com pino (`LOG_LEVEL`). Eles usam identificadores, não conteúdo pessoal.
- `GET /api/health` informa se a aplicação responde e alcança o banco, sem expor versões nem configuração.
- A trilha de auditoria registra as ações sensíveis e alimenta o histórico de atividades.
- Um serviço de monitoramento de erros é opcional e pode entrar na implantação.

## Decisões registradas

Ver [ADRs](adr/README.md).
