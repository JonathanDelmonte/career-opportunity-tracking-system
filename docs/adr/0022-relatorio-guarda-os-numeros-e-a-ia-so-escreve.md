# 0022 — O relatório guarda os números do dia, e a IA só escreve o que o código confere

**Situação:** aceita · dezembro de 2026

## Contexto

Um relatório comparativo serve para decidir e para reler depois. Se ele mudasse a cada leitura das fontes, não daria para saber em que números a decisão se apoiou. Um texto escrito por IA ajuda a cruzar os quadros, mas modelos de linguagem trocam números, arredondam e completam com o que "sabem".

## Decisão

- **O relatório guarda os números, as fontes e as datas do dia em que foi criado.** Ele não muda sozinho. "Refazer com os números de hoje" cria outro e mantém o anterior.
- **O resumo principal é montado pelo código,** com frases feitas a partir dos quadros. O relatório é completo sem nenhuma IA.
- **A leitura por IA é opcional** e usa a chave e a autorização do perfil, como as outras tarefas ([ADR 0012](0012-ia-le-e-o-codigo-decide.md)). Ela recebe só os quadros públicos: o ranking, o direito de trabalho e qualquer outra parte pessoal ficam de fora.
- **Cada frase é conferida antes de aparecer.** Ela sai do texto quando traz:
  - número que não está no relatório, ou está com outra unidade, moeda ou período;
  - número de outro país;
  - queda escrita como alta, ou o contrário;
  - conta feita pela IA, como "o dobro";
  - país, idioma ou tecnologia que o relatório não cita.
- **O que saiu fica registrado,** com o motivo, e a tela mostra. Se nada do resumo passar, a leitura inteira é recusada.
- **PDF e planilha saem da mesma estrutura da tela,** com a fonte de cada linha e os links completos.

## Consequências

- Uma leitura correta às vezes perde uma frase boa, por exemplo a que arredonda um número. É o preço de não publicar número errado.
- A conferência é de números, lugares e nomes. Uma conclusão mal argumentada com números certos passa. A tela avisa que o texto é de uma IA.
- Um relatório antigo continua com a política de vistos e os salários da época. A data aparece no topo.
- Até 50 relatórios por perfil. Eles entram na exportação de dados e são apagados com o perfil.
