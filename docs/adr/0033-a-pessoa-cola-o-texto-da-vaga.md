# 0033 — Quando só chega o resumo, a pessoa cola o texto da vaga

**Situação:** aceita · dezembro de 2026

## Contexto

A análise de compatibilidade, o currículo personalizado e a carta partem do texto do anúncio. Em alguns caminhos, ele não chega:

- os alertas por e-mail trazem só título, empresa e lugar;
- os links do LinkedIn, do Indeed e do Glassdoor trazem só o que a pessoa digita, porque os termos desses sites proíbem a leitura automática das páginas;
- a lista da ONU traz só um resumo ([ADR 0032](0032-vagas-da-onu.md));
- a Adzuna e a Jooble enviam apenas o começo da descrição.

Com tão pouco, a IA analisaria o título. E a pessoa, que abre a vaga de qualquer forma, já tem o texto na tela.

## Decisão

- **A página da vaga avisa que falta o anúncio e pede o texto.** Colado, ele passa a valer no lugar da descrição em tudo o que o Farol faz com a vaga: elegibilidade, análise, currículo, carta e candidatura.
- **O texto é do perfil, não da vaga.** Ele fica em `OpportunityMatch`. A mesma vaga pode aparecer para outras pessoas, e o que alguém colou não aparece para elas nem muda o que a fonte publicou.
- **Os dados da própria pessoa saem antes de salvar.** Quem copia uma página em que está com a conta aberta pode levar junto nome, e-mail e telefone. O Farol troca esses dados do perfil por marcas como "[nome]". Os contatos da empresa ficam, porque podem ser o caminho da candidatura.
- **Só regras leem o texto ao salvar.** Dele saem o idioma do anúncio, os idiomas pedidos, as restrições de idade e a oferta de visto. A IA só o recebe quando analisa aquela vaga ou escreve um documento para ela, a pedido da pessoa ou pela análise automática que ela ligou.
- **A análise automática espera.** As vagas dos alertas e as da ONU só entram na fila da IA depois que o texto chega, para não gastar a cota com uma nota sem base. As da Adzuna e da Jooble entram com o começo do anúncio, como antes.
- **O anúncio pode mudar o caminho da candidatura.** Num site em que o Farol não preenche nada, como o LinkedIn, vale o e-mail ou o endereço que o texto indicar para se candidatar.
- **A pessoa corrige ou apaga o texto quando quiser.** Apagado, a vaga volta a ser avaliada com o que a fonte enviou.

## Consequências

- O Farol não tem como conferir se o texto é mesmo daquela vaga. Ele aparece com a data em que foi colado, e a página da vaga continua a um clique.
- Uma vaga encerrada com texto colado não é apagada pela limpeza automática, a menos que a pessoa a descarte.
- A candidatura guarda uma cópia do anúncio, e essa cópia acompanha o texto colado. O que já foi aprovado para envio não muda: vale o que ficou congelado na aprovação.
- A troca automática reconhece os dados que estão no perfil. Um telefone ou um apelido que não estão nele ficam no texto, e o formulário pede para colar só o anúncio.
