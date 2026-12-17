# 0001 — Monólito modular em Next.js

**Situação:** aceita · dezembro de 2026

## Contexto

O pedido lista 14 módulos e sugere Next.js, Node.js, PostgreSQL, Redis, filas e serviços por domínio. Também pede para não criar microsserviços desnecessários na primeira versão. O uso inicial é de duas pessoas, e o projeto precisa ser barato de hospedar e simples de manter.

## Decisão

Uma única aplicação Next.js (App Router), com interface, Server Actions e rotas de API no mesmo processo. Os domínios ficam em `src/modules/<domínio>`, com serviços próprios. As páginas e rotas nunca acessam o banco diretamente: passam pelos serviços e pela camada de acesso, que confere sessão e posse.

## Consequências

- Uma implantação, um banco, nenhuma rede interna entre serviços.
- Os módulos têm fronteiras claras. Um deles (por exemplo, o processamento de operações) pode virar um processo `worker` separado sem mudar o domínio.
- Cuidado necessário: um módulo não deve importar detalhes internos de outro, só as funções que ele expõe.
