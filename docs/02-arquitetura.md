# 02 — Arquitetura

## Visão geral

O Farol é um **monólito modular**: uma única aplicação Next.js contém a interface, as Server Actions e as rotas de API. Ela usa um banco PostgreSQL e um armazenamento de arquivos criptografados. Os domínios ficam separados em módulos com fronteiras claras. Assim, um módulo pode virar um serviço próprio no futuro, se o volume justificar, sem reescrever o resto (ver [ADR 0001](adr/0001-monolito-modular.md)).

```mermaid
flowchart LR
  N["Navegador"] -->|HTTPS| P["proxy.ts<br/>CSP com nonce · exige sessão"]
  P --> PG["Páginas<br/>(Server Components)"]
  P --> SA["Server Actions"]
  N --> API["/api/v1/* · /api/health"]
  PG --> DAL["Acesso a dados<br/>requireUser · assertProfileOwner"]
  SA --> DAL
  API --> DAL
  DAL --> SV["Serviços dos módulos<br/>validação · regras · transações"]
  SV --> DB[("PostgreSQL<br/>via Prisma")]
  SV --> ST[("Armazenamento<br/>arquivos AES-256-GCM")]
  SV --> AU["Auditoria e notificações"]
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
| `src/app/(app)` | Páginas privadas: visão geral, perfis, currículos, documentos, configurações e páginas das fases futuras |
| `src/app/(auth)` | Entrada, cadastro, verificação em duas etapas e consentimento |
| `src/app/(public)` | Política de privacidade |
| `src/app/api` | Exportação de currículo, download de documento, exportação da conta e verificação de saúde |
| `src/modules` | Domínio: `auth`, `account`, `audit`, `profiles`, `resumes`, `documents`, `eligibility`, `notifications`, `platform` |
| `src/components` | Componentes de interface reutilizáveis |
| `src/lib` | Criptografia, banco, ambiente, logs, países, idiomas e datas |
| `prisma` | Esquema e migrações |
| `scripts` | Linha de comando: criar conta, redefinir acesso, gerar e rotacionar chaves |
| `tests` | Testes unitários e de integração |

## Os 14 módulos pedidos

| Módulo | Onde fica | Situação |
| --- | --- | --- |
| 1. Gestão de usuários e perfis | `modules/auth`, `modules/profiles`, `modules/account` | Implementado |
| 2. Currículos e documentos | `modules/resumes`, `modules/documents` | Implementado |
| 3. Operações | `modules/operations` | Fase 2 |
| 4. Conectores de oportunidades | `modules/connectors` | Fase 2 |
| 5. Conectores de eventos | `modules/connectors` | Fase 5 |
| 6. Motor de pesquisa | `modules/search` | Fase 2 |
| 7. Análise de compatibilidade | `modules/matching`, apoiado em `modules/eligibility` (já implementado) | Fase 3 |
| 8. Personalização de documentos | `modules/tailoring` | Fase 3 |
| 9. Candidaturas | `modules/applications` | Fase 4 |
| 10. Inteligência de mercado | `modules/market` | Fase 6 |
| 11. Provedores de IA | `modules/ai` | Fase 3 |
| 12. Notificações | `modules/notifications` | Central interna implementada; canais externos na Fase 7 |
| 13. Calendário | `modules/calendar` | Fase 5 |
| 14. Administração e auditoria | `modules/audit`, `modules/platform`, `scripts/` | Implementado |

O catálogo `src/modules/platform/modules.ts` descreve o estado de cada módulo. A interface usa esse catálogo para mostrar "indisponível" em vez de números inventados.

## Conectores de fontes (planejado, Fase 2)

Cada fonte será um conector independente que implementa a mesma interface. Adicionar uma fonte não exige mudar o resto do sistema:

```ts
interface OpportunityConnector {
  id: string; // "adzuna", "greenhouse"...
  kind: "api" | "feed" | "ats-board";
  requiresCredentials: boolean;
  coverage(): ConnectorCoverage; // países, categorias e limites de uso
  search(query: NormalizedQuery, ctx: ConnectorContext): AsyncIterable<RawOpportunity>;
  normalize(raw: RawOpportunity): NormalizedOpportunity;
}
```

- **Execução registrada por fonte:** cada execução guarda o resultado de cada conector (concluída, parcial, falhou ou ignorada por falta de credencial). Assim a interface pode dizer, por exemplo, "3 de 5 fontes responderam" e nunca apresenta uma busca parcial como completa.
- **Normalização:** título, empresa, local, modalidade, tipo de contrato, idioma, salário e requisitos ficam num formato único.
- **Deduplicação:** URL canônica, assinatura de título, empresa e local normalizados e comparação aproximada para vagas repetidas em várias fontes.
- **Boas práticas:** respeitar limites de uso, exigências de atribuição e termos de cada fonte; usar cache; não raspar sites sem permissão (ver [ADR 0006](adr/0006-conectores-somente-fontes-oficiais.md)).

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

## Processamento assíncrono (planejado, Fase 2)

As operações rodam em segundo plano. A primeira versão usará uma fila no próprio PostgreSQL (tabela de tarefas com `FOR UPDATE SKIP LOCKED`), executada por um processo `worker` do mesmo código ou pelo agendador da hospedagem. O Redis só entra se o volume exigir (ver [ADR 0005](adr/0005-sem-redis-na-fase-1.md)).

## Observabilidade

- Registros estruturados em JSON com pino (`LOG_LEVEL`). Eles usam identificadores, não conteúdo pessoal.
- `GET /api/health` informa se a aplicação responde e alcança o banco, sem expor versões nem configuração.
- A trilha de auditoria registra as ações sensíveis e alimenta o histórico de atividades.
- Um serviço de monitoramento de erros é opcional e pode entrar na implantação.

## Decisões registradas

Ver [ADRs](adr/README.md).
