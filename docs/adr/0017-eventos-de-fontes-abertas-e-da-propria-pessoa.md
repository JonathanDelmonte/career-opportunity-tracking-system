# 0017 — Eventos vêm de fontes abertas e do que a própria pessoa traz

**Situação:** aceita · dezembro de 2026

## Contexto

A pessoa quer escrever "Eventos de empreendedorismo em São Paulo nos próximos 60 dias" e receber uma lista. Mas quase todos os sites de eventos usados no Brasil fecham essa porta: a Sympla só atende organizadores, o Eventbrite encerrou a busca pública da API, e Even3 e Doity proíbem a coleta automatizada nos termos. O [ADR 0006](0006-conectores-somente-fontes-oficiais.md) já proíbe raspagem.

Em dezembro de 2026, as fontes que permitem a leitura automática foram conferidas uma a uma:

- As listas abertas de tecnologia e a base francesa do OpenAgenda somam dezenas de milhares de eventos futuros, mas só **10 no Brasil**.
- As lojas estaduais do Sebrae declaram no `robots.txt` a lista das páginas de eventos. Eram 302 páginas, em 15 dos 27 estados. Os termos permitem o uso pessoal com a citação da fonte.
- O Ticketmaster, previsto no roteiro, tem API gratuita, mas cobre shows, esportes e teatro.

## Decisão

- **Fontes automáticas só com permissão clara:** dados abertos, repositórios públicos, calendários `.ics` que o site oferece ou a lista de páginas que ele declara no `robots.txt`. Hoje são seis: confs.tech, developers.events, Agenda Tech Brasil, Sebrae, OpenAgenda e Luma. O Ticketmaster ficou de fora.
- **O que as fontes não cobrem vem da pessoa.** Ela pode colar o link de um evento, cadastrar à mão ou acompanhar uma agenda: uma cidade do Luma, um grupo do Meetup ou qualquer calendário `.ics`.
- **Página aberta a pedido não é coleta.** Quando a pessoa cola um link da Sympla, do Even3, do Doity ou do Eventbrite, o Farol abre aquela página uma vez, guarda só os fatos (nome, data, lugar e preço) e não a relê sozinho.
- **Busca na web opcional,** com a chave gratuita da própria pessoa na Tavily. Ela recebe só o assunto, o lugar e o período, mostrados na tela antes.
- **A frase é lida por regras, sem IA.** Ela vira filtros que a pessoa vê e corrige. Funciona sem chave e na hora.
- **A IA lê páginas, e o código confere.** Nas páginas achadas na web, a IA aponta os eventos, e o código recusa os que não têm o nome e a data na página. O evento só conta como confirmado depois que a pessoa confere, na linha do [ADR 0012](0012-ia-le-e-o-codigo-decide.md).
- **Uma busca vazia mostra o que há por perto,** com contagens reais: outro lugar, online, outro período, outro assunto ou com preço. O Farol diz quais fontes leu e quais ainda faltam.

## Consequências

- Os resultados são bons na Europa e fracos no Brasil. Em Minas Gerais e em outros 11 estados, o Sebrae não publica eventos, e o principal caminho é o link colado ou a busca na web. A interface diz isso.
- As buscas funcionam sem nenhuma chave e sem custo.
- O developers.events (CC BY-NC) não permite uso comercial, e o Sebrae e a Agenda Tech Brasil exigem autorização. Um produto pago precisa dessas autorizações ou de desligar as três fontes.
- A lista de cada loja do Sebrae pode ficar dias sem atualizar. Por isso, um evento que some da lista não é tratado como cancelado: só a página dele decide.
- Cada fonte nova precisa da mesma conferência de termos, `robots.txt` e licença, registrada em [06 — Fontes e integrações](../06-fontes-e-integracoes.md#eventos-fase-5).
