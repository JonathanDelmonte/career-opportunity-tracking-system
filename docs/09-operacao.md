# 09 — Operação

## Requisitos

- Node.js 22 ou mais recente.
- PostgreSQL 14 ou mais recente (local, Docker, Neon, Supabase...).
- Um lugar seguro para guardar a chave mestra, como um gerenciador de senhas, fora do servidor.

## Variáveis de ambiente

| Variável | Obrigatória | Descrição |
| --- | --- | --- |
| `DATABASE_URL` | Sim | Conexão com o PostgreSQL |
| `MASTER_KEY` | Sim | 32 bytes em base64 (`npm run keys:generate`). Sem ela, os dados criptografados ficam irrecuperáveis |
| `MASTER_KEY_PREVIOUS` | Só durante a rotação | A chave anterior, enquanto `keys:rotate` recriptografa os dados |
| `APP_URL` | Sim, em produção | URL pública com `https://` |
| `ALLOW_REGISTRATION` | Não (padrão `false`) | Com `false`, só a primeira conta pode se cadastrar pela interface. As demais são criadas por `user:create` |
| `STORAGE_DIR` | Não (padrão `./storage`) | Pasta dos arquivos criptografados. Precisa ser persistente e entrar no backup |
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

A primeira conta cadastrada em `/cadastro` vira administradora. Ao entrar pela primeira vez, cada pessoa aceita a política de privacidade.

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

Os códigos de recuperação do 2FA não dependem da chave mestra. Se o relatório apontar contas com códigos no formato antigo, essas pessoas devem gerar códigos novos (desativar e reativar o 2FA) antes do passo 5.

## Backups

Um backup completo tem três partes, guardadas em lugares diferentes:

1. **Banco:**

   ```bash
   pg_dump --format=custom --file=farol-AAAA-MM-DD.dump "$DATABASE_URL"
   ```

2. **Arquivos:** uma cópia da pasta `STORAGE_DIR` (ou do bucket). Os arquivos já estão criptografados.
3. **Chave mestra:** guardada separada dos backups. Banco e arquivos sem a chave não revelam os dados criptografados; a chave sem eles não tem utilidade.

Teste a restauração periodicamente:

```bash
pg_restore --clean --if-exists --dbname="$DATABASE_URL" farol-AAAA-MM-DD.dump
```

Depois, restaure a pasta de arquivos e use a mesma `MASTER_KEY`.

Cada pessoa também pode baixar os próprios dados em Configurações → Privacidade (JSON `farol-export/1`).

## Saúde e registros

- `GET /api/health` devolve `200` com `{"status":"ok","database":"ok"}`. Se o banco estiver inacessível, devolve `503`. Serve para o monitoramento da hospedagem.
- Os registros saem em JSON na saída padrão (pino). Use `LOG_LEVEL=warn` em produção para reduzir o volume.

## Testes e verificações

| Comando | O que faz |
| --- | --- |
| `npm test` | Testes unitários (criptografia, datas, elegibilidade, TOTP, importação de currículo...) |
| `npm run test:integration` | Testes de integração com PostgreSQL de verdade (contas, perfis, documentos, exportações, rotação de chaves) |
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

- [ ] `NODE_ENV=production` e `APP_URL` com `https://`.
- [ ] `MASTER_KEY` gerada só para este ambiente e guardada fora do servidor.
- [ ] `ALLOW_REGISTRATION=false`, a não ser que o cadastro aberto seja intencional.
- [ ] `npm run db:deploy` executado depois de cada atualização.
- [ ] Armazenamento persistente: pasta em disco que sobrevive a reinícios, ou driver S3/R2.
- [ ] HTTPS ativo, porque o cookie de sessão exige conexão segura em produção.
- [ ] Backup automático do banco e dos arquivos, com um teste de restauração.
- [ ] Monitoramento de `/api/health`.
