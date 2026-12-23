# Relatório da Fase 5 — Eventos

Dezembro de 2026.

## O que foi desenvolvido

O princípio desta fase: **o Farol procura onde a leitura automática é permitida, aceita o que a pessoa traz do resto e cuida das datas.**

**Descobrir eventos**
- A pessoa escreve o que procura, como "Workshops gratuitos de inteligência artificial na Europa", ou usa os filtros. O Farol transforma a frase em filtros, sem IA, e mostra o que entendeu para a pessoa corrigir.
- **Filtros:** assunto, tipo, cidade, estado, país ou região, período, formato (presencial, online ou híbrido), só gratuitos, idioma, palavras e países a evitar.
- **20 categorias:** as 19 pedidas e Congressos. Workshops, Congressos, Empreendedorismo e Tecnologia têm página própria no menu.
- **Busca com pouco resultado não acaba ali.** A tela mostra o que há por perto, com a contagem real: no estado, no país, online, em outro período, com preço ou em outros assuntos.
- A tela diz quais fontes foram lidas, quais ainda estão sendo lidas e quais não responderam.

**Fontes** ([ADR 0017](adr/0017-eventos-de-fontes-abertas-e-da-propria-pessoa.md))
- **Seis fontes abertas, sem chave:** confs.tech, developers.events, Agenda Tech Brasil, lojas estaduais do Sebrae, OpenAgenda e Luma.
- **Agendas que a pessoa acompanha:** uma cidade do Luma, um grupo do Meetup ou qualquer calendário `.ics`, como o de uma universidade.
- **Registrar por link:** a pessoa cola a página do evento, inclusive de Sympla, Even3, Doity e Eventbrite. O Farol lê os dados publicados e pede só o que faltar. Também dá para cadastrar à mão.
- **Busca na web, opcional,** com a chave gratuita da pessoa na Tavily. Com a IA autorizada, ela lê os eventos nas páginas encontradas, e o código recusa o que não estiver escrito nelas.
- O mesmo evento em duas fontes aparece uma vez. As datas de um mesmo curso ficam juntas.

**Em cada evento**
- Todas as informações pedidas: nome, descrição, categoria, data, horário, local, cidade, país, formato, preço, organizador, público, requisitos, idade mínima, link oficial, inscrição, prazo e data da última conferência. O que a fonte não informa aparece como "Não informado".
- **Confirmado ou com informações incompletas:** a página diz o que falta, como o horário ou o lugar.
- Quando o perfil é mais novo que a idade mínima, o Farol avisa.

**Calendário**
- Visões por mês, semana e dia, com os eventos salvos, os prazos de inscrição e as entrevistas e tarefas das candidaturas.
- Em cada evento: salvar, marcar interesse, inscrição ou presença e escrever observações.
- **Lembretes criados ao salvar:** sete, três e um dia antes, no dia e perto do fim das inscrições. Tudo é ajustável por perfil e por evento, inclusive em minutos ou com data marcada.
- **Aviso do que muda:** cancelamento, adiamento, data, horário, local ou formato. Os lembretes são refeitos sozinhos, e a página guarda o histórico ([ADR 0019](adr/0019-eventos-publicos-privados-e-aviso-de-mudancas.md)).

**Outros calendários** ([ADR 0018](adr/0018-calendario-proprio-e-assinatura-por-endereco-privado.md))
- **Endereço privado de assinatura,** para o Google Agenda, o Outlook e o calendário do celular lerem os eventos salvos. Pode ser trocado ou desligado na hora.
- Botões para adicionar um evento ao Google Agenda ou ao Outlook e arquivo `.ics` com um evento ou com todos.

**Operações de eventos**
- Uma busca pode virar uma operação, que roda sozinha a cada 6, 12 ou 24 horas ou uma vez por semana e avisa só do que é novo. Usa as mesmas telas e o mesmo histórico das operações de vagas.

**Autorização e privacidade**
- As buscas automáticas de eventos têm autorização própria, por perfil. No perfil de menor, só depois da autorização do responsável.
- Links, cadastros, agendas `.ics`, buscas na web e observações ficam só no perfil.
- Política de privacidade na versão `2026-12-22.3`. Cada pessoa vê só o que mudou desde a versão que aceitou.
- A exportação de dados inclui os eventos, e a exclusão da conta apaga tudo o que é dela.

**Documentação**
- Os dez guias atualizados, com três decisões novas (ADRs 0017, 0018 e 0019).

## O que está funcionando

Verificado nesta fase:

- `npm run typecheck` e `npm run lint` sem erros nem avisos, e `npm run build` aprovado.
- **675 testes unitários** (41 arquivos) e **291 testes de integração** (22 arquivos), aprovados. Os novos cobrem:
  - a leitura de frases em português: lugares, períodos, preço, formato e categorias;
  - cada fonte, com respostas gravadas e sem dados pessoais;
  - a união de cópias, as datas repetidas e o que falta em cada evento;
  - mudanças, cancelamentos e listas que encolhem por falha da fonte;
  - lembretes, com fusos horários, prazos e mudança de data;
  - calendários `.ics`, na escrita e na leitura;
  - a conferência do que a IA lê nas páginas;
  - isolamento entre contas e perfis, exportação, exclusão e rotação de chaves.
- **Telas,** no build de produção: 66 verificações da Fase 5 no computador e as mesmas 66 no celular, mais 74 das fases anteriores, sem erros no navegador.
- **Extensão:** as 44 verificações do leitor de formulários e 60 da extensão completa continuam aprovadas.
- **Migração:** aplicada sobre um banco da Fase 4, sem perder nenhuma linha.

**Buscas reais,** feitas em 22/12/2026 nas fontes abertas:

| Busca | Resultado |
| --- | --- |
| Eventos de empreendedorismo em São Paulo nos próximos 60 dias | 1 evento, gratuito, do Sebrae |
| Workshops gratuitos de inteligência artificial na Europa | Nenhum que diga ser gratuito. O Farol ofereceu os 14 que não informam o preço |
| Eventos de desenvolvimento de software em Juiz de Fora | Nenhum. O Farol ofereceu 1 em Minas Gerais, 5 no Brasil e 48 online |
| Oficinas gratuitas de inteligência artificial no Brasil | 9 eventos, em Goiás, Mato Grosso do Sul, Rio de Janeiro e Bahia |

A lista do que já está guardado aparece em menos de um segundo. A leitura das fontes continua em segundo plano: cerca de 20 segundos para um estado e um minuto e meio para o Brasil. Nesse tempo, 22 das 27 lojas do Sebrae foram lidas; as outras entram nas rodadas seguintes.

Correções feitas durante a verificação, em partes de fases anteriores:

- O painel **Busca automática** nunca mostrava a situação das fontes. O erro vinha da Fase 2.
- Aceitar a nova política levava sempre ao painel. Agora a pessoa volta para onde estava.
- Em telas de celular, várias páginas com cartões passavam da largura da tela.
- Na janela **Registrar vaga por link**, o conteúdo encostava nas bordas.
- Fontes sem chave pediam para conferir a chave de API quando falhavam.

E em partes novas, antes da publicação:

- Uma busca com mais de uma categoria perdia tudo o que vinha depois da primeira.
- O país do perfil continuava valendo quando a pessoa escolhia uma cidade de outro país.
- Vários lembretes atrasados do mesmo evento geravam vários avisos. Agora geram um.
- As operações traziam também eventos de agendas que só outro perfil acompanhava. Agora usam só as do próprio perfil.

## Como testar

1. Entre no Farol e aceite a nova versão da política. A tela lista o que mudou.
2. Abra **Eventos → Descobrir eventos** e escreva "Oficinas gratuitas de inteligência artificial no Brasil". Confira os filtros que o Farol montou. A lista cresce enquanto as fontes são lidas.
3. Abra um evento e clique em **Salvar**. Veja os lembretes criados e mude um deles.
4. Clique em **Registrar por link** e cole a página de um evento da Sympla ou do Even3.
5. Abra **Calendário** e alterne entre mês, semana e dia.
6. Em **Calendário → Lembretes e assinatura**, confira o fuso e os dias de antecedência. No Farol publicado, crie o endereço de assinatura e adicione ao Google Agenda pelo computador.
7. Em **Agendas**, acompanhe um grupo do Meetup ou cole um calendário `.ics`.
8. Salve uma busca como operação e use **Buscar agora**.
9. Rode os testes:

   ```bash
   npm test
   ```

   ```bash
   npm run test:integration
   ```

   Nenhum deles acessa a internet.

## Quais integrações estão conectadas

**Novas nesta fase:**
- **Fontes de eventos, sem chave:** confs.tech, developers.events, Agenda Tech Brasil, Sebrae, OpenAgenda e Luma.
- **Agendas escolhidas pela pessoa:** cidades do Luma, grupos do Meetup e qualquer calendário `.ics`.
- **Tavily,** para a busca na web, com a chave gratuita da pessoa.
- **Google Agenda, Outlook e calendários do celular,** por assinatura, link ou arquivo.

**Continuam:** as oito fontes de vagas, os alertas por e-mail, o registro por link, os quatro provedores de IA, a extensão, o envio pelo Gmail e o agendador, que agora também cuida dos eventos.

**Ainda não conectados:** Google Agenda e Outlook por autorização direta, leitura de respostas por e-mail e notificações fora do Farol.

**Ficou de fora:** o Ticketmaster, que estava no roteiro. A API dele cobre shows, esportes e teatro, e quase nada de eventos profissionais.

## Quais limitações permanecem

**Fontes**
- **O Brasil tem poucas fontes abertas.** Sem o Sebrae, todas somavam 10 eventos futuros no país.
- **O Sebrae publica eventos em 15 dos 27 estados.** Não há nenhum em Minas Gerais, no Paraná, em Santa Catarina, no Rio Grande do Sul, no Distrito Federal nem em outros sete. A lista de cada loja pode levar alguns dias para mostrar um evento novo.
- **Sympla, Even3, Doity e Eventbrite não entram na busca automática,** porque os termos proíbem ou não há busca pública. O caminho é colar o link, ou usar a busca na web, que encontra as páginas.
- As listas de tecnologia não informam horário nem preço. Esses eventos aparecem com informações incompletas.
- **Uso pessoal:** o developers.events não permite uso comercial, e o Sebrae e a Agenda Tech Brasil exigem autorização. Isso precisa ser resolvido antes de vender o Farol.
- A página de termos do Meetup recusa leitura automática e não pôde ser conferida. Por isso o Farol só lê os grupos que a pessoa escolher.

**Lembretes e calendários**
- Os lembretes aparecem só dentro do Farol. E-mail e celular ficam para a Fase 7.
- Eles dependem do agendador: saem até 15 minutos antes ou cerca de 30 minutos depois da hora marcada.
- O Google Agenda decide quando reler a assinatura, e isso pode levar de 12 a 24 horas. A assinatura só funciona com o Farol publicado na internet.
- O Farol só avisa de uma mudança quando a fonte ou a página oficial a informa.

**O que ainda não foi testado de verdade**
- **Tavily e IA:** os testes usaram respostas simuladas.
- **Assinatura:** o formato foi conferido por testes, e não numa conta real do Google ou do Outlook.

**Projeto**
- As categorias são escolhidas por regras, e um evento com nome vago pode ficar sem categoria. A tela mostra quantos ficaram assim e deixa ver a lista.
- A suíte completa de ponta a ponta continua fora do repositório.
- **Publicação:** a Vercel publica sozinha cada commit da `main`, e o deploy desta fase terminou com sucesso, segundo o GitHub. O Farol publicado não foi aberto nem testado, porque depende da conta do dono.

## Quais são os próximos passos

1. Entrar no Farol publicado, aceitar a nova política e conferir o fuso e os lembretes do perfil.
2. Em **Configurações → Integrações**, conferir se o painel **Busca automática** mostra uma rodada recente. Os lembretes e as operações dependem dela.
3. Criar a assinatura do calendário **a partir do Farol publicado** e adicionar ao Google Agenda.
4. Acompanhar as agendas que interessam: grupos do Meetup, universidade, comunidades.
5. Se quiser cobrir melhor o Brasil, cadastrar a chave gratuita da Tavily.
6. Iniciar a Fase 6, de inteligência de mercado: países, profissões, salários e tendências, com a fonte, a data e o tamanho da amostra de cada número.
