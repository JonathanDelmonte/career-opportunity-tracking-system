# 0003 — Sessões guardadas no banco

**Situação:** aceita · dezembro de 2026

## Contexto

O pedido exige controle de sessões: ver dispositivos conectados, encerrar sessões, invalidar tudo depois de uma troca de senha. Tokens autocontidos (JWT) não podem ser revogados antes de expirar sem uma lista de bloqueio.

## Decisão

O cookie leva um token aleatório de 256 bits. O banco guarda o SHA-256 do token como identificador da sessão, com expiração, último uso, IP e navegador. Cada requisição valida a sessão no banco. A expiração é deslizante (`SESSION_TTL_DAYS`). Sessões que aguardam o segundo fator expiram em 10 minutos.

## Consequências

- Revogação imediata: encerrar uma sessão, trocar a senha ou redefinir o acesso tem efeito na próxima requisição.
- Quem ler o banco não consegue usar as sessões, porque só existe o hash.
- Uma consulta a mais por requisição, desprezível no volume previsto. O último uso só é atualizado a cada 5 minutos, para reduzir escritas.
