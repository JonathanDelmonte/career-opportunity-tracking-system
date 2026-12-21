# 0012 — A IA lê e aponta evidências; o código decide a nota e confere o texto

**Situação:** aceita · dezembro de 2026

## Contexto

O pedido exige que a IA nunca invente experiências, qualificações, certificados ou competências. Exige também uma nota explicável, com critérios ponderados, em vez de uma porcentagem arbitrária. Modelos de linguagem erram nos dois pontos: atribuem notas instáveis e às vezes escrevem fatos que não estão no perfil. Uma instrução no pedido reduz esses erros, mas não os impede.

## Decisão

- **Resposta estruturada:** a IA devolve um JSON validado por esquema (`src/modules/ai/schema.ts`), nunca texto livre. Fora do formato, a resposta é recusada.
- **Evidências por código:** cada item do perfil vai para a IA com um código curto (`S1` competência, `E1` experiência, `P1` projeto, `F1` formação, `C1` certificação, `L1` idioma). Na análise, a IA lista os requisitos do anúncio e os códigos que servem de evidência. O código traduz os códigos de volta para os itens reais e descarta os que não existem.
- **A nota é do código** (`src/modules/ai/analysis/scoring.ts`), com critérios ponderados:

  | Critério | Peso |
  | --- | --- |
  | Requisitos obrigatórios | 35 |
  | Requisitos desejáveis | 15 |
  | Experiência e nível | 15 |
  | Idiomas | 15 |
  | Formação | 10 |
  | Preferências | 10 |

  - **Critério sem dados:** sai da conta, e os pesos dos demais são redistribuídos.
  - **Idiomas, formação e tempo de experiência:** vêm dos dados do perfil, não da opinião da IA.
  - **Requisitos técnicos:** uma competência "em desenvolvimento" nunca conta como domínio, e uma tecnologia ausente do perfil deixa o requisito "em parte".
  - **Notas da IA:** quando o código muda a avaliação, a nota da IA é descartada.
- **Verificador de fidelidade** (`src/modules/ai/verifier.ts`): todo texto gerado (currículo, carta, resposta) passa por ele, frase por frase. Uma frase sai quando:
  - cita uma tecnologia, ferramenta ou certificação que não está no perfil;
  - traz um número que não aparece no perfil;
  - afirma domínio de uma competência em desenvolvimento;
  - sobe o nível do cargo;
  - afirma um idioma ou um nível de idioma que o perfil não tem.

  A base é um dicionário de termos com grafias equivalentes (`src/modules/ai/lexicon.ts`). O que sai fica registrado com o motivo e aparece para a pessoa.
- **O que vem de fora da IA:** o nome da pessoa nunca vai para a IA e é posto pelo código na assinatura. O currículo principal nunca é alterado: o resultado vira um currículo novo.

## Consequências

- A nota é reproduzível a partir da leitura do anúncio e mostra os pontos de cada critério. A pessoa vê por que uma vaga ficou com 78% e não com 90%.
- Uma afirmação inventada que cite tecnologia, número, nível de cargo ou idioma não chega ao documento, mesmo que o modelo ignore as instruções.
- **O verificador é conservador:** pode retirar uma frase verdadeira escrita de outro jeito. Também não pega afirmações inventadas que não citem nada verificável. Por isso, todo texto continua sendo um rascunho para revisão.
- **Termos novos:** uma tecnologia fora do dicionário só é conferida quando a própria IA a declara como termo do requisito. Acrescentar termos ao dicionário melhora a conferência.
