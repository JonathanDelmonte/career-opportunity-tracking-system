# 0018 — Calendário e lembretes próprios, com assinatura por endereço privado

**Situação:** aceita · dezembro de 2026. Na Fase 7, a gravação direta por OAuth entrou como opção ([ADR 0025](0025-gravar-num-calendario-proprio-com-o-login-da-pessoa.md)), e os lembretes também saem do Farol ([ADR 0024](0024-avisos-por-canais-da-propria-pessoa.md))

## Contexto

O calendário precisa de lembretes, de visões por mês, semana e dia e de ligação com o Google Agenda e outros aplicativos. E a pessoa não deve depender da memória nem de outro serviço para saber das datas.

Gravar direto no Google Agenda ou no Outlook exige OAuth. Num app pessoal sem verificação do Google, os tokens de atualização expiram em 7 dias no modo de teste, como já registrado no [ADR 0010](0010-alertas-por-email-com-apps-script.md). O Farol também passaria a guardar um acesso à conta da pessoa.

Os aplicativos de calendário aceitam outra forma: assinar um endereço `.ics`, que eles releem sozinhos. O Google decide quando reler, e há relatos de 12 a 24 horas de espera. Não há garantia de que os avisos de um calendário assinado funcionem.

## Decisão

- **O calendário do Farol é o principal.** Ele mostra os eventos salvos, os prazos de inscrição e as entrevistas e tarefas das candidaturas.
- **Os lembretes são do Farol.** Ao salvar um evento, ele cria avisos para sete, três e um dia antes e para o dia, além dos do prazo de inscrição. A pessoa muda os padrões do perfil ou de um evento. Quando a data muda, os lembretes são refeitos.
- **Assinatura por endereço privado:** cada perfil pode criar um endereço `.ics` com 256 bits aleatórios. O banco guarda só o resumo SHA-256 e os 4 últimos caracteres. A pessoa pode trocar ou desligar o endereço, e ele para na hora. As entrevistas e tarefas só entram se ela pedir, e as observações nunca entram.
- **Também há arquivo e links:** um `.ics` com um evento ou com todos e botões para abrir o Google Agenda e o Outlook com o evento preenchido.
- **O `.ics` é escrito pelo Farol,** num formato pequeno e com horários em UTC. A leitura de calendários de terceiros, bem mais variada, usa a biblioteca `ical.js`.
- **OAuth fica para a Fase 7,** como opção para quem quiser atualização imediata.

## Consequências

- Nenhuma credencial do Google ou da Microsoft passa pelo Farol.
- Quem tiver o endereço vê os eventos salvos. A tela avisa disso, mostra a última leitura e permite trocar o endereço.
- A assinatura só funciona com o Farol publicado em `https://`. No computador, a tela explica isso e oferece o arquivo.
- Uma mudança aparece na hora no Farol e pode demorar no Google Agenda.
- Até a Fase 7, os lembretes aparecem só dentro do Farol. Eles dependem da rodada do agendador, a cada 30 minutos: saem até 15 minutos antes ou cerca de 30 minutos depois da hora marcada.
