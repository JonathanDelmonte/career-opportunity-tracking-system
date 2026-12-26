# 0006 — Conectores só com fontes oficiais ou abertas

**Situação:** aceita · dezembro de 2026. Na Fase 7, também entraram páginas que o próprio site libera para robôs e lista no mapa do site, no caso do IEL ([ADR 0031](0031-escolaridade-da-vaga-e-paginas-do-iel.md))

## Contexto

O pedido proíbe raspagem indiscriminada, integrações fictícias e apresentar uma busca parcial como completa. Várias plataformas populares (LinkedIn, Indeed, Glassdoor, Gupy) não oferecem busca pública por API (ver [06](../06-fontes-e-integracoes.md)).

## Decisão

- Só entram APIs oficiais, feeds públicos e quadros públicos de ATS, respeitando os termos, os limites e a atribuição exigida.
- Não há contorno de login, CAPTCHA ou bloqueio.
- Cada conector declara cobertura, limites e se precisa de credencial. Cada execução registra o resultado por fonte.
- Plataformas sem API recebem registro manual por link e texto e, na Fase 7, importação de alertas de e-mail com autorização.

## Consequências

- A cobertura inicial é menor que a de um raspador, mas é legal, estável e honesta.
- A interface sempre mostra quais fontes participaram de cada busca.
