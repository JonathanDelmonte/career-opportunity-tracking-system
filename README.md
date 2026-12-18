# Farol

Plataforma pessoal, preparada para múltiplos usuários, para descobrir, analisar e acompanhar oportunidades profissionais e educacionais e eventos de desenvolvimento, com apoio de IA. Cobre vagas, estágios, trainee, jovem aprendiz, bolsas, projetos e voluntariado.

> **Estado atual: Fase 1 (Fundação) concluída.**
>
> Funcionam:
> - contas com senha Argon2id, verificação em duas etapas e sessões no servidor;
> - perfis independentes com dados pessoais criptografados;
> - regras de elegibilidade para menores de idade e para cidadania europeia;
> - currículos editáveis com versões, exportação PDF/DOCX e importação de PDF/DOCX;
> - documentos criptografados;
> - visão geral, histórico de atividades e notificações;
> - exportação e exclusão de dados (LGPD).
>
> Busca de oportunidades, IA, candidaturas e eventos chegam nas fases 2 a 7. Nada disso é simulado na interface. Veja o [relatório da Fase 1](docs/fase-1-relatorio.md).
>
> **Hospedagem gratuita:** o projeto está pronto para a Vercel com banco Neon, para uso pessoal. Veja o [passo a passo](docs/10-implantacao-gratuita.md).

## Stack

- Next.js 16 (App Router, Server Actions), React 19 e TypeScript
- PostgreSQL 14+ com Prisma 7
- Tailwind CSS 4
- @react-pdf/renderer (PDF), docx (DOCX), unpdf e mammoth (importação)
- Vitest

## Rodando localmente

Requisitos: Node.js 22 e um PostgreSQL 14+ (local, Docker, Neon, Supabase...).

```bash
npm install
cp .env.example .env
npm run keys:generate
```

Cole a `MASTER_KEY` gerada no `.env`, ajuste `DATABASE_URL` e aplique as migrações:

```bash
npm run db:deploy
npm run dev
```

Abra http://localhost:3000. O primeiro cadastro vira a conta administradora. As outras contas são criadas com `npm run user:create`, a menos que haja um código de convite (`INVITE_CODE`) ou `ALLOW_REGISTRATION=true`. Em produção, a primeira conta também exige o código de convite ou o `user:create`.

## Scripts

| Comando | O que faz |
| --- | --- |
| `npm run dev` | Servidor de desenvolvimento |
| `npm run build` / `npm start` | Build e servidor de produção |
| `npm run vercel-build` | Build usado pela Vercel: confere as variáveis, aplica as migrações em produção e executa o build |
| `npm run typecheck` | Verificação de tipos |
| `npm run lint` | ESLint |
| `npm test` | Testes unitários |
| `npm run test:integration` | Testes de integração (exigem um banco com "test" no nome; ver `TEST_DATABASE_URL`) |
| `npm run test:all` | Todos os testes |
| `npm run db:migrate` | Cria e aplica migrações em desenvolvimento |
| `npm run db:deploy` | Aplica migrações em produção |
| `npm run keys:generate` | Gera uma chave mestra (`MASTER_KEY`) |
| `npm run keys:rotate` | Recriptografa os dados depois de trocar a chave mestra (`-- --dry-run` só verifica) |
| `npm run user:create` | Cria uma conta: `-- --email <e-mail> --name "<nome>" [--admin]` |
| `npm run user:reset` | Redefine o acesso: `-- --email <e-mail> [--password] [--disable-2fa]` |

A verificação de saúde fica em `GET /api/health`.

## Segurança e privacidade

- Senhas com Argon2id, verificação em duas etapas com códigos de recuperação e limite de tentativas.
- Sessões guardadas no servidor (cookie `HttpOnly`), com encerramento remoto.
- Campos sensíveis e arquivos criptografados com AES-256-GCM, com chaves derivadas da `MASTER_KEY` e rotação sem perda de dados. Nunca versione o `.env`.
- Separação estrita por conta e por perfil, e trilha de auditoria.
- Aceite da política de privacidade no primeiro acesso, autorização do responsável para perfis de menores, exportação e exclusão completa de dados. A política fica em `/privacidade`.

Detalhes em [docs/04-seguranca-e-lgpd.md](docs/04-seguranca-e-lgpd.md).

## Documentação

A pasta [docs/](docs/README.md) reúne:

- análise e arquitetura;
- banco de dados;
- segurança e LGPD;
- regras de elegibilidade;
- fontes de dados reais e integrações;
- custos de operação;
- roteiro;
- operação (backups, rotação de chaves, implantação);
- implantação gratuita na Vercel com Neon;
- decisões de arquitetura (ADRs).

## Roteiro

1. Fundação: contas, perfis, currículos, documentos *(concluída)*
2. Operações e pesquisa: conectores oficiais de vagas, normalização, deduplicação
3. IA: compatibilidade, currículos personalizados, cartas, vários provedores
4. Candidaturas: modo assistido, acompanhamento e limites
5. Eventos e calendário
6. Inteligência de mercado
7. Expansão: e-mail, calendários, notificações externas

Critérios de aceite de cada fase em [docs/08-roteiro.md](docs/08-roteiro.md).
