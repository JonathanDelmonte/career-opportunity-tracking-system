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
  PG --> DAL["Acesso a dados<br/>requireUser · assertProfileOwner"]
  SA --> DAL
  API --> DAL
  DAL --> SV["Serviços dos módulos<br/>validação · regras · transações"]
  SV --> DB[("PostgreSQL<br/>via Prisma")]
  SV --> ST[("Armazenamento<br/>arquivos AES-256-GCM")]
  SV --> AU["Auditoria e notificações"]
  SV --> FT["Fontes de vagas<br/>APIs oficiais e quadros públicos"]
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
| `src/app/(app)` | Páginas privadas: visão geral, perfis, currículos, documentos, operações, oportunidades, configurações e páginas das fases futuras |
| `src/app/(auth)` | Entrada, cadastro, verificação em duas etapas e consentimento |
| `src/app/(public)` | Política de privacidade |
| `src/app/api` | Exportação de currículo, download de documento, exportação da conta, verificação de saúde, rodada do agendador (`/api/v1/tarefas/busca`) e recebimento de alertas por e-mail (`/api/v1/alertas/email`) |
| `src/modules` | Domínio: `auth`, `account`, `audit`, `profiles`, `resumes`, `documents`, `eligibility`, `notifications`, `platform`, `sources`, `search`, `operations`, `opportunities` e `alerts` |
| `src/components` | Componentes de interface reutilizáveis |
| `src/lib` | Criptografia, banco, ambiente, logs, países, idiomas, datas e leitura segura de páginas externas (`safe-fetch.ts`) |
| `prisma` | Esquema e migrações |
| `scripts` | Linha de comando: criar conta, redefinir acesso, gerar e rotacionar chaves e chamar o agendador (`search:tick`) |
| `tests` | Testes unitários e de integração, com respostas reais das fontes gravadas em `tests/fixtures/sources` |

## Os 14 módulos pedidos

| Módulo | Onde fica | Situação |
| --- | --- | --- |
| 1. Gestão de usuários e perfis | `modules/auth`, `modules/profiles`, `modules/account` | Implementado |
| 2. Currículos e documentos | `modules/resumes`, `modules/documents` | Implementado |
| 3. Operações | `modules/operations` | Implementado (Fase 2) |
| 4. Conectores de oportunidades | `modules/sources` (conectores), `modules/alerts` e `modules/opportunities/link.ts` (canais privados) | Implementado (Fase 2) |
| 5. Conectores de eventos | `modules/sources`, com conectores próprios | Fase 5 |
| 6. Motor de pesquisa | `modules/search` | Implementado (Fase 2) |
| 7. Análise de compatibilidade | Elegibilidade de cada vaga em `modules/eligibility/posting.ts` (Fase 2); nota, lacunas e motivos com IA em `modules/matching` | Elegibilidade implementada; IA na Fase 3 |
| 8. Personalização de documentos | `modules/tailoring` | Fase 3 |
| 9. Candidaturas | `modules/applications` | Fase 4 |
| 10. Inteligência de mercado | `modules/market` | Fase 6 |
| 11. Provedores de IA | `modules/ai` | Fase 3 |
| 12. Notificações | `modules/notifications` | Central interna implementada, com aviso de vagas novas das buscas automáticas; canais externos na Fase 7 |
| 13. Calendário | `modules/calendar` | Fase 5 |
| 14. Administração e auditoria | `modules/audit`, `modules/platform`, `scripts/` | Implementado |

O catálogo `src/modules/platform/modules.ts` descreve o estado de cada módulo. A interface usa esse catálogo para mostrar "indisponível" em vez de números inventados.

## Fontes de vagas

Cada fonte tem um conector em `src/modules/sources/connectors`. O conector só lê a API oficial ou o quadro público da fonte e devolve as vagas como `RawPosting`. A classificação é comum a todas as fontes (`normalize.ts`, `classify.ts`, `location.ts` e `salary.ts`). O catálogo `src/modules/sources/registry.ts` descreve cada fonte: tipo, intervalo, cota, cobertura, termos de uso e atribuição. A tela Configurações › Integrações mostra esse mesmo catálogo.

| Tipo | Fontes | Como é lida |
| --- | --- | --- |
| Feed global | Remotive (a cada 6 horas) e Arbeitnow (a cada hora) | Uma leitura serve a todas as operações de todas as contas |
| Quadro de empresa | Greenhouse, Lever e Ashby, uma empresa por quadro (por exemplo, `greenhouse:stripe`) | Como um feed, a cada hora, enquanto alguma operação acompanhar a empresa |
| Consulta | Himalayas, Adzuna e Jooble | Por operação, com as palavras-chave e os países dela. Cada fonte é consultada no máximo a cada 1 hora (Himalayas), 2 horas (Adzuna) ou 3 horas (Jooble), dentro de uma cota diária |
| Canal privado | Alertas por e-mail e links registrados | A vaga pertence a um perfil e nunca aparece para outro |

- **Normalização:** título, empresa, local, países, alcance do trabalho remoto, modalidade, tipo de contrato, nível, área, idioma do anúncio, idiomas exigidos, restrições (cidadania exigida, habilitação, autorização de trabalho), salário, patrocínio de visto e datas de publicação e expiração. A descrição em HTML vira texto puro.
- **Deduplicação:** cada vaga é única por fonte e identificador (`[source, externalId]`). Quando a mesma vaga aparece em outra fonte, a cópia ganha um `canonicalId` que aponta para a primeira. A ligação usa a `dedupKey`, feita de empresa, título e local normalizados. A vaga aparece uma vez, com todas as origens. Vagas sem empresa nunca são unidas, e uma vaga pública nunca é ligada a uma vaga de canal privado.
- **Resultado por fonte:** cada execução grava a situação de cada fonte, com os nomes que aparecem na tela: consultada, em dia (consultada há pouco, dentro do intervalo da fonte), sem chave, limite atingido, tempo esgotado, erro ou não consultada (a operação não precisa dela, por exemplo sem palavras-chave). Sem chave, limite atingido, tempo esgotado e erro contam como falha: se uma fonte falhou e outra funcionou, a execução fica como **parcial**; se nenhuma funcionou, fica como **falhou**. A interface nunca apresenta uma busca parcial como completa.
- **Boas práticas:** identificação genérica nas requisições (`User-Agent: Farol/0.2 (busca de vagas)`, sem dados da pessoa), cotas diárias em `SourceUsage`, intervalo mínimo por fonte, espera crescente depois de erros, link para a vaga original e atribuição em cada vaga ([ADR 0006](adr/0006-conectores-somente-fontes-oficiais.md)).

## Vagas e perfis

- **`Opportunity`** guarda a vaga pública uma única vez, para todas as contas. As vagas de canais privados levam `ownerProfileId` e só existem para aquele perfil ([ADR 0011](adr/0011-vagas-globais-e-resultados-por-perfil.md)).
- **`OpportunityMatch`** liga uma vaga a um perfil. Guarda a situação (nova, salva, descartada), as operações e os canais que a encontraram e o resultado da elegibilidade.
- **Elegibilidade por vaga** (`src/modules/eligibility/posting.ts`): compara a vaga com a idade, a residência, as cidadanias, as autorizações de trabalho, os idiomas e a formação do perfil, com as regras de [05 — Elegibilidade](05-elegibilidade.md). O resultado aparece como **Sem impedimento**, **Com condições**, **Impedimento** ou **A confirmar** (quando o anúncio ou o perfil não trazem informação suficiente), sempre com os motivos e a base legal.
- **Recalcular quando algo muda:** cada resultado guarda uma chave (`evaluationKey`) feita do perfil, dos campos da vaga que pesam na elegibilidade e da versão das regras. Se qualquer um deles mudar, a elegibilidade é recalculada na próxima leitura.

## Busca e agendador

```mermaid
flowchart TD
  T["Rodada do agendador<br/>POST /api/v1/tarefas/busca"] --> F["1. Lê os feeds vencidos<br/>(reserva com SKIP LOCKED)"]
  F --> O["2. Executa as operações automáticas vencidas<br/>(uma por vez, com reserva)"]
  O --> M["3. Manutenção, no máximo uma vez por hora"]
  B["Botão Buscar agora"] --> R["Execução de uma operação"]
  O --> R
  R --> FE["Avalia as vagas novas ou alteradas<br/>dos feeds que a operação usa"]
  R --> Q["Consulta Himalayas, Adzuna e Jooble<br/>dentro das cotas"]
  FE --> MA["Filtros da operação + elegibilidade"]
  Q --> MA
  MA --> G["Grava OpportunityMatch<br/>e avisa das vagas novas"]
```

- **Rodada** (`src/modules/search/scheduler.ts`): a Vercel chama `/api/v1/tarefas/busca` a cada 30 minutos, com `Authorization: Bearer <CRON_SECRET>` ([ADR 0009](adr/0009-agendador-gratuito-a-cada-30-minutos.md)). A rodada lê os feeds vencidos, executa as operações automáticas vencidas e, de hora em hora, faz a manutenção. Ela tem um orçamento de tempo de 4 minutos e deixa para a rodada seguinte o que não couber.
- **Reservas no banco:** feeds e operações são reservados com `UPDATE ... WHERE id IN (SELECT ... FOR UPDATE SKIP LOCKED)` e um prazo (`leaseUntil`). Duas rodadas ao mesmo tempo não repetem trabalho. Se uma execução cai no meio, o prazo vence e outra rodada retoma. Não há Redis nem fila externa ([ADR 0005](adr/0005-sem-redis-na-fase-1.md)).
- **Execução de uma operação** (`src/modules/search/runner.ts`):
  - avalia só o que mudou nos feeds desde a última avaliação, com 10 minutos de margem para cobrir gravações simultâneas;
  - se outra execução está lendo um feed pela primeira vez, espera até 25 segundos por ela;
  - consulta as fontes de busca em rodízio de palavras-chave e países, com no máximo 3 ou 4 consultas por fonte em cada execução;
  - aplica os filtros da operação (`matching.ts`) e a elegibilidade, grava os resultados e cria uma notificação com o número de vagas novas.
- **Intervalos:** cada operação automática roda a cada 30 minutos. O botão **Buscar agora** roda na hora, com intervalo mínimo de 1 minuto. Ele só repete uma fonte de consulta depois de 15 minutos, para não gastar a cota.
- **Manutenção:** marca como falhas as execuções interrompidas, apaga vagas encerradas há 30 dias que ninguém salvou, apaga vagas que nenhum perfil viu e que sumiram das fontes há 14 dias, mantém as 30 execuções mais recentes de cada operação e apaga contadores de cota antigos e quadros de empresa que ninguém acompanha.
- **Sinal de vida:** a linha `_agendador` em `SourceFeed` registra o início e o fim de cada rodada. A tela de Integrações mostra a última rodada e se há operações atrasadas.
- **Fora da Vercel:** o mesmo endereço pode ser chamado por `npm run search:tick`, pelo GitHub Actions ou pelo cron-job.org (ver [10 — Implantação gratuita](10-implantacao-gratuita.md#outros-agendadores)).

## Canais privados

- **Alertas por e-mail** (`src/modules/alerts`): um Google Apps Script instalado na conta Google da própria pessoa procura, a cada 15 minutos, os alertas de vagas que ela já recebe (LinkedIn, Indeed, Glassdoor, Gupy, Catho, InfoJobs, Vagas.com). O script envia o conteúdo de cada alerta para `/api/v1/alertas/email` com o token do perfil. O Farol extrai os links e títulos das vagas e descarta o e-mail ([ADR 0010](adr/0010-alertas-por-email-com-apps-script.md)).
- **Registro por link** (`src/modules/opportunities/link.ts`): a pessoa cola o link de uma vaga. O Farol reconhece o endereço canônico (LinkedIn, Gupy e outros) e lê a página pública uma vez, com proteção contra SSRF (`src/lib/safe-fetch.ts`). Páginas do LinkedIn, Indeed, Glassdoor, Facebook, Instagram e X não são abertas, porque esses sites proíbem a leitura automatizada ou exigem login. Nesses casos, a pessoa informa o título.
- **Mesma vaga, um registro:** uma vaga que chega por alerta e depois por link (ou o contrário) é reconhecida pela URL canônica e aparece uma vez, com os dois canais.

## IA com vários provedores (planejado, Fase 3)

```ts
interface AIProvider {
  id: string; // "anthropic", "openai", "google", "openrouter"...
  models(): ModelInfo[]; // preço, janela de contexto, recursos
  complete(request: AIRequest): Promise<AIResult>; // inclui tokens usados e custo
}
```

- **Roteamento por tipo de tarefa:** tarefas simples, como classificação e extração, usam modelos baratos; personalização de currículo e cartas usam modelos mais capazes.
- **Alternativa automática:** provedor principal, depois provedor compatível, depois fila para processar mais tarde. A interface informa quando uma tarefa ficou na fila.
- **Controle de consumo:** registro de tokens e custo por conta, provedor e mês, com limite de gasto configurável.
- **Chaves:** cada conta informa as próprias chaves. Elas são guardadas criptografadas e nunca voltam para o navegador (ver [ADR 0007](adr/0007-ia-multiprovedor-com-chaves-do-usuario.md)).
- **Fidelidade:** a IA recebe só os dados estruturados do perfil. Cada experiência, competência ou certificado citado na resposta é conferido contra o perfil, e o que não existir é rejeitado. O currículo principal nunca é alterado: o resultado vira uma versão personalizada.

## Observabilidade

- Registros estruturados em JSON com pino (`LOG_LEVEL`). Eles usam identificadores, não conteúdo pessoal.
- `GET /api/health` informa se a aplicação responde e alcança o banco, sem expor versões nem configuração.
- A trilha de auditoria registra as ações sensíveis e alimenta o histórico de atividades.
- Um serviço de monitoramento de erros é opcional e pode entrar na implantação.

## Decisões registradas

Ver [ADRs](adr/README.md).
