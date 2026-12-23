# 05 — Regras de elegibilidade

O módulo `src/modules/eligibility` aplica regras legais objetivas a cada perfil: o que a idade permite e onde a pessoa pode trabalhar. O resultado aparece na página do perfil (painel de elegibilidade) e em Nacionalidades (direitos de trabalho). Desde a Fase 2, as mesmas regras anotam cada vaga encontrada (`posting.ts`, ver [02 — Arquitetura](02-arquitetura.md#vagas-e-perfis)).

Cada resultado traz uma situação (**elegível**, **condicional**, **inelegível** ou **desconhecida**), uma explicação em linguagem simples, as condições, as restrições e a base legal com link para o texto oficial (`legal.ts`). As regras são orientações gerais, não parecer jurídico. Em caso de dúvida, a interface indica que é preciso confirmar com a organização ou com um profissional.

## Menores de idade no Brasil

A idade é calculada a partir da data de nascimento. Sem data, a situação fica "desconhecida", em vez de presumida.

| Categoria | Menos de 14 | 14–15 | 16–17 | Base legal |
| --- | --- | --- | --- | --- |
| Jovem aprendiz | Inelegível | Condicional | Condicional | CF, art. 7º, XXXIII; CLT, arts. 428 a 433; Lei 10.097/2000; Decreto 9.579/2018 |
| Estágio | Inelegível | Inelegível | Condicional (matrícula e frequência, termo assinado também pelo responsável, até 6 h por dia e 30 por semana, ou 4 e 20 na educação especial e nos anos finais do fundamental na EJA) | Lei 11.788/2008; CF, art. 7º, XXXIII; entendimento do TST e do MPT |
| Emprego CLT e trainee | Inelegível | Inelegível | Condicional (sem horas extras, horário compatível com a escola, assistência do responsável na rescisão) | CF, art. 7º, XXXIII; CLT, arts. 402 a 441; ECA; Lista TIP |
| PJ, MEI e autônomo | Inelegível | Inelegível | Inelegível, salvo emancipação | Código Civil, arts. 4º e 5º |
| Voluntariado | Condicional | Condicional | Condicional (termo de adesão assinado pelo responsável) | Lei 9.608/1998; ECA |
| Cursos, eventos, competições, programas juvenis e bolsas | Elegível, conferindo a idade mínima do organizador | Elegível | Elegível | — |

A aprendizagem vale dos 14 aos 24 anos, sem limite para pessoas com deficiência. O aprendiz menor de idade precisa frequentar a escola enquanto não concluir o ensino médio.

Para quem tem menos de 18 anos, valem também estas proteções:

- proibição de trabalho noturno (das 22 h às 5 h), perigoso ou insalubre;
- proibição das atividades da Lista TIP (Decreto 6.481/2008) e de locais prejudiciais à formação;
- horário compatível com a frequência à escola.

**Prioridades por idade:** para 16 ou 17 anos, a interface recomenda, nesta ordem, jovem aprendiz, estágio, cursos e eventos, competições, programas juvenis, bolsas, voluntariado e, por último, emprego com as proteções acima. Para 14 ou 15 anos, a lista não tem estágio nem emprego. Abaixo de 14, fica só com cursos, competições, programas juvenis e bolsas.

**Idade mínima dos eventos:** quando o organizador informa a idade mínima, o Farol a mostra em cada evento e a compara com a idade do perfil. Se o perfil for mais novo, o evento aparece com um aviso. Quando a fonte não informa, a página diz "Não informado": o Farol não presume que qualquer idade é aceita.

**Outros países:** fora do Brasil e da Europa, enquanto as regras locais não estiverem cadastradas, o resultado para menores em categorias de trabalho é "desconhecido". O sistema nunca presume "elegível".

## Menores de idade na Europa

Na União Europeia, a Diretiva 94/33/CE fixa a idade mínima de trabalho em 15 anos, ou na idade de término da escolaridade obrigatória, se for maior. As regras nacionais variam. Por isso, para 15 a 17 anos o resultado é **condicional**: ele lembra a jornada de referência (8 horas por dia e 40 por semana), a proibição de trabalho noturno e a necessidade de confirmar a lei do país. Trabalho autônomo de menores aparece como inelegível.

## Direitos de trabalho por cidadania e autorização

`deriveWorkRights()` combina as nacionalidades e as autorizações declaradas no perfil:

| Situação | Resultado | Base |
| --- | --- | --- |
| Cidadania de um país | Direito pleno de trabalhar nele | Cidadania |
| Cidadania de um país da UE (ex.: italiana) | Direito pleno nos 27 países da UE, sem visto, com igualdade de tratamento | TFUE, art. 45; Diretiva 2004/38/CE; Regulamento 492/2011 |
| Cidadania da UE e o EEE | Direito pleno na Islândia, em Liechtenstein e na Noruega | Acordo EEE, art. 28 |
| Cidadania da UE e a Suíça | Direito pleno, com autorização de residência emitida a partir do contrato | Acordo UE–Suíça de livre circulação (1999) |
| Cidadania da UE e o Reino Unido | **Não coberto**: desde 2021 é preciso visto, salvo quem tem *settled* ou *pre-settled status* | — |
| Cidadania de país do Mercosul (ex.: brasileira) | **Condicional** na Argentina, Paraguai, Uruguai, Bolívia, Chile, Peru, Colômbia e Equador: é preciso pedir residência temporária de 2 anos antes de trabalhar | Acordo de Residência do Mercosul, Bolívia e Chile (2002) |
| Autorização declarada (residência, visto de trabalho, de estudante, férias-trabalho...) | Pleno, condicional (com restrições) ou expirado (fora da validade) | Declaração da pessoa |

As formalidades de cada caso, como o registro de residência, aparecem junto ao resultado.

**Cidadania não é idioma.** A cidadania europeia dá direito de trabalhar, mas não comprova domínio do idioma local. A exigência de idioma de cada vaga é comparada com os idiomas e níveis declarados no perfil: na elegibilidade da vaga e, com o nível pedido, na análise de compatibilidade da IA. Nas duas, a cidadania nunca conta como domínio do idioma.

**No ranking de países** (Fase 6), os mesmos direitos de trabalho viram uma das cinco partes da nota, separada da parte do idioma. Direito pleno vale 100; residência pelo Mercosul ou autorização com restrições, 70; e quem depende de visto, 10. Uma pessoa com cidadania portuguesa que não fala alemão tem 100 em direito de trabalho na Alemanha e, em idioma, só o que o inglês dela alcança nas vagas de lá ([ADR 0021](adr/0021-ranking-de-paises-explicado-e-por-perfil.md)).

## Testes

As regras têm testes unitários em `tests/unit/eligibility.test.ts` e `tests/unit/work-rights.test.ts`. Eles cobrem as faixas de idade, a matrícula e a jornada reduzida no estágio, a emancipação, a base legal de toda decisão restritiva, os países sem regras cadastradas, a cidadania italiana (UE, EEE e Suíça), o Reino Unido, o Mercosul e as autorizações expiradas.
