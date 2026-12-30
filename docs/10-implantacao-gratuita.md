# 10 — Implantação gratuita (Vercel + Neon)

Este guia publica o Farol sem custo, para uso pessoal: a aplicação fica na **Vercel** (plano Hobby) e o banco na **Neon** (plano Free), contratada pela própria Vercel. Os arquivos (documentos e currículos importados) ficam no próprio banco, criptografados. Não é preciso outro serviço.

O plano Hobby da Vercel é **só para uso pessoal e não comercial**. Para vender o Farol, veja os cenários B e C em [07 — Custos](07-custos.md).

## O que o projeto já faz sozinho

- **Build:** o `vercel.json` manda usar `npm run vercel-build` ([scripts/vercel-build.mjs](../scripts/vercel-build.mjs)). Esse script confere `DATABASE_URL`, `MASTER_KEY` e `INVITE_CODE` e interrompe o build com uma mensagem clara se faltar algo. Em produção, ele aplica as migrações (`prisma migrate deploy`) antes do `next build`. O banco gratuito dorme quando fica parado: se ele demorar a acordar ou estiver ocupado com outra migração, o script tenta até quatro vezes. Erro na própria migração interrompe o build na hora.
- **Conexões:** a aplicação usa `DATABASE_URL`, que passa pelo pooler da Neon. As migrações usam `DATABASE_URL_UNPOOLED`, a conexão direta, como o Prisma exige.
- **Região:** as funções rodam em São Paulo (`gru1`), perto do banco se ele também estiver em São Paulo.
- **Arquivos:** sem disco permanente, os arquivos vão para a tabela `StoredFile`. Cada arquivo é criptografado com AES-256-GCM antes de sair da aplicação, como no disco.
- **Limites:** até 4 MB por arquivo, porque a Vercel limita cada requisição e cada resposta a 4,5 MB. Até 100 MB de arquivos por conta, porque o plano gratuito da Neon tem 1 GB por projeto para tudo. A tela avisa antes do envio se o arquivo for grande demais.
- **HTTPS:** cookies seguros (`__Host-`), HSTS e `upgrade-insecure-requests` ficam ativos.
- **Primeira conta protegida:** o endereço da Vercel é público. Por isso, em produção, a primeira conta só pode ser criada com o código de convite (`INVITE_CODE`).
- **Buscas automáticas:** o `vercel.json` agenda uma rodada de buscas a cada 30 minutos com o Vercel Schedules. Ela só roda depois que você cadastra o `CRON_SECRET` (passo 7).

- **Versões novas:** depois do primeiro deploy, cada commit na `main` é publicado sozinho, com as migrações. Se o build falhar, a versão anterior continua no ar. O resultado aparece ao lado do commit no GitHub.

## Passo a passo

Tempo estimado: 15 minutos.

### 1. Conta na Vercel

Entre em [vercel.com](https://vercel.com), clique em **Sign Up**, escolha o plano **Hobby** e entre com o GitHub.

### 2. Importar o repositório

1. No painel, clique em **Add New → Project**.
2. Autorize o acesso ao repositório do Farol e clique em **Import**.
3. A Vercel reconhece o Next.js. Não altere os comandos de build: eles vêm do `vercel.json`.
4. Abra **Environment Variables** e cadastre as duas variáveis abaixo, antes de clicar em **Deploy**:

| Nome | Valor |
| --- | --- |
| `MASTER_KEY` | Chave de 32 bytes em base64, gerada por você (veja [como gerar](#como-gerar-a-master_key)) |
| `INVITE_CODE` | Um código de convite com 12 caracteres ou mais, que só você e as pessoas convidadas vão saber. Exemplo do formato: `farol-convite-2026-xyz` |

5. Clique em **Deploy**. **Este primeiro build vai falhar** com a mensagem "DATABASE_URL não está definido", porque o banco ainda não existe. Isso é esperado. Siga para o passo 3.

### 3. Criar e conectar o banco Neon

1. No projeto, abra a aba **Storage** e clique em **Create Database**. Escolha **Neon** e clique em **Continue**. Se a Neon não aparecer ali, use **Marketplace → Neon → Install**.
2. Escolha o plano **Free**.
3. Região: **São Paulo** (`aws-sa-east-1`), se estiver na lista. Se não estiver, escolha a mais próxima e veja [Trocar a região](#trocar-a-região).
4. Se houver um campo de prefixo para as variáveis, deixe **em branco**. A aplicação espera os nomes `DATABASE_URL` e `DATABASE_URL_UNPOOLED`.
5. Conecte o banco ao projeto do Farol, pelo menos no ambiente **Production**. A opção de criar um ramo de banco para cada prévia é opcional e vem desmarcada; pode deixar assim.

A integração cria as variáveis `DATABASE_URL` (com pooler), `DATABASE_URL_UNPOOLED` (direta) e outras que o Farol não usa.

### 4. Publicar de novo

Variáveis novas só valem a partir do próximo deploy. Abra **Deployments**, clique nos três pontos do último deploy e escolha **Redeploy**.

No registro do build devem aparecer "Aplicando migrações do banco" e "All migrations have been successfully applied", e depois o build do Next.js.

### 5. Primeiro acesso

1. Abra o endereço do projeto (algo como `https://nome-do-projeto.vercel.app`).
2. Em **Entrar**, clique em **Criar conta**.
3. Preencha o código de convite, nome, e-mail e uma senha **nova**, e aceite a política de privacidade.
4. Essa primeira conta vira a administradora. Em seguida, crie o seu perfil.
5. Recomendado: ative a verificação em duas etapas em **Configurações → Segurança**.

### 6. Outras pessoas

Quem tiver o mesmo código de convite cria uma conta comum em **Criar conta**. Outra opção é criar mais perfis dentro da sua própria conta.

Para fechar o cadastro depois, apague `INVITE_CODE` em **Settings → Environment Variables** e faça **Redeploy**. Com o cadastro fechado, novas contas só podem ser criadas pela linha de comando (veja abaixo).

### 7. Buscas automáticas

1. Gere um segredo. Com Node.js, rode `npm run keys:generate` na pasta do projeto e copie só o valor da linha `CRON_SECRET`. Sem Node.js, use `openssl rand -base64 32` ou o comando do navegador de [Como gerar a MASTER_KEY](#como-gerar-a-master_key): qualquer texto aleatório com 16 caracteres ou mais serve.
2. Em **Settings → Environment Variables**, crie `CRON_SECRET` com esse valor, marcando **só o ambiente Production**. Os agendamentos também podem rodar em prévias; sem o segredo, elas recebem 503 e não fazem nada.
3. Faça **Redeploy**. A Vercel lê o `CRON_SECRET` no deploy: trocar o valor sem um novo deploy não muda nada. Se o valor terminar com uma quebra de linha, o build falha com `INVALID_CRON_SECRET`.
4. Confira em **Configurações → Integrações**, no painel **Busca automática**: depois de até 30 minutos (mais uma margem de até 15 minutos, que a Vercel usa no plano gratuito), aparece a primeira rodada.
5. Crie uma operação em **Operações**, autorize as buscas automáticas e use **Buscar agora** para ver os primeiros resultados na hora.

Opcional: cadastre as chaves gratuitas da Adzuna e do Jooble em **Configurações → Integrações** (ver [06 — Fontes e integrações](06-fontes-e-integracoes.md#vagas-fontes-conectadas-fases-2-e-7)).

### 8. Alertas por e-mail (opcional)

Em **Configurações → Integrações → Alertas por e-mail**, no Farol publicado, gere o script do perfil e siga os passos da tela (ver também [06 — Fontes e integrações](06-fontes-e-integracoes.md#alertas-por-e-mail)). O script envia os alertas para o endereço público do Farol: `APP_URL` ou, se ela estiver vazia, o domínio de produção da Vercel. Se você passar a usar um domínio próprio, defina `APP_URL` com ele, faça **Redeploy** e gere o script de novo.

### 9. Inteligência artificial (opcional, grátis com o Groq e a Cloudflare)

1. Crie uma chave em [console.groq.com/keys](https://console.groq.com/keys). Não precisa de cartão.
2. No Farol publicado, abra **Configurações → Provedores de IA**, escolha **Groq**, cole a chave, deixe o plano **Gratuito** e salve. O Farol confere a chave com o Groq antes de guardar.
3. Abra uma vaga em **Oportunidades**, autorize o uso de IA para o perfil e clique em **Analisar com IA**.

**Para ter mais cota gratuita,** cadastre também a **Cloudflare**: o formulário mostra onde criar o token e copiar o Account ID. Quando a cota de um acaba, o Farol segue com o outro.

A IA não precisa de nenhuma variável de ambiente: as chaves ficam criptografadas no banco, por conta. Nos planos gratuitos, as chamadas custam zero. Um modelo no seu computador não serve para o Farol publicado, que não alcança a rede da sua casa (ver [06](06-fontes-e-integracoes.md#modelo-no-computador-da-pessoa)). Com outros provedores, o limite de gasto do mês (US$ 5 por padrão) vale desde a primeira chamada (ver [07 — Custos](07-custos.md#inteligência-artificial)).

### 10. Candidaturas (opcional)

Tudo é ligado por perfil, no Farol publicado, sem variável de ambiente:

1. **Extensão:** em **Configurações → Integrações → Extensão do navegador**, baixe o pacote, carregue a pasta no Chrome ou no Edge do computador e conecte. O pacote já vem com o endereço deste Farol: não aproveite um pacote baixado de outra instalação, como a do seu computador.
2. **Gmail:** em **Configurações → Integrações → Envio pelo Gmail**, gere o script e siga os passos da tela. Só faz falta para vagas que pedem currículo por e-mail.
3. **Respostas das empresas:** em **Configurações → Integrações → Respostas das empresas**, gere o script do Gmail e siga os passos da tela. O Farol passa a reconhecer convites, confirmações e negativas, e você confere cada um em **Candidaturas**. Sem isso, dá para colar um e-mail na página da candidatura.
4. **Limites:** confira em **Configurações → Limites de automação** antes da primeira aprovação.

Se você passar a usar um domínio próprio, baixe a extensão e conecte de novo. O passo a passo com mais detalhes está em [06 — Fontes e integrações](06-fontes-e-integracoes.md#candidaturas-fase-4).

### 11. Eventos e calendário (opcional)

As fontes de eventos funcionam sem chave e sem variável de ambiente. O que dá para ligar, no Farol publicado:

1. **Lembretes:** em **Eventos → Calendário → Lembretes e assinatura**, confira o fuso horário, os dias de antecedência e a hora dos avisos.
2. **Google Agenda, Outlook ou celular:** na mesma tela, crie o endereço de assinatura e siga os passos do aplicativo. O endereço leva o domínio do Farol: se ele mudar, crie a assinatura de novo.
3. **Gravação direta no Google Agenda:** para os eventos chegarem à agenda em segundos, abra **Configurações → Integrações → Google Agenda** e siga o passo a passo. Você cria um aplicativo de login na sua conta do Google, no modo pessoal, cola o identificador e o segredo e conecta. É gratuito e não muda nada na Vercel. O Outlook funciona do mesmo jeito, mas exige uma conta do Azure.
4. **Busca na web:** crie uma chave gratuita em [app.tavily.com](https://app.tavily.com), sem cartão, e cadastre em **Configurações → Integrações**. Com a IA também ligada, o Farol lê os eventos nas páginas encontradas.

Mais detalhes em [06 — Fontes e integrações](06-fontes-e-integracoes.md#eventos-fase-5).

### 12. Inteligência de mercado

Não há nada para ligar. Na primeira vez que alguém abre **Inteligência → Mercado de trabalho**, o Farol lê as fontes em segundo plano, e a página se atualiza sozinha. Nos testes, levou 12 segundos. Depois, as buscas automáticas mantêm os números em dia.

Para a nota dos países fazer sentido, confira os idiomas e as nacionalidades de cada perfil.

### 13. Avisos no celular (opcional)

1. Abra o Farol publicado no celular. No iPhone, toque em **Compartilhar → Adicionar à Tela de Início** e abra o Farol pelo ícone novo. No Android, instalar é opcional.
2. Em **Configurações → Avisos fora do Farol**, autorize e toque em **Ligar neste aparelho**. Use **Testar** para ver o primeiro aviso.
3. Se quiser, ligue também o e-mail e o Telegram na mesma tela e escolha os assuntos e os horários.

Nenhum canal tem custo nem precisa de variável de ambiente. Mais detalhes em [06 — Fontes e integrações](06-fontes-e-integracoes.md#avisos-fora-do-farol-fase-7).

## Como gerar a MASTER_KEY

Use uma das opções. O resultado é um texto de 44 caracteres terminado em `=`.

- Terminal (Linux, macOS ou Git Bash no Windows):

  ```bash
  openssl rand -base64 32
  ```

- Com Node.js instalado:

  ```bash
  node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
  ```

- No navegador: abra o console das ferramentas de desenvolvedor (F12), cole o comando abaixo e tecle Enter. A chave é gerada no seu computador, sem ir para nenhum site.

  ```js
  btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
  ```

Guarde uma cópia num gerenciador de senhas. **Sem a chave, os dados criptografados não podem ser lidos**, nem com o banco intacto. Nunca coloque a chave no repositório e nunca a envie por chat ou e-mail.

## Outros agendadores

Se o Vercel Schedules mudar (ele está em fase beta) ou se você hospedar o Farol em outro lugar, qualquer serviço que faça uma requisição `POST` a cada 30 minutos serve. O endereço é `https://seu-endereco/api/v1/tarefas/busca`, com o cabeçalho `Authorization: Bearer <CRON_SECRET>`. Use um só agendador por vez: as reservas no banco evitam trabalho repetido, mas cada chamada extra gasta execução.

**GitHub Actions** (gratuito em repositório público): em **Settings → Secrets and variables → Actions** do repositório, crie os segredos `FAROL_URL` (o endereço publicado, por exemplo `https://nome-do-projeto.vercel.app`) e `FAROL_CRON_SECRET` (o mesmo valor do `CRON_SECRET`). Depois, crie o arquivo `.github/workflows/busca.yml`:

```yaml
name: Busca de vagas
on:
  schedule:
    - cron: "17,47 * * * *"
  workflow_dispatch:
jobs:
  rodada:
    runs-on: ubuntu-latest
    timeout-minutes: 6
    steps:
      - name: Chamar o agendador do Farol
        env:
          FAROL_URL: ${{ secrets.FAROL_URL }}
          FAROL_CRON_SECRET: ${{ secrets.FAROL_CRON_SECRET }}
        run: |
          curl --fail --silent --show-error --max-time 300 --output /dev/null \
            -X POST -H "Authorization: Bearer $FAROL_CRON_SECRET" \
            "$FAROL_URL/api/v1/tarefas/busca"
```

Cuidados:

- Em repositório público, qualquer pessoa vê os registros das execuções. Por isso o endereço fica num segredo e a resposta do Farol não é impressa (`--output /dev/null`); uma falha aparece só com o código HTTP.
- O GitHub pode atrasar ou pular execuções agendadas em horários de pico. Por isso os minutos 17 e 47, longe da hora cheia.
- O agendamento só roda no ramo padrão e, em repositório público, é desativado depois de 60 dias sem atividade no repositório.

**cron-job.org** (serviço gratuito, mantido por doações): crie uma tarefa com o endereço acima, método `POST` e intervalo de 30 minutos. Ao editar a tarefa, acrescente o cabeçalho `Authorization` com o valor `Bearer <CRON_SECRET>`. Cuidados:

- O serviço espera no máximo 30 segundos pela resposta. Uma rodada com muitas operações demora mais. Nesse caso, o cron-job.org registra a execução como falha, e o que não terminar fica reservado até o prazo vencer e é retomado numa rodada seguinte. Por isso ele é a última opção.
- O segredo fica guardado no serviço externo. Se deixar de usá-lo, troque o `CRON_SECRET` e faça **Redeploy**.

## Limites e cuidados

- **Vercel Hobby:** uso pessoal e não comercial. Cada requisição e cada resposta tem até 4,5 MB (a exportação da conta sai em partes e não esbarra nisso), e cada função roda por até 300 segundos. Uma tarefa de IA que não termina nesse tempo volta para a fila e é retomada pela rodada seguinte do agendador.
- **Vercel Schedules (beta):** no plano Hobby, cada agendamento roda no máximo a cada 15 minutos, com uma margem de horário de até 15 minutos, e a conta tem 5.000 execuções por ciclo de cobrança. Uma rodada a cada 30 minutos soma cerca de 1.500 por mês. Acima do limite, a Vercel pula as execuções até o ciclo seguinte. Os limites podem mudar durante o beta.
- **Neon Free:** 1 GB por projeto (dados e arquivos), 100 CU-hora de computação por mês (1 CU-hora é uma hora de uma computação de 1 CU) e 5 GB de transferência por mês, dos quais as buscas automáticas de três operações de vagas usam cerca de 0,3 GB. O banco desliga após 5 minutos sem uso, então o primeiro acesso depois de uma pausa demora alguns segundos a mais. As rodadas a cada 30 minutos acordam o banco 48 vezes por dia e o mantêm ligado cerca de 5 horas por dia. Na computação mínima (0,25 CU), isso dá perto de 36 CU-hora por mês, uma estimativa que deixa folga para o uso das telas. Por isso o intervalo não é menor.
- **Prévias:** deploys de outros ramos (prévias) usam o mesmo banco da produção, a não ser que você ative os ramos de banco da Neon. Por isso o build só aplica migrações em produção. Evite testar exclusões numa prévia.
- **Backups:** faça cópias periódicas com `pg_dump` usando a conexão direta (veja [09 — Operação](09-operacao.md#backups)). Cada pessoa também pode exportar os próprios dados em **Configurações → Privacidade e dados**.

## Comandos da linha de comando com o banco da Neon

Os comandos `user:create`, `user:reset` e `keys:rotate` rodam no seu computador, com o código do repositório:

1. Copie `DATABASE_URL` e `MASTER_KEY` para um arquivo `.env` na pasta do projeto. A string de conexão também aparece no painel da Neon, em **Connect**. O `.env` nunca é versionado.
2. Rode, por exemplo:

   ```bash
   npm run user:reset -- --email pessoa@exemplo.com --password
   ```

Apague o `.env` do computador quando terminar, se ele não for seu de uso diário.

## Trocar a região

Mantenha a aplicação e o banco na mesma região: cada página faz várias consultas, e a distância soma tempo a cada uma. Se o banco ficou fora de São Paulo, troque `"regions": ["gru1"]` no `vercel.json` pela região da Vercel mais próxima do banco. Por exemplo, `iad1` (Washington) para um banco em `aws-us-east-1`. Depois, faça um novo deploy.

## Problemas comuns

| Sintoma | Causa e solução |
| --- | --- |
| Build: "DATABASE_URL não está definido" | O banco ainda não foi conectado ao projeto. Siga o passo 3 e faça **Redeploy** |
| Build: "MASTER_KEY ausente ou inválida" | Cadastre a chave (44 caracteres, base64) e faça **Redeploy** |
| Build: "INVITE_CODE precisa ter pelo menos 12 caracteres" | Use um código mais longo e faça **Redeploy** |
| Um X vermelho ao lado do commit no GitHub | A publicação falhou e a versão anterior continua no ar. Clique no X e em **Details** para abrir o registro na Vercel: o motivo está nas últimas linhas. Se for passageiro, **Redeploy** resolve |
| Build: "P1001" ou "P1002" | O banco não respondeu nem na quarta tentativa. Veja no painel da Neon se o projeto está ativo e se a cota do mês não acabou, e faça **Redeploy** |
| Tela "Cadastro aguardando configuração" | Não há `INVITE_CODE`. Cadastre o código e faça **Redeploy** |
| "Código de convite inválido" | Confira maiúsculas, minúsculas e espaços. Depois de 10 tentativas erradas do mesmo endereço, aguarde 15 minutos |
| "O arquivo tem X MB; o limite é 4 MB" | Comprima o PDF ou envie uma versão menor |
| Erro ao abrir páginas logo após o deploy | Veja **Logs** no projeto da Vercel. Uma `MASTER_KEY` trocada depois do primeiro uso impede a leitura dos dados antigos: volte a chave original |
| Integrações: "Agendador desativado: falta a variável CRON_SECRET" | Cadastre `CRON_SECRET` em Production (passo 7) e faça **Redeploy** |
| Nenhuma rodada aparece depois de uma hora | Confira se o deploy de produção é posterior ao cadastro do `CRON_SECRET` e veja **Logs** filtrando por `/api/v1/tarefas/busca`. Um 401 indica segredo diferente do cadastrado |
| Build: `INVALID_CRON_SECRET` | O valor do `CRON_SECRET` tem quebra de linha ou menos de 16 caracteres. Cole de novo, sem espaço nem Enter no fim |
| A extensão mostra "Sem resposta do Farol" | Confira se o Farol abre no mesmo navegador. Se o endereço mudou, baixe o pacote de novo |
| "O endereço não respondeu como o script do Farol" ao conectar o Gmail | Na implantação do script, "Quem pode acessar" precisa ser "Qualquer pessoa", e o endereço precisa terminar em `/exec`. Depois de mudar o script, crie uma nova implantação |
| "Este Farol não está publicado na internet" ao assinar o calendário | A tela foi aberta num endereço local ou sem HTTPS. Use o Farol publicado |
| O Google Agenda não mostra um evento salvo há pouco | Na assinatura por endereço, o Google escolhe quando reler, e pode levar de 12 a 24 horas. O calendário e os lembretes do Farol mudam na hora. Para a agenda mudar em segundos, conecte a conta em Configurações → Integrações |
| "redirect_uri_mismatch" ao conectar o Google | O endereço de retorno do aplicativo está diferente do que a tela do Farol mostra. Copie de novo, sem mudar nada, e confira se `APP_URL` é o endereço publicado |
| O Google recusa outra conta ao conectar | No modo pessoal, só a conta que criou o aplicativo consegue. Use a mesma conta ou crie um aplicativo na outra |
| O script de alertas registra "O Farol recusou o envio" | O token foi trocado ou os alertas foram desativados. Gere o script de novo em Integrações → Alertas por e-mail |
| Integrações mostra "Troque o script" nos alertas por e-mail | O script instalado é de uma versão antiga. Abra Alertas por e-mail, gere um novo token, copie o script e cole no lugar do antigo, no mesmo projeto do script.google.com |
| O script das respostas registra "O Farol recusou o acesso" | O token foi trocado ou a leitura foi desligada. Gere outro script em Integrações → Respostas das empresas |
| O script das respostas para com "Gmail is not defined" | Falta o manifesto. Mostre o arquivo `appsscript.json` nas configurações do projeto e cole o texto da tela do Farol |

## Fontes

- Neon: [integração gerenciada pela Vercel](https://neon.com/docs/guides/vercel-managed-integration), [planos](https://neon.com/docs/introduction/plans) e [regiões](https://neon.com/docs/introduction/regions)
- Vercel: [limites das funções](https://vercel.com/docs/functions/limitations), [preços](https://vercel.com/pricing), [Schedules](https://vercel.com/docs/schedules), [limites do Schedules](https://vercel.com/docs/schedules/limits) e [como as execuções chegam à rota](https://vercel.com/docs/schedules/handle-runs)
- GitHub: [eventos que disparam workflows](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows) e [cobrança do Actions](https://docs.github.com/en/billing/concepts/product-billing/github-actions)
- cron-job.org: [perguntas frequentes](https://cron-job.org/en/faq/)
