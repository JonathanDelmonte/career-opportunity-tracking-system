# Farol

Plataforma pessoal (preparada para múltiplos usuários) para descobrir, analisar e acompanhar oportunidades profissionais e educacionais — vagas, estágios, programas de trainee e jovem aprendiz, bolsas, projetos, voluntariado — e eventos de desenvolvimento, com apoio de IA.

> **Estado atual: Fase 1 (Fundação) em andamento.** Funcionam: contas com senha Argon2id e verificação em duas etapas, sessões no servidor, perfis independentes com dados pessoais criptografados, regras de elegibilidade (menores de idade, cidadania europeia), currículos editáveis com exportação PDF/DOCX, importação de currículo (PDF/DOCX), documentos criptografados, exportação e exclusão de dados (LGPD). Busca de oportunidades, IA, candidaturas e eventos chegam nas fases 2 a 6 — nada disso é simulado na interface.

## Stack

- Next.js 16 (App Router, Server Actions) · React 19 · TypeScript
- PostgreSQL 14+ com Prisma 7
- Tailwind CSS 4
- @react-pdf/renderer (PDF) · docx (DOCX) · unpdf e mammoth (importação)
- Vitest

## Rodando localmente

Requisitos: Node.js 22+ e um PostgreSQL 14+ (local, Docker, Supabase, Neon…).

```bash
npm install
cp .env.example .env
npm run keys:generate   # cole a MASTER_KEY gerada no .env
```

Ajuste `DATABASE_URL` no `.env` e aplique as migrações:

```bash
npm run db:deploy
npm run dev
```

Abra http://localhost:3000 — o primeiro cadastro vira a conta administradora.

## Scripts

| Comando | O que faz |
| --- | --- |
| `npm run dev` | Servidor de desenvolvimento |
| `npm run build` / `npm start` | Build e servidor de produção |
| `npm run typecheck` | Verificação de tipos |
| `npm run lint` | ESLint |
| `npm test` | Testes unitários (Vitest) |
| `npm run db:migrate` | Cria/aplica migrações em desenvolvimento |
| `npm run db:deploy` | Aplica migrações em produção |
| `npm run keys:generate` | Gera uma chave mestra (MASTER_KEY) |

## Segurança e privacidade

- Senhas com Argon2id; TOTP com códigos de recuperação; limite de tentativas.
- Sessões guardadas no servidor (cookie HttpOnly), com encerramento remoto.
- Campos sensíveis e arquivos criptografados com AES-256-GCM; chaves derivadas da `MASTER_KEY` (nunca versione o `.env`).
- Separação estrita por usuário e por perfil; trilha de auditoria.
- Exportação e exclusão completa de dados; política de privacidade em `/privacidade`.

## Roteiro

1. Fundação — contas, perfis, currículos, documentos *(em andamento)*
2. Operações e pesquisa — conectores oficiais de vagas, deduplicação
3. IA — análise de compatibilidade, currículos personalizados, cartas
4. Candidaturas — modo assistido e automático com critérios e registros
5. Eventos
6. Inteligência de mercado
7. Expansão
