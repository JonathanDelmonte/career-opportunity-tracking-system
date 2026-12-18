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

- O `vercel.json` usa `npm run vercel-build`, que confere `DATABASE_URL`, `MASTER_KEY` e `INVITE_CODE`, aplica as migrações só nos deploys de produção e depois executa `next build`.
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

## Rotação da chave mestra

1. Gere uma chave nova com `npm run keys:generate`.
2. No `.env`, coloque a chave atual em `MASTER_KEY_PREVIOUS` e a nova em `MASTER_KEY`. Reinicie a aplicação: os dados antigos continuam legíveis.
3. Veja o que falta recriptografar, sem gravar nada:

   ```bash
   npm run keys:rotate -- --dry-run
   ```

4. Recriptografe os dados pessoais, os segredos do autenticador e os arquivos:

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
| `npm test` | Testes unitários (criptografia, datas, elegibilidade, TOTP, importação de currículo...) |
| `npm run test:integration` | Testes de integração com PostgreSQL de verdade (contas, cadastro com convite, perfis, documentos nos dois drivers de armazenamento, exportações, rotação de chaves) |
| `npm run test:all` | Os dois |
| `npm run typecheck` | Verificação de tipos |
| `npm run lint` | ESLint |
| `npm run build` | Build de produção |

Os testes de integração apagam todas as tabelas antes de cada caso. Por isso só rodam num banco cujo nome contém "test". Crie um banco exclusivo, por exemplo:

```bash
createdb farol_test
```

Aponte para ele com `TEST_DATABASE_URL`. As migrações são aplicadas automaticamente antes dos testes.

## Lista de verificação para implantar

- [ ] `NODE_ENV=production` e `APP_URL` com `https://` (na Vercel, os dois são automáticos).
- [ ] `MASTER_KEY` gerada só para este ambiente e guardada fora do servidor.
- [ ] Cadastro controlado: `INVITE_CODE` para as primeiras contas, ou contas criadas com `user:create`. `ALLOW_REGISTRATION=false`, a não ser que o cadastro aberto seja intencional.
- [ ] `npm run db:deploy` executado depois de cada atualização (na Vercel, o build de produção faz isso).
- [ ] Armazenamento persistente: pasta em disco que sobrevive a reinícios (driver `local`) ou o próprio banco (driver `database`).
- [ ] HTTPS ativo, porque o cookie de sessão exige conexão segura em produção.
- [ ] Backup automático do banco e dos arquivos, com um teste de restauração.
- [ ] Monitoramento de `/api/health`.
