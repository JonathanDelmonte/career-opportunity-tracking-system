# 03 — Banco de dados

PostgreSQL com Prisma. O esquema fica em `prisma/schema.prisma` e as migrações em `prisma/migrations`.

## Princípios

- **Todo dado pessoal pertence a um perfil, e todo perfil pertence a uma conta.** Os serviços sempre filtram pela conta autenticada e conferem a posse do perfil antes de ler ou gravar.
- **Exclusão em cascata:** excluir um perfil remove tudo o que é dele, inclusive operações, resultados, vagas de canais privados e o endereço de alertas por e-mail. Excluir a conta remove perfis, sessões, consentimentos, notificações, chaves de fontes e trilha de auditoria, e depois apaga os arquivos do armazenamento.
- **Vagas públicas não pertencem a ninguém:** uma vaga lida de uma fonte pública é guardada uma vez e serve a todos os perfis. O que é pessoal (situação, elegibilidade, operações que a encontraram) fica em `OpportunityMatch`, que pertence ao perfil.
- **Criptografia na aplicação:** contato, telefone, endereço, contato do responsável, segredo do autenticador e chaves de API das fontes são gravados criptografados (AES-256-GCM). O banco nunca vê esses valores em claro (ver [04](04-seguranca-e-lgpd.md)).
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

### Vagas e buscas (Fase 2)

| Modelo | Conteúdo | Observações |
| --- | --- | --- |
| `SearchOperation` | Nome, situação (ativa, pausada), busca automática, aviso de vagas novas, palavras-chave incluídas e excluídas, países, cidades, modalidades, contratos, níveis, idiomas, salário mínimo, idade máxima da vaga, fontes, quadros de empresas, estado por fonte, última e próxima execução, reserva | Pertence ao perfil. Índice `[status, autoRun, nextRunAt]` para o agendador achar as operações vencidas |
| `SearchRun` | Operação, gatilho (agendada, manual), situação (em andamento, concluída, parcial, falhou), início e fim, resultado de cada fonte (JSON), vagas compatíveis e novas | A manutenção guarda as 30 execuções mais recentes de cada operação |
| `SourceFeed` | Chave do feed (`remotive`, `greenhouse:stripe`), última tentativa e último sucesso, próxima leitura, reserva, situação, último erro, erros seguidos, número de vagas | Também guarda duas linhas de controle: `_agendador` (sinal de vida) e `_manutencao` |
| `Opportunity` | Fonte, identificador externo, URL da vaga e da página na fonte, título, empresa, local, países, alcance do trabalho remoto, modalidade, contrato, nível, área, idiomas, restrições, salário, descrição, patrocínio de visto, datas (publicação, expiração, primeira e última vez vista, encerramento), `dedupKey`, `contentHash`, `canonicalId`, `ownerProfileId` | Única por `[source, externalId]`. `canonicalId` aponta a primeira cópia da mesma vaga em outra fonte. `ownerProfileId` só existe nas vagas de canais privados, com exclusão em cascata junto com o perfil |
| `OpportunityMatch` | Perfil, vaga, situação (nova, salva, descartada), operações e canais que a encontraram, elegibilidade (resultado, motivos e chave da avaliação), datas | Único por `[profileId, opportunityId]`. Excluir uma operação não apaga os resultados |
| `SourceCredential` | Conta, fonte, chave de API criptografada, limite diário e domínio (Jooble), última verificação | Único por `[userId, source]`. A chave nunca volta para o navegador |
| `SourceUsage` | Escopo (fonte e conta, fonte na instalação inteira ou endereço de alertas), dia UTC, número de requisições | Chave `[scope, day]`. Sustenta as cotas diárias. A manutenção apaga os dias com mais de 7 dias |
| `EmailAlertInbox` | Perfil, resumo SHA-256 do token, 4 últimos caracteres para identificação, contadores (e-mails recebidos, vagas encontradas, e-mails sem vagas), último recebimento | Um por perfil. O token em si nunca é gravado |

O agendador reserva feeds e operações com `FOR UPDATE SKIP LOCKED` e um prazo (`leaseUntil`), sem fila externa (ver [02 — Arquitetura](02-arquitetura.md#busca-e-agendador)).

### Unicidade e índices

- Únicos: `User.email`, `Nationality[profileId, countryCode]`, `Skill[profileId, name]`, `LanguageSkill[profileId, language]`, `ResumeVersion[resumeId, number]`, `Document.storageKey`, `Opportunity[source, externalId]`, `OpportunityMatch[profileId, opportunityId]`, `SourceCredential[userId, source]`, `EmailAlertInbox.profileId` e `EmailAlertInbox.tokenHash`.
- Índices por `profileId` em todas as coleções do perfil, por `userId` nas sessões e nos perfis, e índices compostos na auditoria (`[userId, createdAt]`, `[action, createdAt]`, `[subject, action, createdAt]` e `[ipAddress, action, createdAt]`). Eles sustentam o limite de tentativas de login e de códigos de convite errados, sem Redis.

## Entidades sugeridas e como foram tratadas

| Entidade sugerida | Situação |
| --- | --- |
| Users, Profiles, PersonalInformation, Nationalities, WorkAuthorizations, Education, Experiences, Skills, Languages, Projects | Implementadas (`Languages` virou `LanguageSkill`) |
| Resumes, ResumeVersions | Implementadas |
| ResumeDocuments | Coberta por `Document`. Os PDF e DOCX exportados são gerados na hora a partir de uma versão e não ocupam espaço |
| Notifications, AuditLogs | Implementadas |
| Extras | `Session`, `Consent`, `ProfilePreferences`, `Certification` e `ProfileInstruction` |
| Operations, OperationFilters, OperationExecutions | Implementadas como `SearchOperation` (os filtros são colunas da própria operação) e `SearchRun` |
| OpportunitySources, Opportunities, OpportunityLocations, OpportunityRequirements | Implementadas como `SourceFeed`, `SourceCredential`, `SourceUsage` e `Opportunity`. Locais e requisitos são colunas de lista (`countryCodes`, `remoteScope`, `requiredLanguages`, `restrictions`) |
| OpportunityMatches | Implementada como `OpportunityMatch`, com a elegibilidade. A nota e as lacunas calculadas por IA chegam na Fase 3 |
| Applications, ApplicationDocuments, ApplicationHistory | Fase 4 |
| Events, EventCategories, EventLocations, SavedEvents, CalendarReminders | Fase 5 |
| AIProviders, AIUsage | Fase 3 |
| Integrations | Fontes de vagas: `SourceCredential` e `EmailAlertInbox` (Fase 2). Calendário e e-mail via OAuth: Fase 7 |

## Proposta para as próximas fases

- **Eventos seguem o modelo das vagas.** `Event` será público e deduplicado globalmente, com origem, URL canônica, datas de coleta e de expiração. `SavedEvent` e `CalendarReminder` terão `profileId` e serão excluídos com o perfil.
- **Candidaturas pertencem ao perfil.** `Application` ligará um `OpportunityMatch` às etapas, aos documentos enviados e ao histórico, guardando exatamente o que foi enviado.
- **`AIUsage`** registrará provedor, modelo, tokens de entrada e saída, custo e tarefa, por conta e por perfil, para controlar o consumo.
- **Credenciais de IA** (`AIProvider`) ficarão criptografadas com a chave de campos e um contexto próprio por conta, como já acontece com `SourceCredential`.
