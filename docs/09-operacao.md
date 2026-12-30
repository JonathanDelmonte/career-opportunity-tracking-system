# 09 — Operação

## Requisitos

- Node.js 22. O `package.json` fixa a versão 22.x, que também é usada na Vercel.
- PostgreSQL 14 ou mais recente (local, Docker, Neon, Supabase...).
- Um lugar seguro para guardar a chave mestra, como um gerenciador de senhas, fora do servidor.

## Variáveis de ambiente

| Variável | Obrigatória | Descrição |
| --- | --- | --- |
| `DATABASE_URL` | Sim | Conexão com o PostgreSQL usada pela aplicação. Na Neon, é a conexão com pooler |
| `DATABASE_URL_UNPOOLED` | Não | Conexão direta, usada pelas migrações quando existe. A integração da Neon com a Vercel cria esta variável |
| `MASTER_KEY` | Sim | 32 bytes em base64 (`npm run keys:generate`). Sem ela, os dados criptografados ficam irrecuperáveis |
| `MASTER_KEY_PREVIOUS` | Só durante a rotação | A chave anterior, enquanto `keys:rotate` recriptografa os dados |
| `APP_URL` | Sim, em servidor próprio | URL pública com `https://`. Na Vercel, se ficar vazia, vem do domínio de produção do projeto |
| `INVITE_CODE` | Recomendada em endereço público | Código de convite com 12 caracteres ou mais. Com ele, toda conta criada pela página de cadastro precisa do código, inclusive a primeira |
| `ALLOW_REGISTRATION` | Não (padrão `false`) | Com `true` e sem `INVITE_CODE`, qualquer pessoa cria conta. Com `false` e sem convite, só a primeira conta pode se cadastrar pela interface, e só fora de produção. As demais são criadas por `user:create` |
| `CRON_SECRET` | Para as buscas automáticas | Segredo do agendador, com 16 caracteres ou mais (`npm run keys:generate` gera um). Quem chama `/api/v1/tarefas/busca` precisa enviá-lo em `Authorization: Bearer`. Sem ele, a rota responde 503 e as buscas automáticas não rodam; o botão Buscar agora continua funcionando |
| `AI_ANTHROPIC_BASE_URL`, `AI_OPENAI_BASE_URL`, `AI_GROQ_BASE_URL`, `AI_OPENROUTER_BASE_URL`, `AI_CLOUDFLARE_BASE_URL`, `AI_VERCEL_BASE_URL` | Não | Endereço alternativo da API de cada provedor de IA, como um proxy da empresa ou um servidor de testes. Vazio usa o endereço oficial. As chaves de IA não ficam no ambiente: cada conta cadastra as suas em Configurações › Provedores de IA |
| `AI_LOCAL_HOSTS` | Só para um modelo local | Endereços internos, com porta e separados por vírgula, que o Farol pode chamar quando alguém cadastra um servidor próprio de IA (ex.: `localhost:11434`). Ver [Modelo local de IA](#modelo-local-de-ia) |
| `GITHUB_TOKEN` | Não | Token do GitHub só com leitura de repositórios públicos. Aumenta o limite de leitura das comunidades de vagas (ver [Buscas automáticas](#buscas-automáticas)) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET` | Não | Um aplicativo de login para todas as contas da instalação, usado no Google Agenda e no Outlook. Sem eles, cada pessoa cadastra o seu na tela (ver [Eventos e calendário](#eventos-e-calendário)) |
| `GOOGLE_API_URL`, `MICROSOFT_API_URL`, `TELEGRAM_API_URL`, `PUSH_EXTRA_ORIGIN` | Não | Servidores de teste, ou próprios, no lugar do Google, da Microsoft, do Telegram e dos serviços de entrega de avisos. Vazios usam os oficiais |
| `STORAGE_DRIVER` | Não | `local` (disco) ou `database` (tabela `StoredFile`). Padrão: `database` na Vercel, `local` nos demais casos |
| `STORAGE_DIR` | Não (padrão `./storage`) | Pasta dos arquivos criptografados no driver `local`. Precisa ser persistente e entrar no backup |
| `SESSION_TTL_DAYS` | Não (padrão 30) | Duração da sessão, de 1 a 90 dias, renovada com o uso |
| `LOG_LEVEL` | Não (padrão `info`) | `fatal`, `error`, `warn`, `info`, `debug`, `trace` ou `silent` |
| `TEST_DATABASE_URL` | Só nos testes | Banco exclusivo de testes; o nome precisa conter "test" |

O `.env` nunca é versionado. Use `.env.example` como modelo.

## Primeira instalação

```bash
npm install
cp .env.example .env
npm run keys:generate
```

Cole a `MASTER_KEY` gerada no `.env`, ajuste `DATABASE_URL` e aplique as migrações:

```bash
npm run db:deploy
npm run build
npm start
```

A primeira conta cadastrada em `/cadastro` vira administradora. Em produção, isso exige `INVITE_CODE`; sem ele, crie a primeira conta com `npm run user:create`. Ao entrar pela primeira vez, cada pessoa aceita a política de privacidade.

## Vercel e Neon

O passo a passo completo está em [10 — Implantação gratuita](10-implantacao-gratuita.md). Em resumo:

- O `vercel.json` usa `npm run vercel-build`, que confere `DATABASE_URL`, `MASTER_KEY` e `INVITE_CODE`, aplica as migrações só nos deploys de produção e depois executa `next build`. Banco dormindo ou ocupado com outra migração não derruba o build: o script espera e tenta até quatro vezes.
- Os arquivos ficam no banco (driver `database`), com até 4 MB por arquivo e 100 MB por conta.
- As funções rodam em São Paulo (`gru1`). Mantenha o banco na mesma região.

## Contas

Criar uma conta (com o cadastro fechado):

```bash
npm run user:create -- --email pessoa@exemplo.com --name "Nome Sobrenome"
```

A senha é pedida no terminal, sem eco, duas vezes. Para automação, use a variável `FAROL_NEW_PASSWORD`, apagada logo após a leitura. Acrescente `--admin` para criar outra conta administradora.

Redefinir o acesso de quem esqueceu a senha ou perdeu o autenticador:

```bash
npm run user:reset -- --email pessoa@exemplo.com --password
```

```bash
npm run user:reset -- --email pessoa@exemplo.com --disable-2fa
```

As duas opções podem ser combinadas. A redefinição desbloqueia a conta, encerra todas as sessões, fica registrada na auditoria (sem a senha) e gera uma notificação para a pessoa.

## Buscas automáticas

Uma **rodada** do agendador lê os feeds vencidos, cuida dos eventos (listas, agendas, conferência dos salvos e lembretes), executa as operações automáticas vencidas, cuida das candidaturas (lembretes, prazos, modo automático e e-mails aprovados), processa as tarefas de IA (novas tentativas e análises automáticas), lê as estatísticas de mercado que passaram do intervalo e, de hora em hora, faz a limpeza do banco (ver [02 — Arquitetura](02-arquitetura.md#busca-e-agendador)). Rodadas simultâneas não repetem trabalho.

- **Na Vercel:** o `vercel.json` agenda uma rodada a cada 30 minutos (`schedules` → `busca-de-vagas`), com `POST` e o `CRON_SECRET`. Basta cadastrar `CRON_SECRET` em Production e fazer um novo deploy (ver [10 — Implantação gratuita](10-implantacao-gratuita.md#7-buscas-automáticas)).
- **No computador:** com o servidor ligado (`npm run dev` ou `npm start`) e `CRON_SECRET` no `.env`, rode uma rodada:

  ```bash
  npm run search:tick
  ```

  Para chamar outro endereço:

  ```bash
  npm run search:tick -- --url https://seu-endereco.exemplo
  ```

  A resposta mostra os feeds lidos, o que foi feito nos eventos, as operações executadas, as que ficaram para a próxima rodada, as tarefas de IA processadas, o que foi feito nas candidaturas e as fontes de mercado lidas e os avisos entregues, sem dados pessoais.
- **Em servidor próprio:** agende o mesmo comando no `cron` do sistema, a cada 30 minutos.
- **Outros agendadores:** GitHub Actions e cron-job.org podem chamar o endereço com o mesmo segredo (ver [10 — Implantação gratuita](10-implantacao-gratuita.md#outros-agendadores)).

**Como saber se está funcionando:** em Configurações › Integrações, o painel **Busca automática** mostra a última rodada e avisa quando ficaram operações para a rodada seguinte. Na lista de fontes, cada feed mostra a última leitura, o número de vagas ou de eventos e o último erro. Cada operação mostra o histórico das execuções, com o resultado de cada fonte. Na mesma tela, cada fonte mostra a última leitura, quantas vagas trouxe, em quantas das últimas buscas respondeu e o erro atual, se houver.

**Cotas das fontes:** a Remotive permite no máximo 4 leituras por dia para a instalação inteira. Adzuna, Jooble e Himalayas têm tetos diários por conta, ajustáveis em Configurações › Integrações. Jobicy e JobTech têm um teto diário para a instalação inteira (ver [06 — Fontes e integrações](06-fontes-e-integracoes.md#vagas-fontes-conectadas-fases-2-e-7)). Quando uma cota acaba, a fonte aparece como "Limite atingido" até a virada do dia em UTC. Se a própria fonte pedir para esperar, o Farol espera até a hora que ela disser.

**GitHub:** sem configuração, as comunidades são lidas com o limite de 60 consultas por hora do endereço do servidor, que na Vercel é dividido com outros projetos. Se a fonte aparecer com "limite de consultas" com frequência, crie um token em [github.com/settings/personal-access-tokens](https://github.com/settings/personal-access-tokens), só com leitura de repositórios públicos, e coloque em `GITHUB_TOKEN`.

## Inteligência artificial

- **Sem configuração no servidor:** cada conta cadastra as próprias chaves em Configurações › Provedores de IA, e elas ficam criptografadas no banco com a `MASTER_KEY`. Só um modelo na mesma máquina ou rede precisa de uma variável de ambiente (ver [abaixo](#modelo-local-de-ia)).
- **Execução:** a tarefa roda logo depois do pedido, em segundo plano. Na Vercel, dentro do tempo máximo da função (300 segundos nas páginas que pedem IA); em servidor próprio, por até 15 minutos. Se nenhum provedor puder atender, ela volta para a fila. As rodadas do agendador tentam de novo, e também criam as análises automáticas quando a conta as liga. Sem `CRON_SECRET`, uma tarefa que voltou para a fila só roda de novo quando a pessoa clica em **Tentar de novo**.
- **Consumo:** Configurações › Provedores de IA › Ver chamadas mostra o gasto do mês, por modelo e por tarefa, e cada chamada com tokens, custo e situação.
- **Limite de gasto:** vale por conta e por mês (UTC). Ao atingir o limite, a conta recebe uma notificação e as tarefas pagas param até o mês virar ou o limite subir.
- **Chave recusada:** quando o provedor recusa a chave, ela fica marcada como inválida e sai das rotas. Basta abrir **Ajustar** no mesmo provedor e colar uma chave nova.
- **Cota esgotada:** a tela mostra até quando o provedor fica de fora. As tarefas seguem com o próximo ou esperam até dois dias na fila. Para não esperar, cadastre outro provedor: ele retoma o que está parado.
- **Limpeza:** a manutenção de hora em hora fecha chamadas e tarefas presas, apaga tarefas encerradas há 90 dias e registros de chamadas com mais de 400 dias.

### Modelo local de IA

Serve para quem roda o Farol no próprio computador ou na mesma rede do modelo. Exemplo com o [Ollama](https://ollama.com/download):

1. Baixe um modelo de 7 bilhões de parâmetros ou mais. Os maiores respondem melhor e pedem mais memória:

   ```bash
   ollama pull qwen3:14b
   ```

2. Aumente o contexto com que os modelos são carregados, definindo a variável `OLLAMA_CONTEXT_LENGTH` com `16000` ou mais, e reinicie o Ollama. A [documentação dele](https://docs.ollama.com/faq) mostra como definir variáveis em cada sistema.
3. No `.env` do Farol, libere o endereço e reinicie o servidor:

   ```dotenv
   AI_LOCAL_HOSTS="localhost:11434"
   ```

4. Em Configurações › Provedores de IA, abra **Modelo local ou outro servidor**, informe `localhost:11434`, escolha o modelo e salve. O Farol faz um pedido de teste, que pode demorar enquanto o modelo é carregado.

No [LM Studio](https://lmstudio.ai/docs/developer/openai-compat), o endereço padrão é `localhost:1234`, e o contexto é escolhido ao carregar o modelo.

**Cuidados:** libere só o endereço do modelo, porque qualquer conta da instalação passa a poder chamá-lo. Não exponha a porta do Ollama na internet: ele não pede chave.

## Candidaturas

- **Sem configuração no servidor:** a extensão, o Gmail e os limites são ligados por perfil, nas telas de Configurações. Só `APP_URL` importa: ela vai dentro do pacote da extensão. Se o endereço do Farol mudar, baixe o pacote de novo e conecte cada navegador outra vez.
- **Sem agendador** (`CRON_SECRET` vazio): o e-mail que não pôde sair na hora da aprovação fica na fila, os lembretes não avisam e o modo automático não roda. O preenchimento pela extensão funciona normalmente.
- **Respostas das empresas:** ligadas por perfil, sem configuração no servidor. `APP_URL` vai dentro do script do Gmail: se o endereço do Farol mudar, gere outro script. O Outlook usa o mesmo aplicativo de login das [agendas conectadas](#eventos-e-calendário), com a permissão de leitura do e-mail pedida à parte. Sem agendador, o script do Gmail continua funcionando, e o Outlook só é lido pelo botão **Ler agora**.
- **Horário dos e-mails:** um e-mail aprovado sai na hora, se couber nos limites. Se não couber, sai na primeira rodada depois do horário previsto, com até cerca de 30 minutos de atraso.
- **Pausas:** depois de três erros seguidos (ajustável), os envios do perfil param e a pessoa recebe uma notificação. Ela retoma em Candidaturas ou em Configurações › Limites de automação.
- **Envio incerto:** quando não dá para saber se a candidatura saiu, ela espera a pessoa responder na tela ou no painel da extensão. Até lá, a mesma candidatura não é aprovada nem enviada de novo.
- **Nova versão da extensão:** o número fica em `extension/manifest.json` e precisa subir a cada mudança: a extensão não vem da loja e não se atualiza sozinha. A página da extensão, a lista de Integrações e o próprio painel avisam quem está com uma versão antiga. Para atualizar, a pessoa baixa o pacote, substitui a pasta e clica em **Recarregar** na página de extensões.
- **Limpeza:** a manutenção de hora em hora apaga os arquivos que nenhuma candidatura usa.

## Eventos e calendário

- **Sem configuração no servidor:** as fontes de eventos funcionam sem chave. A busca na web é opcional: cada conta cadastra a chave da Tavily em Configurações › Integrações.
- **`APP_URL`:** vai dentro do endereço de assinatura do calendário, dos links do arquivo `.ics` e do endereço de retorno do login no Google e na Microsoft. O Google Agenda e o Outlook só leem um Farol publicado, em `https://`. Se o endereço do Farol mudar, a pessoa cria a assinatura de novo em cada calendário e troca o endereço de retorno no aplicativo de login.
- **Agendas conectadas:** cada perfil cadastra o próprio aplicativo de login, na tela. Quem hospeda o Farol para outras pessoas pode definir um só para todas, em `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` e `MICROSOFT_CLIENT_ID`/`MICROSOFT_CLIENT_SECRET`. No Google, um aplicativo para outras contas não pode usar o modo pessoal: em teste, cada conexão vale 7 dias, e publicá-lo pode exigir a [verificação do Google](https://support.google.com/cloud/answer/13464323).
- **Frequência:** as listas e as lojas do Sebrae são lidas uma vez por dia; o Luma, o Meetup e o OpenAgenda, a cada 12 horas; os calendários `.ics`, a cada 6 horas. A primeira busca num estado com muitos eventos do Sebrae pode levar algumas rodadas para ler todas as páginas. A tela mostra quais fontes ainda estão sendo lidas.
- **Sem agendador** (`CRON_SECRET` vazio): os lembretes e os avisos de mudança não saem, as agendas que a pessoa acompanha só são relidas com o botão **Ler agora**, as operações de eventos não rodam sozinhas e as agendas conectadas só recebem o que a pessoa muda no Farol. A busca, o calendário e a assinatura funcionam normalmente.
- **Horário dos lembretes:** o aviso sai na rodada mais próxima da hora marcada, até 15 minutos antes ou cerca de 30 minutos depois.
- **Fonte indisponível:** o motivo aparece em Configurações › Integrações e no histórico da operação. Os eventos já guardados continuam na busca, com a data da última conferência.
- **Limpeza:** a manutenção de hora em hora apaga os eventos que ninguém salvou, 60 dias depois de acontecerem, os públicos que ninguém procura há 30 dias e as páginas da web depois de 14 dias. O que alguém salvou fica.

## Inteligência de mercado

- **Sem configuração no servidor:** as fontes são abertas e não pedem chave.
- **Primeira vez:** as fontes são lidas na primeira rodada do agendador ou quando alguém abre a página, o que vier antes. Nos testes, levou 12 segundos. A tela se atualiza sozinha.
- **Frequência:** de uma vez por semana (Indeed) a uma vez a cada 60 dias (IBGE). A tabela completa está em [06](06-fontes-e-integracoes.md#fontes-lidas-pelo-farol). As contas sobre as vagas do Farol são refeitas a cada três dias, e o resultado de cada semana fica guardado por até dois anos.
- **Fonte indisponível:** em Inteligência › Mercado de trabalho › **Fontes e método**, cada fonte mostra a última leitura e o motivo da falha. Os números anteriores continuam valendo. A nova tentativa espera de uma hora a um dia.
- **Sem agendador** (`CRON_SECRET` vazio): as fontes vencidas são lidas quando alguém abre uma página de mercado.
- **Resumos em arquivo:** cinco fontes acompanham o projeto e só mudam com ele. Refaça uma vez por ano, de preferência em dezembro, quando as edições do ano já saíram:

  ```bash
  npm run market:snapshots
  ```

  Confira a diferença antes de versionar. Quando uma fonte publica a edição do ano em outro endereço, ele precisa ser trocado em `scripts/market/sources.ts`. Origem e licença de cada arquivo estão em `src/modules/market/snapshots/README.md`.
- **Regras para estrangeiros e imposto do Brasil:** são mantidos à mão em `src/modules/market/foreigners.ts` e `src/modules/market/tax.ts`. Os salários mínimos dos vistos mudam em geral em janeiro, e as tabelas do INSS e do Imposto de Renda também. Ao atualizar, mude a data de conferência (`FOREIGNERS_CHECKED`).

## Avisos fora do Farol

- **Sem configuração no servidor:** a chave que identifica os avisos no navegador é criada na primeira vez e fica criptografada no banco. Cada pessoa liga os próprios canais em Configurações › Avisos fora do Farol.
- **`APP_URL`:** vai dentro dos avisos do Telegram e do e-mail, e os avisos no celular pedem `https://` (o `localhost` funciona para testar). Se o endereço do Farol mudar, cada aparelho precisa ser ligado de novo.
- **Quando sai:** logo depois do que gerou o aviso. O que falha tenta de novo três vezes, nas rodadas do agendador. Sem `CRON_SECRET`, não há nova tentativa, nem resumo diário, nem fim do horário de silêncio.
- **Um canal que parou:** a pessoa recebe um aviso dentro do Farol, e a tela mostra o motivo. Um aparelho que o navegador esqueceu sai da lista sozinho.
- **Perda da `MASTER_KEY`:** os aparelhos e o bot param. Apague as linhas de `PlatformSecret`, e cada pessoa liga os canais de novo.

## Rotação da chave mestra

1. Gere uma chave nova com `npm run keys:generate`.
2. No `.env`, coloque a chave atual em `MASTER_KEY_PREVIOUS` e a nova em `MASTER_KEY`. Reinicie a aplicação: os dados antigos continuam legíveis.
3. Veja o que falta recriptografar, sem gravar nada:

   ```bash
   npm run keys:rotate -- --dry-run
   ```

4. Recriptografe os dados pessoais, os segredos do autenticador, as chaves de API (das fontes, da busca na web e dos provedores de IA), os endereços das agendas `.ics`, as respostas e os e-mails das candidaturas, os segredos do envio pelo Gmail, as mensagens das empresas, os canais dos avisos e os arquivos:

   ```bash
   npm run keys:rotate
   ```

5. Com o relatório sem pendências, remova `MASTER_KEY_PREVIOUS` e reinicie.

Na Vercel, as trocas dos passos 2 e 5 são feitas em **Settings → Environment Variables**, seguidas de **Redeploy**. O `keys:rotate` roda no seu computador, com um `.env` que aponte para o banco da Neon e tenha as duas chaves.

Os códigos de recuperação do 2FA não dependem da chave mestra. Se o relatório apontar contas com códigos no formato antigo, essas pessoas devem gerar códigos novos (desativar e reativar o 2FA) antes do passo 5.

## Backups

Um backup completo tem três partes, guardadas em lugares diferentes:

1. **Banco:**

   ```bash
   pg_dump --format=custom --file=farol-AAAA-MM-DD.dump "$DATABASE_URL"
   ```

   Na Neon, use a conexão direta (`DATABASE_URL_UNPOOLED`).

2. **Arquivos:** no driver `local`, uma cópia da pasta `STORAGE_DIR`. No driver `database`, os arquivos já estão no dump do banco. Em ambos os casos, eles já estão criptografados.
3. **Chave mestra:** guardada separada dos backups. Banco e arquivos sem a chave não revelam os dados criptografados; a chave sem eles não tem utilidade.

Teste a restauração periodicamente:

```bash
pg_restore --clean --if-exists --dbname="$DATABASE_URL" farol-AAAA-MM-DD.dump
```

Depois, no driver `local`, restaure a pasta de arquivos. Use sempre a mesma `MASTER_KEY`.

Cada pessoa também pode baixar os próprios dados em Configurações → Privacidade (JSON `farol-export/1`).

## Saúde e registros

- `GET /api/health` devolve `200` com `{"status":"ok","database":"ok"}`. Se o banco estiver inacessível, devolve `503`. Serve para o monitoramento da hospedagem.
- Os registros saem em JSON na saída padrão (pino). Use `LOG_LEVEL=warn` em produção para reduzir o volume.

## Testes e verificações

| Comando | O que faz |
| --- | --- |
| `npm test` | Testes unitários (criptografia, datas, elegibilidade, TOTP, importação de currículo por regras e com IA, conectores com respostas reais gravadas, classificação das vagas, leitura dos alertas por e-mail, adaptadores de IA, com a conferência de um servidor próprio, nota da análise de compatibilidade, verificador de fidelidade, comparação de currículos, perguntas de formulários, reconhecimento do endereço de candidatura, script de envio, limites, leitura da busca de eventos em português, categorias, lugares, fontes de eventos, calendários `.ics`, lembretes, fontes de mercado, imposto, ranking de países e conferência da leitura por IA...) |
| `npm run test:integration` | Testes de integração com PostgreSQL de verdade (contas, cadastro com convite, perfis, documentos nos dois drivers de armazenamento, exportações, rotação de chaves, operações e agendador, consentimentos, alertas por e-mail, registro por link, tarefas de IA com fila, rotas, ordem, pausa, cotas e limite de gasto, candidaturas com aprovação, limites, e-mail, extensão e modo automático, eventos com fontes, mudanças, lembretes, agendas, busca na web e assinatura, números de mercado, comparações e relatórios, e isolamento entre contas e perfis) |
| `npm run test:extension` | O leitor de formulários da extensão (`extension/page.js`) num Chromium de verdade, sobre formulários de exemplo (`tests/extension/forms`), e o desenho do painel (`extension/view.js`). Precisa do Playwright, que não é dependência do projeto: `npm install -g playwright` e `npx playwright install chromium`. Sem ele, o comando só avisa |
| `npm run test:e2e` | Testes de tela: um navegador de verdade usando o Farol compilado, no tamanho de computador e no de celular. Ver [Testes de tela](#testes-de-tela) |
| `npm run test:all` | Os testes unitários e os de integração |
| `npm run typecheck` | Verificação de tipos |
| `npm run lint` | ESLint |
| `npm run build` | Build de produção |

Os testes de integração apagam todas as tabelas antes de cada caso. Por isso só rodam num banco cujo nome contém "test". Crie um banco exclusivo, por exemplo:

```bash
createdb farol_test
```

Aponte para ele com `TEST_DATABASE_URL`. As migrações são aplicadas automaticamente antes dos testes. Os testes não acessam a internet: as fontes respondem com os arquivos gravados em `tests/fixtures/sources`, `tests/fixtures/events` e `tests/fixtures/market`, e os provedores de IA, a Tavily e o Google, com respostas simuladas. Nenhum teste chama uma IA, envia um e-mail nem se candidata a uma vaga de verdade.

### Testes de tela

Um Chromium de verdade abre o Farol compilado e faz o que a pessoa faria: clica, digita, baixa arquivos, usa o celular. Rode antes de publicar uma mudança nas telas.

```bash
npm run test:e2e
```

Precisa de duas coisas, uma vez só:

- **o PostgreSQL dos testes de integração.** O usuário do banco também precisa poder criar bancos: `ALTER ROLE farol CREATEDB;`, como administrador do PostgreSQL;
- **o Playwright,** instalado fora do projeto: `npm install -g playwright` e `npx playwright install chromium`.

| Opção, depois de `--` | O que faz |
| --- | --- |
| `eventos menor` | Só os roteiros com estes nomes, ou com estes pedaços de nome |
| `--celular` ou `--computador` | Só um dos tamanhos |
| `--fotos` | Guarda uma imagem de cada tela |
| `--raias=2` | Quantos roteiros ao mesmo tempo. O padrão depende do processador |

Por exemplo, só os roteiros de eventos, no tamanho de celular:

```bash
npm run test:e2e -- eventos --celular
```

**O que acontece em cada execução:**

1. O comando compila o Farol, se o código mudou desde o último build. O build fica em `.next`, o mesmo do `npm run build`.
2. Cria um banco do zero, aplica as migrações e monta um mundo fictício: duas contas, sendo uma de uma pessoa menor de idade, com vagas, candidaturas, eventos e números de mercado.
3. Cada roteiro recebe uma cópia desse banco, um servidor só dele e serviços de mentira. Por isso, um roteiro não atrapalha o outro, e a ordem não importa.
4. No fim, apaga os bancos que criou, mesmo se você parar com Ctrl+C. Todos começam com `farol_test_e2e`; nenhum outro é tocado.

Tudo leva de oito a nove minutos num computador de 4 núcleos. Com `--raias=6`, cai para uns cinco e meio, mas ocupa até 6 GB de memória. Se der meia-noite em Brasília no meio, os dados fictícios ficam um dia atrás, e alguns roteiros falham: o comando avisa, e basta rodar de novo.

**Nada sai para a internet.** Google, Microsoft, Telegram, avisos do celular, provedores de IA e as fontes de vagas, eventos e mercado são imitados por `tests/e2e/services.ts`, com respostas gravadas. Um endereço sem resposta gravada faz o roteiro falhar. As chaves do seu `.env` não chegam aos testes.

**Um passo falha** se o que se espera não aparecer, se o navegador reclamar no console, se uma resposta vier com erro ou se a tela passar da largura do aparelho. As imagens da falha e os registros ficam em `test-results/e2e/<roteiro>-<tamanho>`.

**Para criar um roteiro,** acrescente um arquivo em `tests/e2e/scenarios`. O nome do arquivo é o nome do roteiro, e o que ele pode exportar está em `tests/e2e/run.mjs`. O mundo fictício fica em `tests/e2e/world`, e as páginas da internet gravada, em `tests/e2e/web.ts`. Escreva as datas em relação a hoje, com as funções de `tests/e2e/dates.ts`: uma data fixa passa neste mês e quebra no outro.

Esses testes não substituem um uso real: não provam que o Google, a Microsoft, o Telegram ou um provedor de IA de verdade responde como o serviço de mentira.

## Lista de verificação para implantar

- [ ] `NODE_ENV=production` e `APP_URL` com `https://` (na Vercel, os dois são automáticos).
- [ ] `MASTER_KEY` gerada só para este ambiente e guardada fora do servidor.
- [ ] Cadastro controlado: `INVITE_CODE` para as primeiras contas, ou contas criadas com `user:create`. `ALLOW_REGISTRATION=false`, a não ser que o cadastro aberto seja intencional.
- [ ] `npm run db:deploy` executado depois de cada atualização (na Vercel, o build de produção faz isso).
- [ ] Armazenamento persistente: pasta em disco que sobrevive a reinícios (driver `local`) ou o próprio banco (driver `database`).
- [ ] HTTPS ativo, porque o cookie de sessão exige conexão segura em produção.
- [ ] Backup automático do banco e dos arquivos, com um teste de restauração.
- [ ] Monitoramento de `/api/health`.
- [ ] `CRON_SECRET` definido só em produção e uma rodada do agendador visível em Configurações › Integrações depois do deploy.
- [ ] Para usar IA: um provedor cadastrado em Configurações › Provedores de IA (Groq e Cloudflare têm plano gratuito, e um cobre o outro), o limite do mês conferido e a autorização de IA dada em cada perfil que vai usar.
- [ ] Para candidaturas: a extensão conectada em cada navegador, o Gmail conectado (se for usar) e os limites conferidos em Configurações › Limites de automação.
- [ ] Para eventos: o fuso horário de cada perfil conferido em Eventos › Calendário › Lembretes e assinatura e, se for usar, a chave da Tavily e a assinatura do calendário, criada a partir do Farol publicado.
- [ ] Para a inteligência de mercado: em Fontes e método, as 23 fontes com uma leitura recente, e os idiomas e as nacionalidades de cada perfil preenchidos, porque a nota dos países depende deles.
