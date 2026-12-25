# 0029 — A vaga guarda a área e as palavras, e o banco faz o filtro

**Situação:** aceita · dezembro de 2026

## Contexto

O pedido original dá a cada operação um objetivo, áreas profissionais, países e regiões deixados de fora e uma frequência. Até a Fase 6, a operação de vagas só tinha palavras-chave, e sem elas não existia. "Primeiro emprego para quem tem 16 anos" não é uma palavra: é um contrato, um nível e um lugar. Dois pontos impediam a mudança:

- **A área não era conhecida.** O Farol guardava a categoria que a fonte escreveu, e cada fonte usa nomes próprios: "Go to Market", "R&D", "Beds".
- **O filtro rodava na memória.** Para avaliar uma fonte, o servidor lia todas as vagas dela. Uma busca por área ou uma pesquisa em todas as fontes leria dezenas de MB por vez, e o plano gratuito do banco transfere 5 GB por mês.

## Decisão

- **Dezoito áreas, deduzidas por regras** (`src/modules/sources/detect-area.ts`). Vale o que o título diz. As etiquetas da fonte só decidem quando ele não diz, porque descrevem mais o time do que o cargo. Quando nenhum dos dois diz, a vaga fica como "Área não identificada". Não há IA nesse passo: a mesma vaga recebe sempre a mesma área.
- **A vaga guarda as palavras do título, das etiquetas, do lugar e da descrição,** sem acento, sem maiúscula e sem repetição. O banco procura a palavra entre espaços, e por isso "java" não acha "JavaScript" e "c++" continua achando C++. A busca textual do PostgreSQL foi descartada: ela depende do idioma de cada anúncio e joga fora sinais como os de "C++".
- **O filtro existe em duas formas que dizem a mesma coisa:** `postingWhere` no banco e `matchPosting` na memória, que ainda confere o salário. Um teste sorteia 300 vagas e 200 buscas e exige o mesmo resultado nas duas.
- **Sem palavras-chave, o Farol fica mais exigente com as listas gerais.** Só entra a vaga que diz ser da área, do contrato ou do nível marcados. Do quadro de uma empresa que a pessoa escolheu acompanhar, entra também a que não diz.
- **O país deixado de fora vale mais que o escolhido.** Uma vaga que também serve em outro lugar continua.
- **O objetivo é um texto da pessoa.** Ele não filtra nada. A IA só o lê quando a pessoa pede termos alternativos, depois de o Farol tirar o nome, os contatos, a idade, a cidade e o estado.

## Consequências

- Em 2.090 títulos reais, de anúncios em vários idiomas, 97% ganharam uma área. Uma classificação errada aparece na vaga, e a operação por palavras-chave não depende dela.
- Uma busca em 10.807 vagas leva cerca de 13 ms no banco, ou 63 ms quando inclui a descrição.
- As palavras ocupam quase o mesmo que as descrições: cerca de 2,4 KB por vaga.
- Todo critério novo precisa entrar nas duas formas do filtro, em `criteriaOf` e no teste que as compara.
- Mudar as regras de área pede uma migração que esvazie `Opportunity.area`. A rodada seguinte classifica tudo de novo, em lotes, sem marcar as vagas como alteradas.
