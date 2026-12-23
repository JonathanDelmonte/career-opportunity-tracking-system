# 0021 — O ranking de países parte do que sobra do salário e da situação de cada perfil

**Situação:** aceita · dezembro de 2026

## Contexto

O pedido é claro: não presumir que o melhor país é o de maior salário nominal, e considerar custo de vida, tributação, contratação, idioma, concorrência e direito de trabalho. Também é claro que cidadania europeia não significa saber o idioma local. Um ranking único não serve: o mesmo país pode ser ótimo para quem tem um passaporte europeu e fala inglês, e quase inviável para quem não tem.

## Decisão

- **Cinco partes, de 0 a 100, com peso de 0 a 5** que a pessoa ajusta. O padrão é:

| Parte | Peso | Como é medida |
| --- | --- | --- |
| Salário que sobra | 3 | Mediana declarada em tecnologia, menos imposto e contribuição, dividida pelos preços do país |
| Demanda | 2 | Média de duas posições: a parte dos empregos que é de tecnologia e o crescimento em três anos |
| Concorrência | 1 | Taxa de desemprego. Para quem tem menos de 25 anos, a dos jovens |
| Idioma | 3 | O nível do perfil no idioma de trabalho do país. Sem ele, o inglês vale só pela parte das vagas de lá que está em inglês |
| Direito de trabalho | 3 | Pode trabalhar, pode pedir residência (Mercosul) ou precisa de visto, com as regras de elegibilidade da Fase 2 |

- **Nas partes econômicas, a nota é a posição entre os países com dado,** não uma fórmula arbitrária. "Melhor que 73% dos 46 países" qualquer pessoa entende e confere.
- **O que falta sai da conta, não vira zero.** O país só recebe nota com dados para pelo menos 60% do peso, e nunca sem salário e demanda. Os outros aparecem em lista própria, com o que falta.
- **A conta inteira fica aberta:** cada parte mostra os números, as fontes e a confiança.
- **A nota é calculada pelo código, na hora.** Nenhuma IA participa, e nada do perfil sai do servidor.
- **Os anúncios on-line do Eurostat ficaram fora da nota.** A variação anual deles é ruidosa, e o próprio Eurostat os chama de experimentais. Continuam na página de cada país.
- **Imposto do Brasil calculado pelo Farol,** com as tabelas oficiais do INSS e do Imposto de Renda de 2026, porque a OCDE não cobre o país.

## Consequências

- Duas pessoas da mesma conta veem rankings diferentes, e o de cada uma muda quando ela atualiza um idioma ou uma cidadania.
- Sem nacionalidade ou idioma no perfil, a nota sai com menos partes e a tela pede o que falta.
- 36 dos 53 países recebem nota hoje. O Japão e a Coreia do Sul, por exemplo, não publicam o emprego em tecnologia no formato internacional.
- A nota compara países, não vagas: não substitui a análise de cada oportunidade.
- O salário vem de uma pesquisa voluntária. Ela é boa para comparar países, porque a pergunta é a mesma, e a confiança do ranking é sempre média ou baixa por causa disso.
- Os pesos padrão são uma opinião do projeto. Por isso ficam à vista e podem ser mudados.
