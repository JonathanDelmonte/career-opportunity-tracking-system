# 0019 — Eventos públicos guardados uma vez, eventos privados por perfil e aviso do que muda

**Situação:** aceita · dezembro de 2026

## Contexto

Os eventos têm o mesmo problema das vagas ([ADR 0011](0011-vagas-globais-e-resultados-por-perfil.md)): a mesma lista pública serve a vários perfis, e o que cada um faz com ela é pessoal. Há três diferenças:

- Um evento muda. Data, horário e lugar podem ser alterados, e quem já o salvou precisa saber.
- O mesmo evento aparece em várias fontes com nomes um pouco diferentes, e um curso pode ter várias turmas.
- Boa parte do que a pessoa acrescenta revela a vida dela: o calendário pessoal, o link que ela guardou, a busca que fez.

## Decisão

- **`Event` é global para fontes públicas,** com uma linha por `[source, externalId]`. `EventMatch` (o que as operações acharam) e `SavedEvent` (o que a pessoa salvou) pertencem ao perfil.
- **O que a pessoa traz é privado:** links registrados, cadastros à mão, calendários `.ics` e resultados da busca na web levam `ownerProfileId`. Só aquele perfil os vê, e eles saem com ele.
- **Cópias são unidas** pelo endereço oficial ou pelo nome, pela data e pela cidade. A cópia mais antiga é a referência, e é ela que se salva. As datas de um mesmo curso aparecem como um item.
- **O que falta fica à vista.** Sem horário, lugar ou link, ou à espera de conferência, o evento aparece como "informações incompletas", e a página diz o que falta.
- **Toda leitura compara.** Cancelamento, adiamento, data, horário, lugar e formato entram no histórico do evento. Quem o salvou recebe um aviso com tudo o que mudou, uma vez, mesmo que duas fontes contem a mesma novidade.
- **Sumir da lista não é cancelar.** O evento é marcado como fora da fonte, com esse texto. Uma lista que encolhe de repente para menos da metade é ignorada, porque costuma ser falha da fonte.
- **A correção da pessoa vale.** Se ela ajusta um dado à mão, a conferência diária só troca o que mudou na página oficial desde então.
- **O que alguém salvou não é apagado** pela limpeza automática.

## Consequências

- As fontes são lidas uma vez para todas as contas, o que respeita os limites delas e poupa espaço no banco gratuito.
- A união de cópias depende de nome, data e cidade parecidos. Um evento com nomes muito diferentes em duas fontes pode aparecer duas vezes.
- O aviso depende de a fonte informar a mudança. Nas listas sem horário, só mudam a data, o lugar e a situação.
- Os testes de integração cobrem o isolamento dos eventos privados entre contas e entre perfis da mesma conta.
