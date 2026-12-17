# 0005 — Sem Redis na primeira versão

**Situação:** aceita · dezembro de 2026

## Contexto

O pedido sugere Redis para filas e cache. Na Fase 1 não há tarefas em segundo plano, e o único uso imediato seria o limite de tentativas de login. Um Redis a mais custa dinheiro, manutenção e um ponto de falha.

## Decisão

- O limite de tentativas de login usa a trilha de auditoria no PostgreSQL, com índices compostos por sujeito, ação e data e por IP, ação e data.
- A fila das operações (Fase 2) vai usar uma tabela no PostgreSQL com `FOR UPDATE SKIP LOCKED`.
- O Redis só entra se o volume medido exigir.

## Consequências

- Infraestrutura mínima: só PostgreSQL.
- As tentativas de login ficam registradas e auditáveis, não só contadas.
- Se o volume crescer muito, a fila e o cache podem migrar para Redis sem mudar a interface dos módulos.
