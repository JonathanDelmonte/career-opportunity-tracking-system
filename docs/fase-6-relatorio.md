# Relatório da Fase 6 — Inteligência de mercado

Dezembro de 2026.

## O que foi desenvolvido

O princípio desta fase: **todo número diz de onde veio, de quando é e quanto dá para confiar, e o melhor país depende de quem pergunta.**

**Mercado de trabalho**
- Tendência dos anúncios de vagas de tecnologia em seis países, desde 2020, e as áreas que crescem ou encolhem.
- Países com mais profissionais de tecnologia, países com mais vagas abertas, trabalho remoto e anúncios que citam inteligência artificial.
- **Tecnologias:** linguagens, bancos de dados, nuvem e frameworks mais usados, a evolução desde 2021, as linguagens mais usadas em cada país e as mais pedidas por profissão.
- **O que as vagas pedem:** idiomas, diploma, nível, modalidade, patrocínio de visto, tecnologias e as empresas que mais contratam, nas vagas que o Farol já leu.

**Análise de países** ([ADR 0021](adr/0021-ranking-de-paises-explicado-e-por-perfil.md))
- **Ranking para cada perfil,** em cinco partes: salário que sobra depois do imposto e do custo de vida, demanda, concorrência, idioma e direito de trabalho. Cada parte tem um peso de 0 a 5, que a pessoa muda.
- **A conta fica aberta:** cada parte mostra os números usados, a fonte e a confiança. O que falta sai da conta e é listado; nunca vira zero.
- **Cidadania e idioma são partes separadas.** Um passaporte europeu abre o direito de trabalho, mas não muda a nota do idioma.
- Página de cada país, com a nota explicada, as condições para estrangeiros e a comparação com o Brasil.
- **Lado a lado:** Brasil, União Europeia, Estados Unidos, Canadá e Reino Unido já prontos, ou outros países à escolha, até seis.
- **Condições para profissionais estrangeiros:** vistos, salários mínimos e regras lidos nas páginas oficiais, com o link e a data.

**Profissões**
- 14 profissões de tecnologia, em ordem de crescimento, salário ou vagas lidas.
- Em cada uma: salários por país e por experiência, faixa do que ganham os 10% de baixo e os 10% de cima, projeção de dez anos, formação e tecnologias.

**Relatórios** ([ADR 0022](adr/0022-relatorio-guarda-os-numeros-e-a-ia-so-escreve.md))
- Comparação de países ou panorama de uma profissão, com os números do dia. O relatório não muda sozinho; dá para refazer com os números de hoje.
- PDF e planilha com todos os quadros, as fontes e as licenças.
- **Leitura por IA, opcional.** Ela recebe só os quadros públicos. O Farol confere cada frase e tira as que trazem número, país ou tecnologia que não está no relatório.

**Fontes e método** ([ADR 0020](adr/0020-numeros-de-mercado-com-fonte-data-e-confianca.md))
- Uma tela com as 23 fontes: o que o Farol usa, a última leitura, a licença, a citação e o que cada uma não mostra.
- A confiança (alta, média ou baixa) é calculada e vem com o motivo: tipo de fonte, idade do dado, tamanho da amostra e ressalvas da própria fonte.

**Autorização e privacidade**
- As fontes não recebem nada sobre a pessoa. A nota é calculada dentro do Farol.
- Política de privacidade na versão `2026-12-23`. Cada pessoa vê só o que mudou desde a versão que aceitou.
- A exportação de dados inclui a profissão, os pesos e os relatórios. Excluir o perfil ou a conta apaga tudo.

**Documentação**
- Os dez guias atualizados, com três decisões novas (ADRs 0020, 0021 e 0022).

## O que está funcionando

Verificado nesta fase:

- `npm run typecheck` e `npm run lint` sem erros nem avisos, e `npm run build` aprovado.
- **829 testes unitários** (45 arquivos) e **332 testes de integração** (25 arquivos), aprovados. Os novos cobrem:
  - cada fonte, com respostas reais gravadas e reduzidas;
  - fonte que falha ou que devolve muito menos do que deveria: os números anteriores continuam, com o motivo à vista;
  - a confiança, a idade do dado e o tamanho mínimo da amostra;
  - imposto do Brasil e dos outros países, custo de vida e poder de compra;
  - a nota dos países para cidadanias, idiomas e idades diferentes, e o que acontece quando falta um dado;
  - relatórios, PDF, planilha e a conferência do texto da IA;
  - isolamento entre contas e perfis, exportação e exclusão.
- **Telas,** no build de produção: 17 roteiros da Fase 6 no computador e os mesmos 17 no celular, mais uma passada por 105 telas de mercado em cada tamanho, sem erros no navegador, links quebrados nem texto cortado. As 66 verificações da Fase 5 em cada tamanho e 79 das fases anteriores continuam aprovadas.
- **Larguras intermediárias,** de 768 a 1920 pixels: nada passa da borda.
- **Extensão:** as 44 verificações do leitor de formulários e a conexão com o Farol continuam aprovadas.
- **Migração:** aplicada sobre um banco da Fase 5, com 4.324 linhas em 57 tabelas, sem perder nenhuma.
- **Banco gratuito:** os números de mercado ocupam 3,5 MB. A tela mais pesada lê 431 KB na primeira vez e depois usa a memória do servidor.

**Leitura real das fontes,** em 23/12/2026: as 23 responderam, com cerca de 14 mil números, em 12 segundos num banco vazio.

**O mesmo ranking, para quatro perfis fictícios que moram no Brasil:**

| Perfil | Cinco primeiros |
| --- | --- |
| Cidadania brasileira, inglês B1 | Brasil 61, Estados Unidos 55, Colômbia 53, Irlanda 53, Bulgária 51 |
| Cidadania brasileira, inglês C1 | Estados Unidos 68, Irlanda 66, Austrália 62, Brasil 61, Colômbia 61 |
| Cidadania brasileira e portuguesa, inglês B1 | Irlanda 75, Bulgária 73, Portugal 73, Suíça 69, Países Baixos 68 |
| Cidadania brasileira e portuguesa, inglês C1 | Irlanda 89, Bulgária 81, Países Baixos 81, Suíça 78, Polônia 76 |

Na Alemanha, a cidadania portuguesa leva o direito de trabalho de 10 para 100. O idioma continua em 32, com inglês B1 e sem alemão: é o que o inglês alcança nas vagas de lá.

**O salário nominal engana:** a mediana declarada nos Estados Unidos é cinco vezes a do Brasil (US$ 154.000 contra US$ 30.123 por ano). Depois do imposto e do custo de vida, ela compra 2,2 vezes mais: o mesmo que R$ 22.973 por mês no Brasil, contra R$ 10.377.

Correções feitas durante a verificação, antes da publicação:

- A conferência da leitura por IA aceitava "cresceu 4%" só porque o relatório tinha quatro países. Agora o valor precisa bater com a unidade, a moeda e o período.
- A mesma conferência derrubava uma frase correta quando ela citava o Brasil só como referência de compra.
- Um único número de confiança baixa rebaixava o quadro inteiro.
- **Voltar aos pesos padrão** sumia no clique, antes de salvar.
- A fonte **Vagas lidas pelo Farol** levava um link interno ao PDF e à planilha, que não abriria fora do Farol.
- Vagas de engenharia elétrica, vendas e design entravam como tecnologia, e "Dockerfile" aparecia como linguagem.
- Em telas de notebook, os textos embaixo das barras do ranking saíam cortados.

## Como testar

1. Entre no Farol e aceite a nova versão da política. A tela lista o que mudou.
2. Abra **Inteligência → Mercado de trabalho**. Na primeira vez, o Farol lê as fontes, e a página se atualiza sozinha.
3. Abra **Análise de países**. Clique em um país para ver a conta. Mude os pesos em **O que pesa na nota** e veja a ordem mudar.
4. Confira os idiomas e as nacionalidades do perfil. Se faltar algum, a tela avisa e oferece o link.
5. Em **Lado a lado**, veja os cinco mercados e troque os países.
6. Abra **Profissões em alta**, escolha uma e clique em **Usar nas comparações**.
7. Em **Relatórios**, crie uma comparação. Baixe o PDF e a planilha. Com a IA autorizada, peça a leitura.
8. Em **Fontes e método**, confira a última leitura de cada fonte.
9. Rode os testes:

   ```bash
   npm test
   ```

   ```bash
   npm run test:integration
   ```

   Nenhum deles acessa a internet.

## Quais integrações estão conectadas

**Novas nesta fase, todas sem chave:**
- **Lidas direto:** Banco Mundial, OIT, Eurostat (cinco conjuntos), OCDE, IBGE, Statistics Canada (dois), ONS do Reino Unido, Indeed Hiring Lab (três), GitHub Innovation Graph e Stack Overflow.
- **Em arquivo, com o projeto:** salários e projeções do BLS, O*NET, salários do ONS, Job Bank do Canadá e remuneração da pesquisa do Stack Overflow.
- **Páginas oficiais de imigração,** conferidas à mão: Alemanha, Portugal, França, Países Baixos, Irlanda, Reino Unido, Canadá, Estados Unidos e a regra geral da União Europeia.

**Continuam:** as fontes de vagas e de eventos, os alertas por e-mail, o registro por link, os quatro provedores de IA, a extensão, o envio pelo Gmail, a assinatura do calendário e o agendador, que agora também lê as estatísticas.

**Ainda não conectados:** Google Agenda e Outlook por autorização direta, leitura de respostas por e-mail e notificações fora do Farol.

**Ficaram de fora:** as vagas da Adzuna e do Jooble não entram nos números de mercado. Os termos da Adzuna exigem licença comercial para publicar números feitos a partir dos anúncios, e os do Jooble não puderam ser lidos.

## Quais limitações permanecem

**Dados**
- **O salário comparável entre países vem de uma pesquisa voluntária,** a do Stack Overflow de 2025. Quem ganha mais e fala inglês costuma aparecer mais. Por isso a confiança da nota nunca passa de média. As respostas individuais de 2026 ainda não foram publicadas.
- **No Brasil, o salário oficial por profissão é do Censo de 2022,** sem correção pela inflação.
- **Não há contagem aberta de vagas de tecnologia no Brasil nem nos Estados Unidos.** A tela mostra as da Europa, do Reino Unido e do Canadá, e a tendência dos anúncios do Indeed em seis países, sem o Brasil.
- **17 dos 53 países ficam sem nota,** porque falta o imposto sobre o salário, o emprego em tecnologia ou um número mínimo de respostas na pesquisa de salários. Entre eles estão Japão, Coreia do Sul, Índia, Argentina e Uruguai. A tela diz o que falta em cada um.
- As vagas lidas pelo Farol são uma amostra pequena (389 de tecnologia nos testes) e pesam para o trabalho remoto e o inglês. No Farol publicado, a amostra depende das suas operações.
- A concorrência usa o desemprego geral: não há uma taxa só de tecnologia para todos os países.
- O imposto considera uma pessoa solteira e sem filhos, sem regimes especiais para estrangeiros nem impostos sobre consumo.

**Atualização à mão**
- As regras de visto e as tabelas de imposto do Brasil precisam de conferência todo ano, em geral em janeiro.
- As cinco fontes em arquivo só mudam quando alguém roda `npm run market:snapshots`.

**Alcance**
- Só tecnologia, por enquanto. Outra área entra com as profissões dela e os códigos de cada país.
- Só oito países têm os vistos lidos um a um. Nos outros da União Europeia aparece a regra geral do Cartão Azul, que não vale na Dinamarca nem na Irlanda. Nos demais, só o link oficial.

**O que ainda não foi testado de verdade**
- **A leitura por IA:** os testes usaram respostas simuladas. A conferência das frases foi testada também com um relatório de números reais.

**Projeto**
- A suíte completa de ponta a ponta continua fora do repositório.
- **Publicação:** a Vercel publica sozinha cada commit da `main` e aplica a migração. O Farol publicado não foi aberto nem testado nesta fase, porque depende da conta do dono.

## Quais são os próximos passos

1. Entrar no Farol publicado, aceitar a nova política e abrir **Inteligência → Mercado de trabalho**, para a primeira leitura das fontes.
2. Conferir os idiomas, as nacionalidades e as autorizações de trabalho de cada perfil. Com os pesos padrão, metade da nota depende deles.
3. Escolher a profissão das comparações e ajustar os pesos.
4. Criar um relatório com os países que interessam, para ter uma referência com data.
5. Se quiser o texto por IA, cadastrar a chave gratuita do Groq e autorizar o uso no perfil.
6. Iniciar a Fase 7, de expansão: notificações por e-mail e no celular, gravação direta no Google Agenda e no Outlook, leitura de respostas das empresas e novos conectores.
