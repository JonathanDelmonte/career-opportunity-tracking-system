# 03 — Banco de dados

PostgreSQL com Prisma. O esquema fica em `prisma/schema.prisma` e as migrações em `prisma/migrations`.

## Princípios

- **Todo dado pessoal pertence a um perfil, e todo perfil pertence a uma conta.** Os serviços sempre filtram pela conta autenticada e conferem a posse do perfil antes de ler ou gravar.
- **Exclusão em cascata:** excluir um perfil remove tudo o que é dele. Excluir a conta remove perfis, sessões, consentimentos, notificações e trilha de auditoria, e depois apaga os arquivos do armazenamento.
- **Criptografia na aplicação:** contato, telefone, endereço, contato do responsável e segredo do autenticador são gravados criptografados (AES-256-GCM). O banco nunca vê esses valores em claro (ver [04](04-seguranca-e-lgpd.md)).
- **Datas sem fuso** (`@db.Date`) para nascimento, períodos e validades. A idade é sempre calculada, nunca armazenada.

## Modelos implementados

### Conta e acesso

| Modelo | Conteúdo | Observações |
| --- | --- | --- |
| `User` | E-mail, nome, hash Argon2id da senha, papel, 2FA (segredo criptografado, códigos de recuperação em hash), bloqueio, perfil ativo | `email` único; perfil ativo com `SetNull` |
| `Session` | Hash SHA-256 do token, expiração, último acesso, IP, navegador, 2FA pendente | O token em si nunca é gravado |
| `Consent` | Tipo, versão, data de concessão e de revogação, perfil (quando aplicável) | Política de privacidade e autorização do responsável |
| `AuditLog` | Ação, entidade, sujeito, metadados, IP, navegador, data | `userId` com `SetNull`; índices para histórico e limite de tentativas |
| `Notification` | Tipo, título, texto, link, leitura | Índice por conta, leitura e data |

### Perfil

| Modelo | Conteúdo |
| --- | --- |
| `Profile` | Rótulo, relação (próprio, familiar, outro), cor, idioma principal |
| `PersonalInformation` | Nome, data de nascimento, residência, links, título, resumo, traduções; campos criptografados de contato; responsável legal e autorização |
| `ProfilePreferences` | Cargos e áreas desejados, modalidades, contratos, mudança de país, disponibilidade, carga horária, turnos, faixa salarial |
| `Nationality` | País, cidadania principal, passaporte e documento de identidade, data de reconhecimento |
| `WorkAuthorization` | País, base (residência, visto de trabalho, estudante, férias-trabalho...), validade, restrições |
| `Education` | Instituição, nível, curso, situação, período, turno, datas, destaques, traduções |
| `Experience` | Tipo, cargo, organização, projeto, cliente, modalidade, datas, descrição, destaques, tecnologias, links |
| `Skill` | Nome, categoria, grupo, situação (comprovada, praticada, em aprendizado), nível e evidência |
| `LanguageSkill` | Idioma, nível (QECR), certificado |
| `Project` | Nome, tipo, papel, descrição, links, datas, situação, destaques, tecnologias |
| `Certification` | Tipo, nome, emissor (opcional), datas, credencial, carga horária |
| `ProfileInstruction` | Instruções permanentes, com escopo: todos, currículo, carta, respostas de candidatura ou pesquisa |

Competências se ligam a experiências, projetos e certificações por relações muitos-para-muitos. Isso permite mostrar a evidência de cada competência.

### Currículos e documentos

| Modelo | Conteúdo | Observações |
| --- | --- | --- |
| `Resume` | Título, tipo (principal, variação, personalizado), idioma, área-alvo, modelo visual, configuração | Um perfil pode ter vários |
| `ResumeVersion` | Número, rótulo, origem (instantâneo manual, exportação, personalização por IA), conteúdo congelado, hash | `[resumeId, number]` único; o hash evita versões duplicadas |
| `Document` | Tipo, nome, MIME, tamanho, chave de armazenamento, notas | `storageKey` único; o arquivo fica criptografado no armazenamento |
| `StoredFile` | Chave de armazenamento, conteúdo cifrado (`bytea`), tamanho | Usado só pelo driver `database` (padrão na Vercel). Sem chave estrangeira: o serviço de documentos apaga o arquivo junto com o documento, o perfil ou a conta ([ADR 0008](adr/0008-arquivos-no-banco-na-hospedagem-gratuita.md)) |

### Unicidade e índices

- Únicos: `User.email`, `Nationality[profileId, countryCode]`, `Skill[profileId, name]`, `LanguageSkill[profileId, language]`, `ResumeVersion[resumeId, number]` e `Document.storageKey`.
- Índices por `profileId` em todas as coleções do perfil, por `userId` nas sessões e nos perfis, e índices compostos na auditoria (`[userId, createdAt]`, `[action, createdAt]`, `[subject, action, createdAt]` e `[ipAddress, action, createdAt]`). Eles sustentam o limite de tentativas de login e de códigos de convite errados, sem Redis.

## Entidades sugeridas e como foram tratadas

| Entidade sugerida | Situação |
| --- | --- |
| Users, Profiles, PersonalInformation, Nationalities, WorkAuthorizations, Education, Experiences, Skills, Languages, Projects | Implementadas (`Languages` virou `LanguageSkill`) |
| Resumes, ResumeVersions | Implementadas |
| ResumeDocuments | Coberta por `Document`. Os PDF e DOCX exportados são gerados na hora a partir de uma versão e não ocupam espaço |
| Notifications, AuditLogs | Implementadas |
| Extras | `Session`, `Consent`, `ProfilePreferences`, `Certification` e `ProfileInstruction` |
| Operations, OperationFilters, OperationExecutions | Fase 2 |
| OpportunitySources, Opportunities, OpportunityLocations, OpportunityRequirements | Fase 2 |
| OpportunityMatches | Fase 3 |
| Applications, ApplicationDocuments, ApplicationHistory | Fase 4 |
| Events, EventCategories, EventLocations, SavedEvents, CalendarReminders | Fase 5 |
| AIProviders, AIUsage | Fase 3 |
| Integrations | Fases 2 e 7 |

## Proposta para as próximas fases

- **Vagas e eventos são dados públicos.** `Opportunity` e `Event` não pertencem a nenhuma conta: são deduplicados globalmente, com origem, URL canônica, datas de coleta e de expiração. Assim a mesma vaga não é guardada duas vezes.
- **O que é pessoal fica no perfil.** `OpportunityMatch` (nota, motivos e alertas de elegibilidade), `Application`, `SavedEvent` e `CalendarReminder` têm `profileId` e são excluídos com o perfil.
- **Filtros de operação** ficam num JSON validado e versionado dentro de `Operation`. Os campos mais consultados (países, modalidades e categorias) ganham colunas indexadas.
- **`OperationExecution`** guarda início, fim, situação e resultado por fonte, para que uma busca parcial seja identificada como parcial.
- **`AIUsage`** registra provedor, modelo, tokens de entrada e saída, custo e tarefa, por conta e por perfil, para controlar o consumo.
- **Credenciais de integração** (`Integration` e `AIProvider`) ficam criptografadas com a chave de campos e um contexto próprio por conta.
