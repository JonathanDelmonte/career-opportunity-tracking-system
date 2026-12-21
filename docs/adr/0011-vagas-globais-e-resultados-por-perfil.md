# 0011 — Vagas públicas guardadas uma vez e resultados por perfil

**Situação:** aceita · dezembro de 2026

## Contexto

A mesma vaga pública interessa a vários perfis e chega por várias operações. Guardar uma cópia por perfil multiplicaria o espaço (o banco gratuito da Neon tem 1 GB) e as leituras das fontes, e algumas fontes limitam as leituras (a Remotive permite 4 por dia). Por outro lado, o que cada perfil faz com a vaga (salvar, descartar) e a elegibilidade dele são dados pessoais e precisam ficar separados.

As vagas que chegam por alertas de e-mail ou por links registrados são diferentes: elas revelam o que a pessoa procura e recebe, e não podem aparecer para mais ninguém.

## Decisão

- **`Opportunity` é global** para vagas de fontes públicas: uma linha por `[source, externalId]`, sem dono. Os feeds públicos são lidos uma vez para todas as operações de todas as contas.
- **`OpportunityMatch` é por perfil**: situação, operações e canais que encontraram a vaga e o resultado da elegibilidade. É exportado e excluído com o perfil.
- **Canais privados** (alertas por e-mail e links registrados) gravam a vaga com `ownerProfileId`. Ela só pode ser ligada ao perfil dono e é excluída em cascata com ele.
- **Deduplicação entre fontes:** uma cópia aponta para a primeira vaga por `canonicalId`, a partir da `dedupKey` (empresa, título e local normalizados). Vagas sem empresa nunca são unidas. Uma vaga pública nunca é ligada a uma vaga privada. A vaga privada pode apontar para a pública, porque isso não revela nada a outros perfis.
- **Mesma URL nos canais privados:** uma vaga que chega por alerta e depois por link registrado (ou o contrário) é reconhecida pela URL canônica e vira um único resultado, com os dois canais.
- **Elegibilidade com chave de avaliação** (`evaluationKey`): o resultado guarda uma chave feita do perfil, dos campos da vaga que pesam na elegibilidade e da versão das regras. Se qualquer um mudar, a elegibilidade é recalculada na próxima leitura.

## Consequências

- Excluir uma conta remove os resultados e as vagas privadas dela. As vagas públicas ficam, porque não pertencem a ninguém, e a manutenção apaga as que nenhum perfil viu depois de 14 dias fora das fontes.
- As consultas de listagem sempre filtram pelo perfil e excluem vagas privadas de outros donos. Os testes de integração cobrem esse isolamento, inclusive entre dois perfis da mesma conta.
- A unificação por URL depende do reconhecimento do endereço canônico de cada site. Um site desconhecido com várias formas de URL para a mesma vaga pode gerar dois resultados.
- Uma operação excluída não apaga os resultados que já trouxe: a pessoa pode ter salvado vagas encontradas por ela.
