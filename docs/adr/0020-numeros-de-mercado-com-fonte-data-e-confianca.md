# 0020 — Todo número de mercado tem fonte, data e confiança, e as vagas do Farol são só uma amostra

**Situação:** aceita · dezembro de 2026

## Contexto

A Fase 6 precisa dizer onde há mais demanda, quanto se ganha e o que as vagas pedem. O plano inicial partia das vagas coletadas. Isso não basta: as fontes de vagas do Farol são fortes em trabalho remoto e em inglês, e contar essas vagas por país mediria as fontes, não o mercado.

Em dezembro de 2026, as fontes públicas foram conferidas uma a uma. Há estatística oficial boa e aberta, mas nenhuma cobre tudo:

- cada país separa as profissões do seu jeito e publica em datas diferentes;
- pesquisas voluntárias, como a do Stack Overflow, fazem a mesma pergunta no mundo todo, mas não representam todo o mercado;
- os índices de uma plataforma, como o Indeed, mostram a tendência, não a quantidade.

Os termos da Adzuna proíbem publicar números calculados a partir dos anúncios dela sem licença comercial.

## Decisão

- **Estatística pública é a base.** São 23 conjuntos de dados, com licença que permite o uso: 17 lidos direto de quem publica, 5 que acompanham o código e 1 feito das vagas do Farol.
- **Um modelo só para tudo.** Cada número é uma linha de `MarketObservation`: fonte, indicador, país, profissão, recorte, período, valor, moeda, amostra e ressalva da própria fonte. Uma fonte nova é um conector que devolve essas linhas.
- **A confiança é calculada, nunca escolhida.** Ela parte do tipo de fonte e só desce: por idade do dado, amostra pequena e ressalvas da fonte. Num resultado feito de vários números, vale a do mais fraco. O motivo aparece na tela.
- **O que falta aparece como falta.** Nada é estimado para completar um quadro, e país sem dado não vira zero.
- **As vagas do Farol são uma amostra identificada.** Elas mostram o que os anúncios pedem (tecnologias, idiomas, diploma, nível), com o tamanho da amostra, e só a partir de 30 vagas. Nunca dizem qual país tem mais vagas.
- **Adzuna e Jooble ficam fora dessas contas.** A primeira, pelos termos; o segundo, porque não há autorização clara. As vagas delas continuam nas buscas.
- **Arquivo grande demais para ler no servidor vira um resumo versionado.** O salário britânico vem em planilha compactada, o canadense em 18 MB e a pesquisa do Stack Overflow em 140 MB. `npm run market:snapshots` baixa os originais, faz as contas e grava só o resultado em `src/modules/market/snapshots`.
- **Leitura parcial não apaga a anterior.** Cada fonte tem um mínimo de linhas. Se a resposta vier menor, a leitura falha, os números antigos ficam e o motivo aparece em **Fontes e método**.

## Consequências

- O módulo funciona sem nenhuma chave e sem custo.
- Países diferentes têm fontes diferentes para o mesmo assunto, então nem toda linha de um quadro compara exatamente a mesma coisa. Cada número diz de onde veio.
- Os cinco conjuntos em arquivo envelhecem com o código. As fontes deles saem uma vez por ano, e alguém precisa rodar o comando.
- Os dados do Stack Overflow têm licença ODbL: as contas feitas sobre eles ficam sob a mesma licença. Isso está escrito ao lado do arquivo e na tela.
- Se o Farol virar um produto, a lista de fontes já aceita uso comercial, com o crédito de cada uma. A exceção é a própria Adzuna, que exige licença para continuar nas buscas.
- Outra área profissional entra com as profissões dela e os códigos de cada país. O modelo não muda.
