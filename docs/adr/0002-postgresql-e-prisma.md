# 0002 — PostgreSQL com Prisma

**Situação:** aceita · dezembro de 2026

## Contexto

Os dados são relacionais: conta, perfis, coleções do perfil, currículos e versões, e, nas próximas fases, operações, vagas, candidaturas e eventos. Há exigências de integridade (exclusão em cascata, unicidade por perfil) e de portabilidade entre provedores (local, Neon, Supabase, VPS).

## Decisão

PostgreSQL 14+ com Prisma 7 (gerador `prisma-client` e adaptador `pg`). Migrações versionadas em `prisma/migrations` e aplicadas com `prisma migrate deploy`. Campos flexíveis (traduções, configuração do currículo, conteúdo congelado das versões) usam JSON.

## Consequências

- Funciona em qualquer PostgreSQL gerenciado, sem recurso proprietário.
- Tipos gerados a partir do esquema; consultas tipadas.
- A criptografia de campos fica na aplicação, não no banco (ver [0004](0004-criptografia-aes-gcm-hkdf.md)). Por isso não é possível filtrar por esses campos no SQL. Eles não precisam de busca.
