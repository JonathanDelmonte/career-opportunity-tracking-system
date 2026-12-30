# 03 — Banco de dados

PostgreSQL com Prisma. O esquema fica em `prisma/schema.prisma` e as migrações em `prisma/migrations`.

## Princípios

- **Todo dado pessoal pertence a um perfil, e todo perfil pertence a uma conta.** Os serviços sempre filtram pela conta autenticada e conferem a posse do perfil antes de ler ou gravar.
- **Exclusão em cascata:** excluir um perfil remove tudo o que é dele, inclusive operações, resultados, vagas de canais privados, o endereço de alertas por e-mail, análises, cartas, respostas, tarefas de IA e candidaturas, com os arquivos enviados, as conexões da extensão e o script do Gmail. Saem também os eventos salvos e os privados, os lembretes, as agendas acompanhadas e o endereço de assinatura do calendário. Os registros de chamadas de IA ficam com a conta, sem o perfil, para o controle de gasto do mês. Excluir a conta remove perfis, sessões, consentimentos, notificações, chaves de fontes e de IA, registros de chamadas e trilha de auditoria, e depois apaga os arquivos do armazenamento.
- **Vagas e eventos públicos não pertencem a ninguém:** o que vem de uma fonte pública é guardado uma vez e serve a todos os perfis. O que é pessoal fica em tabelas do perfil: `OpportunityMatch`, para as vagas, e `EventMatch` e `SavedEvent`, para os eventos. O que a pessoa traz (link, cadastro à mão, agenda `.ics`, busca na web) leva `ownerProfileId` e só aparece naquele perfil.
- **Criptografia na aplicação:** contato, telefone, endereço, contato do responsável, segredo do autenticador, chaves de API das fontes e dos provedores de IA, respostas de formulários, e-mails de candidatura, o segredo do script de envio, os endereços de calendários `.ics`, o endereço de entrega de cada aparelho e o bot do Telegram são gravados criptografados (AES-256-GCM). O banco nunca vê esses valores em claro (ver [04](04-seguranca-e-lgpd.md)).
- **Datas sem fuso** (`@db.Date`) para nascimento, períodos e validades. A idade é sempre calculada, nunca armazenada.

## Modelos implementados

### Conta e acesso

| Modelo | Conteúdo | Observações |
| --- | --- | --- |
| `User` | E-mail, nome, hash Argon2id da senha, papel, 2FA (segredo criptografado, códigos de recuperação em hash), bloqueio, perfil ativo | `email` único; perfil ativo com `SetNull` |
| `Session` | Hash SHA-256 do token, expiração, último acesso, IP, navegador, 2FA pendente | O token em si nunca é gravado |
| `Consent` | Tipo, versão, data de concessão e de revogação, perfil (quando aplicável) | Política de privacidade, autorização do responsável e consentimentos por perfil (buscas automáticas de vagas e de eventos, alertas por e-mail, uso de IA, extensão do navegador, envio pelo Gmail e modo automático) |
| `AuditLog` | Ação, entidade, sujeito, metadados, IP, navegador, data | `userId` com `SetNull`; índices para histórico e limite de tentativas |
| `Notification` | Tipo, assunto, título, texto, link, leitura e a chave que evita repetir o mesmo fato | Índice por conta, leitura e data; `[userId, dedupeKey]` único |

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
| `ResumeVersion` | Número, rótulo, origem (instantâneo manual, exportação, personalização por IA), conteúdo congelado, hash, último download | `[resumeId, number]` único; o hash evita versões duplicadas. O último download diz se a pessoa já baixou aquela versão, seja qual for a origem |
| `Document` | Tipo, nome, MIME, tamanho, chave de armazenamento, notas | `storageKey` único; o arquivo fica criptografado no armazenamento |
| `StoredFile` | Chave de armazenamento, conteúdo cifrado (`bytea`), tamanho | Usado só pelo driver `database` (padrão na Vercel). Sem chave estrangeira: o serviço de documentos apaga o arquivo junto com o documento, o perfil ou a conta ([ADR 0008](adr/0008-arquivos-no-banco-na-hospedagem-gratuita.md)) |

### Vagas e buscas (Fase 2)

| Modelo | Conteúdo | Observações |
| --- | --- | --- |
| `SearchOperation` | Tipo (vagas ou eventos), nome, objetivo, situação (ativa, pausada), busca automática e intervalo, aviso de novidades, palavras-chave incluídas e excluídas, áreas, países incluídos e deixados de fora, cidades, modalidades, contratos, níveis, idiomas, salário mínimo, idade máxima da vaga, fontes, quadros de empresas, estado por fonte, última e próxima execução, reserva. Nas de eventos, também categorias, formatos, prazo em dias e só gratuitos | Pertence ao perfil. Índice `[status, autoRun, nextRunAt]` para o agendador achar as operações vencidas |
| `SearchRun` | Operação, gatilho (agendada, manual), situação (em andamento, concluída, parcial, falhou), início e fim, resultado de cada fonte (JSON), vagas compatíveis e novas | A manutenção guarda as 30 execuções mais recentes de cada operação |
| `SourceFeed` | Chave do feed (`remotive`, `greenhouse:stripe`, `sebrae:sp`, `luma:lisbon`), última tentativa e último sucesso, próxima leitura, reserva, situação, último erro, observação sobre o que a fonte não mostra, erros seguidos, número de itens e páginas sem evento (lojas do Sebrae) | Serve a vagas e a eventos. Também guarda três linhas de controle: `_agendador` (sinal de vida), `_manutencao` e `_openagenda` (conferência dos eventos salvos dessa fonte) |
| `Opportunity` | Fonte, identificador externo, URL da vaga e da página na fonte, título, empresa, local, países, alcance do trabalho remoto, modalidade, contrato, nível, escolaridade pedida (o mínimo e o máximo, cada um em andamento ou completo; vazia quando o anúncio não diz, [ADR 0031](adr/0031-escolaridade-da-vaga-e-paginas-do-iel.md)), categoria escrita pela fonte, área (uma das 18 ou "não identificada"; nula só enquanto a vaga não foi classificada), as palavras do título, das etiquetas, do lugar e da descrição para o filtro do banco ([ADR 0029](adr/0029-a-vaga-guarda-a-area-e-as-palavras.md)), idiomas, restrições, salário, descrição, patrocínio de visto, datas (publicação, expiração, primeira e última vez vista, encerramento), `dedupKey`, `contentHash`, `canonicalId`, `ownerProfileId` | Única por `[source, externalId]`. `canonicalId` aponta a primeira cópia da mesma vaga em outra fonte. `ownerProfileId` só existe nas vagas de canais privados, com exclusão em cascata junto com o perfil |
| `OpportunityMatch` | Perfil, vaga, situação (nova, salva, descartada), operações e canais que a encontraram, elegibilidade (resultado, motivos e chave da avaliação), texto da vaga colado pela pessoa (`adText`), última nota da IA, datas | Único por `[profileId, opportunityId]`. Excluir uma operação não apaga os resultados. O texto colado vale no lugar da descrição só neste perfil ([ADR 0033](adr/0033-a-pessoa-cola-o-texto-da-vaga.md)) |
| `SourceCredential` | Conta, fonte (Adzuna, Jooble, Himalayas ou Tavily), chave de API criptografada, limite diário e domínio (Jooble), última verificação | Único por `[userId, source]`. A chave nunca volta para o navegador |
| `SourceUsage` | Escopo (fonte e conta, fonte na instalação inteira ou endereço de alertas), dia UTC, número de requisições | Chave `[scope, day]`. Sustenta as cotas diárias. A manutenção apaga os dias com mais de 7 dias |
| `EmailAlertInbox` | Perfil, resumo SHA-256 do token, 4 últimos caracteres para identificação, contadores (e-mails recebidos, vagas encontradas, e-mails sem vagas), último recebimento, versão do script que mandou o último alerta | Um por perfil. O token em si nunca é gravado |

O agendador reserva feeds e operações com `FOR UPDATE SKIP LOCKED` e um prazo (`leaseUntil`), sem fila externa (ver [02 — Arquitetura](02-arquitetura.md#busca-e-agendador)).

### Inteligência artificial (Fase 3)

| Modelo | Conteúdo | Observações |
| --- | --- | --- |
| `AiCredential` | Conta, provedor, chave criptografada, ajustes não secretos (plano gratuito ou pago, modelo escolhido, Account ID da Cloudflare, endereço e contexto do servidor próprio, preço do modelo), última verificação e situação (válida, chave inválida, sem créditos, limite, erro), pausa (`disabledAt`) e até quando a cota está esgotada (`cooldownUntil`, com `cooldownModel` quando vale só para um modelo) | Único por `[userId, provider]`. A chave usa a chave de campos com o contexto `AiCredential:<conta>:<provedor>` e nunca volta para o navegador |
| `AiSettings` | Limite de gasto mensal em micro-dólares (padrão US$ 5; zero = só planos gratuitos), ordem dos provedores (`providerOrder`), rotas por tipo de tarefa, análise automática e limite diário | Um por conta |
| `AiTask` | Perfil, tipo (análise, currículo personalizado, carta, termos de busca, rascunho de resposta, respostas de um formulário, leitura de página de evento), situação (na fila, em andamento, concluída, falhou, cancelada), origem (manual ou automática), vaga, parâmetros, resultado, tentativas, próxima tentativa, reserva e erro | Índice `[status, nextAttemptAt]` para o agendador. A manutenção apaga as tarefas encerradas há 90 dias |
| `AiCall` | Tarefa, tipo, provedor, modelo pedido e modelos que responderam, situação, tipo de erro, tokens de entrada e saída, custo e reserva em micro-dólares, plano gratuito, tempo de resposta | Uma linha por chamada, inclusive as que falharam. Sustenta o limite do mês e a tela de consumo. Fica com a conta se o perfil for excluído (`SetNull`) e é apagada depois de 400 dias |
| `MatchAnalysis` | Vaga do perfil, nota de 0 a 100, recomendação, critérios ponderados com pontos e detalhes, requisitos com as evidências do perfil, motivos a favor e contra, o que a IA extraiu do anúncio, provedor e modelo | O `inputKey` resume os dados usados: se o perfil ou a vaga mudarem, a análise aparece como desatualizada. A última nota também fica em `OpportunityMatch` (`aiScore`, `aiRecommendation`, `aiAnalyzedAt`) para listar e ordenar |
| `CoverLetter` | Perfil, vaga (opcional), título, idioma, texto atual, texto gerado e relatório (provedor, modelo e frases retiradas pelo verificador) | O texto gerado pela IA fica guardado à parte do texto editado pela pessoa |
| `AnswerBankEntry` | Perfil, pergunta, resposta, idioma, origem (manual ou rascunho da IA), relatório e data da conferência (`reviewedAt`) | Respostas reaproveitáveis em formulários de candidatura. Sem `reviewedAt`, o rascunho nunca entra num formulário |

O currículo personalizado é um `Resume` do tipo personalizado, com `matchId` (a vaga) e `aiReport` (provedor, modelo e ajustes do verificador). O currículo principal nunca é alterado: a versão da vaga vira um currículo novo, com versão própria em `ResumeVersion`.

### Candidaturas (Fase 4)

| Modelo | Conteúdo | Observações |
| --- | --- | --- |
| `Application` | Perfil, vaga (`matchId`), etapa, origem (manual ou automática), cópia dos dados da vaga, endereço do formulário, canal (formulário, portal, e-mail), sistema, currículo e carta escolhidos, rascunho do e-mail (criptografado), observações, marcos (envio, resposta, entrevista), leitura das perguntas do formulário (quando foi e se há uma em curso) | Uma por vaga do perfil. Guarda uma cópia da vaga: se ela sair da fonte, o acompanhamento continua completo |
| `ApplicationAnswer` | Pergunta do formulário, tipo, opções, se é obrigatória, resposta (criptografada), origem (perfil, banco, IA, pessoa), situação e observação | Única por `[applicationId, key]`. Em pergunta sensível, só a pergunta é guardada |
| `ApplicationSubmission` | Meio (extensão, e-mail, por conta própria), situação (na fila, saindo, enviada, incerta, falhou, cancelada), quem aprovou, horário previsto, reserva, tentativas, erro, data, endereço, como o envio foi confirmado, currículo (título, idioma, versão e arquivo), carta (texto e arquivo), imagem, e-mail e respostas (criptografados) | O que foi aprovado e o que de fato saiu. Depois de enviado, o registro não muda |
| `ApplicationFile` | Tipo (currículo, carta, anexo, imagem), nome, MIME, tamanho, SHA-256, chave de armazenamento, origem (`sourceKey`) | O arquivo fica criptografado no mesmo armazenamento dos documentos e entra na cota da conta. O mesmo currículo enviado a várias vagas é guardado uma vez (`[profileId, sourceKey]`). A manutenção apaga os que nenhum envio usa |
| `ApplicationEvent` | Tipo, quem fez (pessoa, extensão, modo automático, Farol), etapa anterior e nova, frase curta | Histórico da candidatura, sem dados pessoais |
| `ApplicationReminder` | Tipo (acompanhamento, entrevista, tarefa), título, quando acontece, quando avisar, local, observações, aviso e conclusão | Índice `[notifiedAt, doneAt, remindAt]` para o agendador |
| `ApplicationSettings` | Limites (dia, semana, fonte, operação, intervalo, dias, horário, fuso, erros seguidos), pausa, envio pela extensão e modo automático com os critérios | Um por perfil. Sem linha, valem os padrões do código |
| `ExtensionConnection` | Nome do navegador, resumo SHA-256 do código, 4 últimos caracteres, versão da extensão, último uso | Até 5 por perfil. O código em si nunca é gravado |
| `EmailSender` | Endereço do script, segredo que assina os pedidos (criptografado), situação, último erro, cota restante, total enviado | Um por perfil |

### Eventos e calendário (Fase 5)

| Modelo | Conteúdo | Observações |
| --- | --- | --- |
| `Event` | Fonte, identificador externo, nome, descrição, link oficial, página na fonte, inscrição (link e prazo), chamada de palestras, início e fim, dia inteiro, fuso do local, formato, local, endereço, cidade, estado, país, coordenadas, gratuidade e preço, organizador, público, requisitos, idade mínima e máxima, idioma, categorias, situação (previsto, adiado, cancelado), vagas esgotadas, o que falta confirmar (`missing`), datas de coleta e de conferência | Único por `[source, externalId]`. `canonicalId` aponta a cópia de referência do mesmo evento em outra fonte. `seriesKey` une as datas do mesmo encontro. `ownerProfileId` só existe nos eventos privados, com exclusão em cascata junto com o perfil |
| `EventChange` | Tipo (cancelado, adiado, de volta ao normal, data, horário, lugar, formato, saiu da fonte, voltou), valor anterior e novo, quando foi notado | Histórico mostrado na página do evento |
| `EventMatch` | Perfil, evento, operações que o encontraram, primeira e última vez, visto e descartado | Único por `[profileId, eventId]`. Sempre aponta a cópia de referência |
| `SavedEvent` | Perfil, evento, situação (salvo, com interesse, inscrito, participou), observações, se os lembretes seguem o padrão do perfil | Único por `[profileId, eventId]`. É o que aparece no calendário. Enquanto alguém o tiver salvo, o evento não é apagado |
| `CalendarReminder` | Tipo (dias antes, minutos antes, prazo de inscrição ou data marcada), antecedência, quando avisar, quando avisou | Índice `[notifiedAt, remindAt]` para o agendador. É refeito quando a data do evento muda |
| `CalendarSettings` | Dias de antecedência do evento e do prazo, hora dos avisos, aviso de mudanças | Um por perfil. Sem linha, valem os padrões do código. O fuso é o mesmo dos limites de candidatura |
| `CalendarFeed` | Resumo SHA-256 do endereço de assinatura, 4 últimos caracteres, se inclui os compromissos das candidaturas, última leitura e total de leituras | Um por perfil. O endereço em si nunca é gravado |
| `EventAgenda` | Tipo (cidade do Luma, grupo do Meetup ou `.ics`), nome, chave do feed, endereço `.ics` criptografado e o site dele | Único por `[profileId, feedKey]`. Até 20 por perfil |
| `EventWebPage` | Página achada na busca na web: texto da busca, endereço, título, trecho, texto da página, situação e eventos encontrados nela | Única por `[profileId, url]`. Apagada depois de 14 dias (90 se a pessoa a descartou) |

Categorias e lugares ficam em colunas do próprio `Event`, como nas vagas. A lista de categorias está em `src/modules/events/categories.ts`.

### Inteligência de mercado (Fase 6)

| Modelo | Conteúdo | Observações |
| --- | --- | --- |
| `MarketDataset` | Conjunto de dados, data de publicação informada pela fonte, resumo do conteúdo, número de linhas, última leitura e última mudança | Uma linha por fonte. Se o resumo for igual ao da leitura anterior, nada é regravado. A agenda de leitura fica em `SourceFeed`, com a chave `market:<fonte>` |
| `MarketObservation` | Fonte, indicador, país (ou `EU` e `WW`), profissão, recorte, período, valor, moeda, tamanho da amostra e ressalva da fonte | Um número por linha, cerca de 14 mil no total (perto de 4 MB). Público: não pertence a nenhum perfil. A chave primária junta os seis primeiros campos. Os números de uma fonte são trocados de uma vez, numa transação |
| `MarketPreference` | Profissão das comparações e pesos do ranking | Um por perfil. Sem linha, valem os padrões do código |
| `MarketReport` | Tipo (países ou profissão), título, escolhas, números do dia com as fontes, leitura por IA já conferida e a data dela | Até 50 por perfil. Os números não mudam depois de criados |

O período é um texto que ordena corretamente: `2025`, `2026-Q3`, `2026-11` ou `2026-W51`. A nota dos países não é gravada: é calculada na hora, com o perfil como ele está. Num relatório, ela fica guardada como estava no dia.

### Avisos fora do Farol (Fase 7)

| Modelo | Conteúdo | Observações |
| --- | --- | --- |
| `NoticeSettings` | Canais de cada assunto, modo do e-mail (resumo ou na hora), horário do resumo, relatório diário, horário de silêncio, fuso, modo discreto e o perfil cujo Gmail envia | Um por conta. Sem linha, valem os padrões do código. O que a pessoa não mudou segue o padrão do assunto |
| `ProfileNotices` | Canais de cada assunto para um perfil | Só existe se a pessoa quis escolhas próprias para ele |
| `PushDevice` | Nome do aparelho, serviço de entrega, endereço e chaves criptografados, último aviso e último erro | Único pelo resumo SHA-256 do endereço. Até 20 por conta |
| `TelegramLink` | Bot, token e conversa criptografados, código do link (só o resumo) e situação | Um por conta |
| `NoticeDelivery` | Aviso, canal, se vai no resumo, quando pode sair, situação, tentativas e erro | Único por `[notificationId, channel]`. É a fila de entrega. Sai junto com o aviso |
| `PlatformSecret` | Segredos que a própria instalação cria, criptografados, com validade | Hoje, a chave que identifica os avisos no navegador e a identificação já assinada para cada serviço. Não pertence a nenhuma conta |

`SearchOperation.notifyOutside` diz se os avisos de uma operação também saem do Farol.

### Agendas conectadas (Fase 7)

| Modelo | Conteúdo | Observações |
| --- | --- | --- |
| `OAuthApp` | Aplicativo de login que a pessoa cadastrou no Google ou na Microsoft: identificador e segredo criptografado | Único por `[profileId, provider]`. Sem linha, vale o da instalação, se houver |
| `OAuthGrant` | Autorização dada pela pessoa: aplicativo que a recebeu, permissão, tokens criptografados, validade e situação | Único por `[profileId, provider, purpose]`. Cada autorização serve a um uso só: o calendário (`calendar`) ou as respostas por e-mail (`mailbox`) |
| `CalendarSync` | Calendário criado pelo Farol na conta, opções (lembretes e candidaturas), impressão do que já foi conferido, próxima gravação, falhas e se a pessoa o apagou | Um por autorização, com exclusão em cascata |
| `CalendarEntry` | Compromisso gravado: identificador do `.ics`, o do serviço, situação (à espera, gravado, recusado ou apagado pela pessoa) e impressão do conteúdo | Chave `[syncId, uid]`. Nasce antes do pedido, para uma resposta perdida não virar um compromisso repetido |
| `ReplyMailbox` | Caixa ligada para reconhecer respostas: no Gmail, o resumo SHA-256 do token do script; no Outlook, a autorização, até onde já leu, próxima leitura e falhas. Guarda também o último contato e quantas mensagens foram conferidas e reconhecidas | Única por `[profileId, provider]` |
| `CompanyReply` | Mensagem reconhecida ou colada: tipo, remetente, assunto e trecho criptografados, motivos da ligação, alertas, candidaturas possíveis, data da entrevista lida no texto e situação (à espera, confirmada ou descartada) | Única por `[profileId, messageKey]`, uma impressão da mensagem. Descartada, perde o conteúdo e sai em 60 dias; sem conferência, sai em 90 |

### Unicidade e índices

- Únicos: `User.email`, `Nationality[profileId, countryCode]`, `Skill[profileId, name]`, `LanguageSkill[profileId, language]`, `ResumeVersion[resumeId, number]`, `Document.storageKey`, `Opportunity[source, externalId]`, `OpportunityMatch[profileId, opportunityId]`, `SourceCredential[userId, source]`, `AiCredential[userId, provider]`, `EmailAlertInbox.profileId`, `EmailAlertInbox.tokenHash`, `Application.matchId`, `ApplicationAnswer[applicationId, key]`, `ApplicationFile[profileId, sourceKey]`, `ApplicationFile.storageKey`, `ExtensionConnection.tokenHash`, `Event[source, externalId]`, `EventMatch[profileId, eventId]`, `SavedEvent[profileId, eventId]`, `EventAgenda[profileId, feedKey]`, `EventWebPage[profileId, url]`, `CalendarFeed.profileId`, `CalendarFeed.tokenHash`, `Notification[userId, dedupeKey]`, `PushDevice.endpointHash`, `NoticeDelivery[notificationId, channel]`, `OAuthApp[profileId, provider]`, `OAuthGrant[profileId, provider, purpose]`, `ReplyMailbox[profileId, provider]`, `ReplyMailbox.tokenHash` e `CompanyReply[profileId, messageKey]`.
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
| OpportunityMatches | Implementada como `OpportunityMatch`, com a elegibilidade, e `MatchAnalysis`, com a nota explicável, as lacunas e as evidências (Fase 3) |
| Applications, ApplicationDocuments, ApplicationHistory | Implementadas como `Application`, `ApplicationSubmission` com `ApplicationFile` (o que foi enviado) e `ApplicationEvent` (Fase 4). Extras: `ApplicationAnswer`, `ApplicationReminder`, `ApplicationSettings`, `ExtensionConnection` e `EmailSender` |
| Events, EventCategories, EventLocations, SavedEvents, CalendarReminders | Implementadas como `Event` (categorias e lugar são colunas), `SavedEvent` e `CalendarReminder` (Fase 5). Extras: `EventChange`, `EventMatch`, `EventAgenda`, `EventWebPage`, `CalendarSettings` e `CalendarFeed` |
| AIProviders, AIUsage | Implementadas como `AiCredential`, `AiSettings`, `AiTask` e `AiCall` (Fase 3). Extras: `CoverLetter` e `AnswerBankEntry` |
| Extras da Fase 6 | `MarketDataset`, `MarketObservation`, `MarketPreference` e `MarketReport`, para a inteligência de mercado, que não estava na lista de entidades sugeridas |
| Integrations | Fontes de vagas: `SourceCredential` e `EmailAlertInbox` (Fase 2). Extensão do navegador e envio pelo Gmail: `ExtensionConnection` e `EmailSender` (Fase 4). Busca na web e calendários: `SourceCredential`, `EventAgenda` e `CalendarFeed` (Fase 5). Google Agenda e Outlook: `OAuthApp`, `OAuthGrant` e `CalendarSync` (Fase 7). Respostas das empresas por e-mail: `ReplyMailbox` e `CompanyReply` (Fase 7) |
