# 0028 — Buscas leem só o que mudou, e telas só o que mostram

**Situação:** aceita · dezembro de 2026

## Contexto

Na hospedagem gratuita, o que falta primeiro não é velocidade: são os limites do mês. O banco transfere até 5 GB, e cada tela montada conta como uso do servidor. Medimos o Farol num banco de teste com 10 mil vagas, 3 mil resultados de um perfil, 170 candidaturas e 1.600 eventos, contando as consultas, os dados lidos do banco e os pedidos do navegador. Apareceram quatro problemas:

- **Cada busca automática relia tudo.** A avaliação incremental existia, mas nunca valia: comparava a hora em que a operação mudou, e a própria execução muda a operação. Três operações liam 6,5 MB por rodada, cerca de 9 GB por mês.
- **Cada tela pedia outras quarenta ou sessenta.** O Next.js pré-carrega todo link visível. Como toda tela é montada na hora, com os dados da pessoa, cada link virava uma chamada ao servidor.
- **Uma mudança no perfil travava a lista de vagas por 12 segundos,** enquanto a elegibilidade de 3 mil resultados era refeita e gravada linha por linha.
- **A exportação da conta era montada inteira na memória.** Uma resposta comum da Vercel vai até [4,5 MB](https://vercel.com/docs/functions/limitations), e a de teste tinha 34 MB: numa conta grande, a pessoa não conseguiria baixar os próprios dados.

## Decisão

- **A operação guarda a impressão dos critérios de cada fonte.** Se eles não mudaram, a execução avalia só as vagas novas ou alteradas. Uma vez por dia, ela reavalia a fonte inteira, porque uma versão nova do Farol pode ter mudado o filtro.
- **A elegibilidade vencida é refeita onde é usada.** A lista refaz só as vagas que está mostrando ou contando, vagas iguais são avaliadas uma vez, e a gravação vai num comando só.
- **Arquivos grandes saem em partes.** A exportação lê o banco em páginas enquanto escreve, com o mesmo conteúdo de antes.
- **Links não pré-carregam a tela.** O clique acende uma barra fina no topo até a tela chegar. No celular, o menu fica aberto até lá.
- **Cada lista pede só as colunas que mostra.** Contagens e agrupamentos são feitos pelo banco.
- **A prévia do currículo usa um recorte da fonte,** com as letras latinas e a mesma largura da original. A fonte inteira só é baixada quando o texto tem outras letras, como as gregas. O PDF continua com a fonte inteira.

## Consequências

- As buscas automáticas de três operações passam de cerca de 9 GB para cerca de 0,3 GB por mês lidos do banco. Os números das telas estão em [02 — Arquitetura](../02-arquitetura.md#desempenho).
- Todo critério novo de uma operação precisa entrar em `criteriaOf` (`src/modules/search/runner.ts`). Fora dele, uma mudança só vale na reavaliação do dia.
- Um clique sempre espera o servidor. Em troca, abrir uma tela custa uma chamada, e não dezenas.
- Se a exportação falhar no meio, o navegador mostra o erro do download, e o registro do servidor guarda o motivo.
- Todo link interno usa `src/components/ui/link.tsx`, e não o do Next.js.
- Uma letra nova no recorte da fonte pede rodar `assets/fonts/curriculo-web/gerar.py` e repetir a lista em `resume-document.tsx`.
