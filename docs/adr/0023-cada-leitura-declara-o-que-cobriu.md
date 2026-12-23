# 0023 — Cada leitura declara que parte da fonte cobriu

**Situação:** aceita · dezembro de 2026

## Contexto

Até a Fase 6, o Farol tinha dois tipos de lista: a que vem inteira (quadros de empresas e Remotive), em que uma vaga ausente saiu do ar, e a que vem em páginas (Arbeitnow), em que nada se conclui. As fontes da Fase 7 não cabem nisso:

- **GitHub:** são nove comunidades numa fonte só. Uma pode falhar e as outras não. De cada uma vêm as 100 publicações mais recentes: das mais antigas, nada se sabe.
- **SmartRecruiters:** a lista não traz o texto da vaga. Cada texto custa uma consulta, e há quadros com milhares de vagas.
- **Remote OK:** a API mostra só os últimos dias. Uma vaga some da lista por ficar velha, não por ter sido encerrada.

Encerrar por engano é o pior erro: a pessoa deixa de ver uma vaga aberta, e o acompanhamento avisa que ela fechou.

## Decisão

- **O conector devolve o que leu e o que cobriu.** Cada parte coberta pode ter um prefixo de identificador (uma comunidade) e uma data (o que é mais novo que ela). Uma vaga ausente só é encerrada dentro de uma parte coberta.
- **O que continua na lista e não mudou não é lido de novo.** O conector recebe o que o Farol já guardou e devolve essas vagas à parte: só a data em que foram vistas muda.
- **Dois avisos diferentes.** O limite permanente de uma fonte ("acompanha as 1.000 mais recentes das 4.200") fica guardado como observação e não torna a busca parcial. Uma falha de momento ("sem resposta de uma comunidade") marca a fonte como consultada em parte e a execução como parcial.
- **Cada tipo de fonte tem uma tabela:** listas, consultas e quadros. Uma fonte nova é um conector, uma entrada no catálogo e uma linha na tabela.
- **A espera que a fonte pede é respeitada.** `Retry-After` e a hora de renovação do limite valem mais que o intervalo do Farol.

## Consequências

- Um quadro grande do SmartRecruiters custa uma consulta por página de 100 vagas e até 80 textos por leitura. Num quadro recém-adicionado, as mais recentes chegam com texto, e as outras entram só com título, local e nível.
- Vagas do Remote OK nunca são encerradas pela lista. Elas somem pela idade máxima da operação e pela limpeza de 14 dias.
- Quem escreve um conector precisa decidir o que ele cobre. Na dúvida, a resposta certa é nada.
